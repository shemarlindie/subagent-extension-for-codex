import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { zstdDecompressSync } from "node:zlib";

import { test } from "vitest";

import { events } from "../../features/tasks/storage/schema.ts";
import { backUpBeforeMigrating, maintainBackups } from "./backup.ts";
import {
  migrationsFolder,
  openDatabase,
  useIncrementalVacuum,
} from "./database.ts";

function scratch(t: { onTestFinished(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), "database-"));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));

  return dir;
}

const tables = (client: DatabaseSync) =>
  client
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map((row) => String(row.name));

const ledger = (client: DatabaseSync) =>
  client
    .prepare("SELECT name FROM __drizzle_migrations ORDER BY id")
    .all()
    .map((row) => String(row.name));

test("a fresh database gets every active table and the connection settings", (t) => {
  const path = join(scratch(t), "data", "service.sqlite");
  const db = openDatabase(path);
  t.onTestFinished(() => db.close());

  assert.deepEqual(tables(db.client), [
    "__drizzle_migrations",
    "events",
    "file_changes",
    "project_roots",
    "task_attachments",
    "task_messages",
    "task_pending_updates",
    "task_search",
    "task_search_config",
    "task_search_data",
    "task_search_docsize",
    "task_search_idx",
    "task_send_receipts",
    "task_turns",
    "tasks",
    "user_settings",
  ]);

  assert.equal(
    db.client.prepare("PRAGMA journal_mode").get()?.journal_mode,
    "wal",
  );
});

test("reopening applies nothing twice and keeps existing rows", (t) => {
  const path = join(scratch(t), "service.sqlite");
  const first = openDatabase(path);

  first.client
    .prepare(
      "INSERT INTO tasks(id,owner,status,created_at,repository,body) VALUES(?,?,?,?,?,?)",
    )
    .run("kept", "alice", "queued", "2001-01-01T00:00:00Z", "/repo", "{}");

  const applied = ledger(first.client);
  first.close();

  const second = openDatabase(path);
  t.onTestFinished(() => second.close());
  assert.deepEqual(ledger(second.client), applied);

  assert.equal(
    second.client.prepare("SELECT COUNT(*) AS n FROM tasks").get()?.n,
    1,
  );
});

test("an unversioned database is refused and left untouched", (t) => {
  const path = join(scratch(t), "service.sqlite");
  const unversioned = new DatabaseSync(path);

  unversioned.exec(
    "CREATE TABLE tasks(id TEXT PRIMARY KEY, owner TEXT NOT NULL, body TEXT NOT NULL)",
  );

  unversioned.close();

  assert.throws(
    () => openDatabase(path),
    /created by an unsupported earlier version\. Delete its data directory/,
  );

  const after = new DatabaseSync(path);
  t.onTestFinished(() => after.close());
  assert.deepEqual(tables(after), ["tasks"]);
});

test("a database with an unrecognized migration is refused", (t) => {
  const path = join(scratch(t), "service.sqlite");
  const db = openDatabase(path);

  db.client
    .prepare(
      "INSERT INTO __drizzle_migrations(hash, created_at, name) VALUES('x', 0, ?)",
    )
    .run("29990101000000_future");

  db.close();

  assert.throws(
    () => openDatabase(path),
    /migration history this build does not recognize \(29990101000000_future\)/,
  );
});

test("a failing migration rolls back with its ledger entry, and applies once fixed", (t) => {
  const dir = scratch(t);
  const path = join(dir, "service.sqlite");
  const folder = join(dir, "migrations");
  cpSync(migrationsFolder, folder, { recursive: true });
  openDatabase(path, folder).close();
  const added = join(folder, "29990101000000_add_notes");
  mkdirSync(added);

  writeFileSync(
    join(added, "migration.sql"),
    "CREATE TABLE notes(id TEXT PRIMARY KEY);\n--> statement-breakpoint\nINSERT INTO missing VALUES(1);",
  );

  assert.throws(() => openDatabase(path, folder), /no such table: missing/);
  const failed = new DatabaseSync(path);
  assert.ok(!tables(failed).includes("notes"));
  assert.ok(!ledger(failed).includes("29990101000000_add_notes"));
  failed.close();

  writeFileSync(
    join(added, "migration.sql"),
    "CREATE TABLE notes(id TEXT PRIMARY KEY);",
  );

  const fixed = openDatabase(path, folder);
  t.onTestFinished(() => fixed.close());
  assert.ok(tables(fixed.client).includes("notes"));
  assert.equal(ledger(fixed.client).at(-1), "29990101000000_add_notes");
});

