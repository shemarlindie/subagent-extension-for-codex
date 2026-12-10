# Database and migrations

Use this guide when changing durable storage, migrations, transactions or event
notifications, or when restoring a pre-migration backup. For backups and
continuation in general, see [Task continuation](task-continuation.md).

## Connection and ownership

The service and the projects CLI share `<data directory>/service.sqlite`. The
shared connection enables WAL, applies pending migrations and then enables
foreign keys, before any feature reads it.

- Each feature declares its tables with Drizzle in its own `schema.ts`.
  `src/core/service/platform/database/schema.ts` collects them for drizzle-kit.
- Each feature queries only its own tables through the shared `Database`. Read
  another feature's data through its service or store. Use Drizzle for queries,
  and raw SQL where it is clearer.

## Read validation and errors

- Validate stored JSON on read. A malformed record must fail with an error that
  names it. Check the fields that ownership and control flow need, and leave
  opaque provider state and event data as stored.
- Query failures expose SQLite's underlying error. Keep SQL parameters and
  stored values out of API errors and logs.

## Indexed reads

Queries block the service's event loop while they run. Keep reads on request and
scheduling paths indexed, so their cost grows with the rows a request needs.

- Store fields used in filters or sorts as columns, such as a task's status and
  its owner's archive, pin and read state.
- The task list indexes cover the `archived` and `attention` expressions in the
  tasks `schema.ts`. SQLite uses them only when a query compares an expression
  with 0 or 1.
- For event turn assignments, use a guarded expression index to preserve JSON
  value types and let the reader identify malformed events.
- Task list searches of three or more characters match through `task_search`, a
  trigram full-text index that triggers on `tasks` keep current. Its rowids are
  task keys, the `INTEGER PRIMARY KEY` that `VACUUM` keeps. Shorter searches
  call `task_matches_search` per task.
- Check a new or changed query's plan with `EXPLAIN QUERY PLAN` while writing
  it.
- `PRAGMA optimize` runs at each open so the planner has statistics for new
  indexes.

## Change a schema

1. Edit the owning feature's Drizzle schema, or add one and collect it in
   `src/core/service/platform/database/schema.ts`.
2. Run `npm run db:generate -- --name <change>` and review the SQL. SQLite
   rebuilds a table for many column changes, which drops its triggers. Recreate
   them at the end of the migration.
3. Keep all of a change's schema edits in this one generated migration, whether
   they change existing tables or add new ones, and plan it that way.
4. Write any data change, such as a backfill, in one custom migration from
   `npx drizzle-kit generate --custom --name <change>`. Keeping it out of the
   generated SQL shows reviewers which SQL is hand-written. It runs after the
   generated migration, in the same transaction. When a backfill reads a table
   the change removes, generate the removal as its own migration after the
   backfill. SQLite can't add a required column without a default. To fill one
   from existing data, write a table rebuild into the generated migration that
   fills it while copying the rows, and mark the hand-written SQL with a
   comment.
5. Check a data change once against rows stored before it. For example, write a
   temporary test that copies the earlier migration folders, passes that folder
   to `openDatabase`, inserts rows, and then opens the database with every
   migration. State the result in the pull request and leave the test
   uncommitted.
6. Run the focused database tests and the affected feature tests.

Commit the new folders under `migrations/` with the change. Never edit a
committed migration.

## Migration application

- `src/core/service/platform/database/migrate.ts` applies pending migrations in
  one `BEGIN IMMEDIATE` transaction and records them in Drizzle's
  `__drizzle_migrations` ledger. A service and a CLI starting together migrate
  once.
- Foreign keys are off while migrations run, so a table rebuild keeps the rows
  that reference it. Before committing, `migrate` runs
  `PRAGMA foreign_key_check` and rolls back if a row lost its parent.
- Startup rejects databases created before versioned migrations, and histories
  with migrations this build lacks. Use a build that has those migrations, or
  start with a fresh data directory.
- The package ships `migrations/`, so source checkouts and installed packages
  use the same files.
- Before the service or the projects CLI opens a database that already has
  migrations and has more pending, `backUpBeforeMigrating` in
  `src/core/service/platform/database/backup.ts` copies it with SQLite's backup
  API to `<data>/backups/service-<last-applied-migration>-<timestamp>.sqlite`.
  It keeps the newest three. Plugin updates arrive automatically, so these
  backups are the way back from a bad migration.
- Once the service is ready, `maintainBackups` compresses each backup with zstd
  to `.sqlite.zst` in the background, about seven times smaller. A backup that
  the projects CLI made, or that a stop interrupted, compresses at the next
  service start. It also removes `.partial` files a crash left behind, once no
  write has touched them for an hour.

## Free space

The service opens the database with `auto_vacuum=INCREMENTAL` and runs
`PRAGMA incremental_vacuum` after deleting a task, so deleted history returns
its space to the file system. A database created in another mode is converted on
the service's first open with one `VACUUM`, logged as `database.vacuum_started`
and `database.vacuum_completed`. That open takes longer on a large database. The
projects CLI never converts it.

## Restore a backup

1. Stop the service.
2. Move `service.sqlite` and its `-wal` and `-shm` files out of the data
   directory.
3. Copy the backup to `service.sqlite`. Decompress a `.zst` backup instead, from
   the data directory, with `zstd -d <backup> -o service.sqlite` or:

   ```bash
   node -e 'const fs = require("node:fs"); require("node:stream").pipeline(fs.createReadStream(process.argv[1]), require("node:zlib").createZstdDecompress(), fs.createWriteStream("service.sqlite"), (error) => { if (error) throw error; });' <backup>
   ```

4. Run the version that matches the backup. A newer build migrates it again, and
   an older build refuses a database with migrations it lacks. To pin a plugin
   version, reinstall it from that release's tag (`@vX.Y.Z`).

Backups hold only the database. Task attachment and visual files stay in
`<data>/tasks/<task id>`, so a restored database still finds them, except for
tasks deleted after the backup. At startup, the service removes folders whose
task the restored database doesn't have.

## Transactions and notifications

Write a task change and its events in one transaction. Use
`store.taskTransaction(task, write)` when changing a running task. It joins an
open transaction and restores the live task if SQLite rolls back. Run Git,
provider and network work before opening a transaction.

Listeners on `store.bus` hear an event only after its transaction commits, in
order, and never hear one that rolled back. If a listener throws, the service
logs the error without affecting the commit or other listeners. The `change`
notification follows the same rules and fires once per owner per transaction.

Notifications only tell consumers to read stored results. Consumers recover
missed updates from the database through long polls or panel refreshes when the
owner's revision changes.
