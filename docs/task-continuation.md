# Task continuation and service state

Use this guide to choose a workspace, continue a task, and keep service state
across restarts, updates and backups.

- [Configuration](configuration.md) covers environment variables, task defaults,
  repository approvals and permissions.
- The [panel guide](panel-guide.md) covers task controls.

## Start a task

1. Choose an approved folder. Add it through **Manage projects… → Add project**
   if needed. A chat's Git root can register automatically, depending on the
   user setting and host metadata. See
   [Repository access](configuration.md#repository-access).
2. Choose a workspace:
   - `current_repo`, the default, uses the approved folder, including staged,
     unstaged and untracked files. It accepts only revision `HEAD`.
   - `worktree` creates a separate checkout on a task branch from a committed
     revision, `HEAD` by default. It needs a Git repository with a commit.
     Merging its changes is up to you.
3. Select the worker profile and limits, then submit the task.

Worktrees isolate files only.
[Session restrictions](configuration.md#session-restrictions) control what the
worker may run.

## Continue a task

Send a message in Chat, or call `send_message` from the parent agent, to start
another turn on a completed, failed or interrupted task. A running turn also
accepts queued messages and steers.

A follow-up resumes the saved session on its original host. If Claude cannot
resume, or Codex confirms its session is missing, Chat shows **New session**.
The new prompt includes the original request and as much recent conversation as
fits. Commands that need the missing session fail.

Choose **Retry turn** to recheck a session Codex could not verify. If another
client owns the session, close it first. If Codex still cannot identify the
saved turn, choose **Abandon turn** to stop its task server. Your conversation
stays available and the queue stays paused. Choose **Check shutdown** if the
server needs more time. An unverified owner or an unclean exit keeps the
workspace protected.

If Chat says Codex may already have received a message, choose **Send again** to
submit a fresh copy or **Don’t resend** to skip it. Later messages wait for your
choice.

A Codex parent can reply while its children keep working. You can send a
follow-up or stop the task. After five idle seconds, the service shuts down the
task’s server. A follow-up sent during shutdown runs on the next server.

A child’s reply does not wake the parent. If child agents were enabled when the
parent was created, you can ask it to use `subx_child_result` to list its
children or read a finished child’s exact answer, even after a restart.

The Claude transcript is provider state, so copying the extension database alone
does not preserve it.

A worktree removed with **Remove worktree** or by archiving is recreated on the
next turn from the task's branch, or from its base commit if the branch was
deleted too. Uncommitted changes discarded during removal do not return.

## Reconnect after a restart

Start the service with the same `SUBAGENT_PLATFORM_DATA` value, then check the
task list. The data directory holds the database, worktrees and admin token.

Disconnecting a client leaves its tasks running. A service the plugin started
exits about 15 seconds after its last Codex proxy and console disconnect and its
tasks finish. A task waiting for input counts as unfinished. Services started
another way run until you stop them.

A clean shutdown interrupts active turns. After an unexpected restart:

- Claude turns show as interrupted. Unused steers move to the front of the
  queue. Resume the queue or send a message to continue.
- Codex turns can keep running while the service is down. On reconnect, the
  service interrupts active turns past their original deadline and records the
  outcome of turns that already finished.

If Codex crashes, a command may still be running. The queue stays paused until
you choose **Retry turn**. Archiving keeps the worktree. **Remove worktree**
keeps the branch and asks for confirmation. Discarding edits requires a second
confirmation.

## Updates and service handoff

A plugin update installs the new version while the old version's service may
still run. The next stdio proxy to start compares itself with that service. It
reads `version`, `apiVersion` and `launcher` from `/health` and `installRoot`
from `service.json`. Versions compare by semver precedence, so a prerelease such
as `0.2.0-beta.1` is older than `0.2.0`. `apiVersion` changes only when a
release breaks the previous release's proxy, so most updates keep it.

| Running service                                                | The proxy                                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Same version and `apiVersion`, installation present            | Uses it.                                                                        |
| Started by a stdio proxy, older, on another API or uninstalled | Asks it to drain, then starts the new version once it exits.                    |
| Started by a stdio proxy, newer                                | Uses it if `apiVersion` matches. Otherwise asks you to update the plugin.       |
| Started another way (`npm run dev`, `npm start`, a supervisor) | Uses it if `apiVersion` matches. Otherwise refuses. It never stops the service. |

A draining service starts no new turns. It lets running turns finish for up to
10 minutes, then interrupts the rest as a restart does. Queued tasks stay
queued, and the new service starts them. Meanwhile the panel header shows
**Updating…**. Proxies keep using a draining service that speaks the same API.
Once it exits, the proxy that asked it to drain starts the new version, and the
other proxies reconnect to it. Proxies on another API wait for the new service.

Give development services their own `SUBAGENT_PLATFORM_DATA` and `PORT` so an
installed plugin never finds them.

## Raise a task budget

Runtime and cost limits accumulate across turns. While the task is idle, use the
budget controls in Chat to raise a limit without sending a message. A
`send_message` call can also carry a `budget` update.

- Each limit can only increase. `null` removes it, and an unlimited limit cannot
  become finite.
- Applying a budget without a message needs at least one changed limit.
- Budget updates affect that task only. Settings changes apply to new tasks.
- Runtime includes time spent waiting for input. Raising the limit during a turn
  takes effect on the next turn. Raise or remove an exhausted runtime limit
  before resuming the queue.
- Cost is checked at response boundaries, so the response that crosses a limit
  can exceed it. Usage from interrupted turns may be missing.

## Preserve service state

1. Stop the service gracefully.
2. Back up the full data directory, including the SQLite files and worktrees.

Copying only a live SQLite database can miss its write-ahead log. Keep the
Claude runtime state on the machine that owns the worktrees. Moving it to
another machine does not ensure native session continuation.

[Database](database.md) covers migrations and
[restoring a pre-migration backup](database.md#restore-a-backup).

## Troubleshooting

| Symptom                                      | Check                                                                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Service port is in use                       | Check [Service address](configuration.md#service-address) for port selection and overrides.                                                |
| MCP proxy cannot authenticate                | Use the same absolute data directory for the service and MCP client, or matching token and URL overrides.                                  |
| Claude tasks cannot start                    | Read the worker's readiness message. [Claude Code CLI](claude-cli.md) explains executable selection and fixes.                             |
| A turn starts a new session                  | Confirm the original service host and Claude state are available. See [Continue a task](#continue-a-task).                                 |
| "A different extension service … is running" | Stop the named service, or give development its own `SUBAGENT_PLATFORM_DATA` and `PORT`.                                                   |
| Startup refuses the database                 | See [Migration application](database.md#migration-application). If the database has a migration this build lacks, use a build that has it. |

[Host capabilities](host-capabilities.md) covers host integration limits.
