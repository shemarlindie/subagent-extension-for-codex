import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { createZstdCompress } from "node:zlib";

import { readMigrationFiles } from "drizzle-orm/migrator";

import { logError, logEvent } from "../logging/logger.ts";
import { BUSY_TIMEOUT_MS, migrationsFolder } from "./database.ts";
import { ledger } from "./migrate.ts";

/** How many pre-migration backups of each database to keep. */
const KEEP = 3;

/**
 * Pages per backup step, more than any database holds, so the copy finishes
 * in one step. At a smaller rate, another connection's write between steps
 * restarts the copy, and a steady writer keeps it from finishing.
 */
const ONE_STEP = 2 ** 31 - 1;

/**
 * How long a backup with only partial files goes unwritten before it counts
 * as interrupted. Copies and compression write theirs every few milliseconds.
 */
const ABANDONED_MS = 60 * 60 * 1000;

/**
 * Copies the database at `path` to `backups/` beside it when migrations in
 * `folder` are pending, named for its last applied migration, and keeps the
 * newest few. A new database, or one with nothing pending, gets no copy.
 * `maintainBackups` compresses the copy later.
 *
 * Updates arrive automatically, so a bad migration must not cost the task
 * history. Await it before opening the database, which applies the
 * migrations. The copy is consistent, the WAL included, and other processes
 * can keep writing while it runs.
 */
export async function backUpBeforeMigrating(
  path: string,
  folder = migrationsFolder,
) {
  if (!existsSync(path)) return;

  const client = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS });

  try {
    const applied = ledger(client);
    const latest = applied.at(-1);

    const pending = readMigrationFiles({ migrationsFolder: folder }).some(
      (migration) => !applied.includes(migration.name),
    );

    if (!latest || !pending) return;

    const directory = backupsFolder(path);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");

    const copy = join(
      directory,
      `${backupPrefix(path)}${latest}-${stamp}.sqlite`,
    );

    const started = performance.now();
    logEvent("info", "database.backup_started");
    // A partial name until done, so compression skips a copy in progress.
    await backup(client, `${copy}.partial`, { rate: ONE_STEP });
    renameSync(`${copy}.partial`, copy);

    logEvent("info", "database.backup_completed", {
      duration_ms: Math.round(performance.now() - started),
    });

    prune(path);
  } finally {
    client.close();
  }
}

/**
 * Compresses each finished backup of the database at `path` with zstd into
 * `<backup>.zst` and removes the uncompressed copy, then removes the partial
 * files of interrupted backups. The service runs it in the background once
 * it's ready, so startup doesn't wait. A stop midway leaves the uncompressed
 * copy for the next run. Logs each failure and never rejects.
 */
export async function maintainBackups(path: string) {
  try {
    const files = backupFiles(path);

    for (const { file, suffix } of files) {
      if (!suffix) await compress(join(backupsFolder(path), file));
    }

    const finished = finishedBackups(files);

    for (const { file, backup } of files) {
      if (finished.has(backup)) continue;
      const partial = join(backupsFolder(path), file);
      const written = statSync(partial, { throwIfNoEntry: false })?.mtimeMs;
      const age = written === undefined ? 0 : Date.now() - written;

      // A copy in progress writes its file continuously.
      if (age >= ABANDONED_MS) {
        rmSync(partial, { force: true });
        logEvent("info", "database.partial_backup_removed", { age_ms: age });
      }
    }
  } catch (error) {
    logError("database.backup_maintenance_failed", error);
  }
}

/**
 * Compresses the backup at `source` into `<source>.zst` and removes it. A
 * failure is logged and keeps the backup, so the next backup still gets its
 * turn.
 */
async function compress(source: string) {
  const target = `${source}.zst`;
  const started = performance.now();

  try {
    await pipeline(
      createReadStream(source),
      createZstdCompress(),
      createWriteStream(`${target}.partial`),
    );

    renameSync(`${target}.partial`, target);
    const bytes = statSync(source).size;
    rmSync(source);

    logEvent("info", "database.backup_compressed", {
      duration_ms: Math.round(performance.now() - started),
      bytes,
      compressed_bytes: statSync(target).size,
    });
  } catch (error) {
    rmSync(`${target}.partial`, { force: true });
    logError("database.backup_compression_failed", error);
  }
}

const backupsFolder = (path: string) => join(dirname(path), "backups");

/** How every backup name of the database at `path` starts. */
const backupPrefix = (path: string) => `${basename(path, extname(path))}-`;

/**
 * The files of the database's backups: each copy, its compressed form, and
 * either one left partial. `backup` names the backup a file belongs to,
 * `time` is the timestamp in that name, and `suffix` follows `.sqlite`.
 */
function backupFiles(path: string) {
  const directory = backupsFolder(path);
  if (!existsSync(directory)) return [];

  const pattern = new RegExp(
    `^(${backupPrefix(path)}.+-(\\d{4}-[\\dT-]+Z)\\.sqlite)((?:\\.zst)?(?:\\.partial)?)$`,
  );

  return readdirSync(directory).flatMap((file) => {
    const [, backup, time, suffix = ""] = file.match(pattern) ?? [];

    return backup && time ? [{ file, backup, time, suffix }] : [];
  });
}

/** The time in each backup name that has a finished copy, compressed or not. */
const finishedBackups = (files: ReturnType<typeof backupFiles>) =>
  new Map(
    files
      .filter(({ suffix }) => !suffix.endsWith(".partial"))
      .map(({ backup, time }) => [backup, time]),
  );

/**
 * Removes all but the newest finished backups, with every file of each,
 * newest first by the timestamp in each name, then by its migration.
 * Modification times can't order them, since some filesystems keep those only
 * to the second. A backup with only partial files neither counts nor goes,
 * since another process may still be writing it.
 */
function prune(path: string) {
  const files = backupFiles(path);
  const finished = finishedBackups(files);

  const kept = new Set(
    [...finished]
      .sort(([a, at], [b, bt]) => bt.localeCompare(at) || b.localeCompare(a))
      .slice(0, KEEP)
      .map(([backup]) => backup),
  );

  for (const { file, backup } of files) {
    if (finished.has(backup) && !kept.has(backup)) {
      rmSync(join(backupsFolder(path), file), { force: true });
    }
  }
}