/** A database migrated from a copy of the package's migrations, which a test can extend. */
function migratedCopy(t: { onTestFinished(fn: () => void): void }) {
  const dir = scratch(t);
  const path = join(dir, "service.sqlite");
  const folder = join(dir, "migrations");
  cpSync(migrationsFolder, folder, { recursive: true });
  openDatabase(path, folder).close();

  const addMigration = (
    name: string,
    sql = `CREATE TABLE ${name.replace(/^\d+_/, "")}(id TEXT PRIMARY KEY);`,
  ) => {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, "migration.sql"), sql);
  };

  const backups = () => {
    try {
      return readdirSync(join(dir, "backups")).sort();
    } catch {
      return [];
    }
  };

  return { dir, path, folder, addMigration, backups };
}

test("a table rebuild keeps the rows that reference it, and a migration that orphans a row rolls back", (t) => {
  const { path, folder, addMigration } = migratedCopy(t);

  const statements = (...sql: string[]) =>
    sql.join(";--> statement-breakpoint\n");

  const count = (client: DatabaseSync, table: string) =>
    client.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n;

  addMigration(
    "29990101000000_parent",
    statements(
      "CREATE TABLE parent(id TEXT PRIMARY KEY)",
      "CREATE TABLE child(parent_id TEXT NOT NULL REFERENCES parent(id) ON DELETE CASCADE)",
      "INSERT INTO parent VALUES('kept')",
      "INSERT INTO child VALUES('kept')",
    ),
  );

  addMigration(
    "29990102000000_rebuild",
    statements(
      "CREATE TABLE __new_parent(id TEXT PRIMARY KEY, note TEXT)",
      "INSERT INTO __new_parent(id) SELECT id FROM parent",
      "DROP TABLE parent",
      "ALTER TABLE __new_parent RENAME TO parent",
    ),
  );

  const rebuilt = openDatabase(path, folder);
  assert.equal(count(rebuilt.client, "child"), 1);
  rebuilt.close();

  addMigration("29990103000000_orphan", "DELETE FROM parent");

  assert.throws(
    () => openDatabase(path, folder),
    /left a row in child without its parent row/,
  );

  const after = new DatabaseSync(path);
  t.onTestFinished(() => after.close());
  assert.equal(count(after, "parent"), 1);
});

test("no backup is made of a new database or when nothing is pending", async (t) => {
  const { dir, path, folder, backups } = migratedCopy(t);
  await backUpBeforeMigrating(join(dir, "new.sqlite"), folder);
  await backUpBeforeMigrating(path, folder);
  assert.deepEqual(backups(), []);
});

test("pending migrations back up the database as it was first, compressed later", async (t) => {
  const { dir, path, folder, addMigration, backups } = migratedCopy(t);
  const db = openDatabase(path, folder);
  const previous = ledger(db.client);

  db.client
    .prepare(
      "INSERT INTO tasks(id,owner,status,created_at,repository,body) VALUES(?,?,?,?,?,?)",
    )
    .run("kept", "alice", "queued", "2001-01-01T00:00:00Z", "/repo", "{}");

  db.close();
  addMigration("29990101000000_notes");
  await backUpBeforeMigrating(path, folder);
  openDatabase(path, folder).close();

  const [backup, ...rest] = backups();
  assert.deepEqual(rest, []);
  assert.ok(backup);
  assert.match(backup, new RegExp(`^service-${previous.at(-1)}-.*\\.sqlite$`));

  // Another process's unfinished copy stays as it is.
  const unfinished = "service-0_init-2001-01-01T00-00-00-000Z.sqlite.partial";
  writeFileSync(join(dir, "backups", unfinished), "");
  await maintainBackups(path);
  assert.deepEqual(backups(), [unfinished, `${backup}.zst`]);

  const restored = join(dir, "restored.sqlite");
  const compressed = readFileSync(join(dir, "backups", `${backup}.zst`));
  writeFileSync(restored, zstdDecompressSync(compressed));

  const copy = new DatabaseSync(restored);
  t.onTestFinished(() => copy.close());
  assert.deepEqual(ledger(copy), previous);
  assert.ok(!tables(copy).includes("notes"));
  assert.equal(copy.prepare("SELECT id FROM tasks").get()?.id, "kept");
});

