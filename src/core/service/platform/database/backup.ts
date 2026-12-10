import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

import { readMigrationFiles } from "drizzle-orm/migrator";

import { logEvent } from "../logging/logger.ts";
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
 * Copies the database at `path` to `backups/` beside it when migrations in
 * `folder` are pending, named for its last applied migration, and keeps the
 * newest few. A new database, or one with nothing pending, gets no copy.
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

    const directory = join(dirname(path), "backups");
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const name = basename(path, extname(path));
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const copy = join(directory, `${name}-${latest}-${stamp}.sqlite`);

    const started = performance.now();
    logEvent("info", "database.backup_started");
    await backup(client, copy, { rate: ONE_STEP });

    logEvent("info", "database.backup_completed", {
      duration_ms: Math.round(performance.now() - started),
    });

    prune(directory, name);
  } finally {
    client.close();
  }
}

/**
 * Removes all but the newest backups, newest first by the timestamp in each
 * name, then by its migration. Modification times can't order them, since
 * some filesystems keep those only to the second.
 */
function prune(directory: string, name: string) {
  const stamped = new RegExp(`^${name}-.+-(\\d{4}-[\\dT-]+Z)\\.sqlite$`);

  const backups = readdirSync(directory)
    .flatMap((file) => {
      const time = file.match(stamped)?.[1];

      return time ? [{ file, time }] : [];
    })
    .sort(
      (a, b) => b.time.localeCompare(a.time) || b.file.localeCompare(a.file),
    );

  for (const { file } of backups.slice(KEEP)) {
    rmSync(join(directory, file), { force: true });
  }
}