test("backups are pruned by the time in their names, whatever their file times", async (t) => {
  const { dir, path, folder, addMigration, backups } = migratedCopy(t);
  const older = join(dir, "backups");
  mkdirSync(older);

  // Copied backups can share one modification time, newest name first here.
  // 2002's compression was interrupted, and each backup counts once.
  for (const [year, suffix] of [
    ["2003", ".zst"],
    ["2002", ""],
    ["2002", ".zst.partial"],
    ["2001", ".zst"],
  ]) {
    const file = join(
      older,
      `service-0_init-${year}-01-01T00-00-00-000Z.sqlite${suffix}`,
    );

    writeFileSync(file, "");
    utimesSync(file, 1, 1);
  }

  addMigration("29990101000000_notes");
  await backUpBeforeMigrating(path, folder);

  assert.deepEqual(
    backups().map((file) => file.replace(/^.*?-(\d{4})-[^.]*/, "$1")),
    [
      "2002.sqlite",
      "2002.sqlite.zst.partial",
      "2003.sqlite.zst",
      `${new Date().getUTCFullYear()}.sqlite`,
    ],
  );
});

test("processes opening a new database together migrate it once", async (t) => {
  const path = join(scratch(t), "service.sqlite");
  const module = pathToFileURL(join(import.meta.dirname, "database.ts")).href;
  const script = `const { openDatabase } = await import(${JSON.stringify(module)}); openDatabase(${JSON.stringify(path)}).close();`;

  const run = () =>
    new Promise<void>((resolve, reject) => {
      execFile(
        process.execPath,
        ["--import", "tsx", "--input-type=module", "--eval", script],
        (error, _stdout, stderr) =>
          error ? reject(new Error(stderr || error.message)) : resolve(),
      );
    });

  await Promise.all([run(), run(), run(), run()]);
  const db = new DatabaseSync(path);
  t.onTestFinished(() => db.close());

  assert.deepEqual(
    ledger(db),
    readdirSync(migrationsFolder).filter((name) => /^\d{14}_/.test(name)),
  );
});

test("the service converts a database to incremental vacuum, reclaiming free pages", (t) => {
  const db = openDatabase(join(scratch(t), "service.sqlite"));
  t.onTestFinished(() => db.close());

  const pragma = (name: string) =>
    Number(Object.values(db.client.prepare(`PRAGMA ${name}`).get() ?? {})[0]);

  db.client.exec(
    "INSERT INTO tasks(id,owner,status,created_at,repository,body) VALUES('a','alice','queued','','',json_object('x',printf('%.*c', 500000, 'x'))); DELETE FROM tasks",
  );

  assert.ok(pragma("freelist_count") > 0);
  useIncrementalVacuum(db);
  assert.equal(pragma("auto_vacuum"), 2);
  assert.equal(pragma("freelist_count"), 0);
});

test("a failed Drizzle query throws SQLite's error, without the query's values", (t) => {
  const db = openDatabase(join(scratch(t), "service.sqlite"));
  t.onTestFinished(() => db.close());

  assert.throws(
    () =>
      db.orm
        .insert(events)
        .values({
          task_id: "missing",
          type: "task.queued",
          timestamp: "secret-timestamp",
          data: "{}",
        })
        .run(),
    (error: Error) =>
      error.message === "FOREIGN KEY constraint failed" &&
      !error.message.includes("secret-timestamp"),
  );
});
