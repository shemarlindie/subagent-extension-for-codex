# MCP reference

Use this guide when integrating task tools or the React panel. It explains the
behavior and authority rules callers must preserve. Tool discovery supplies the
current input schemas.

The stdio proxy and the authenticated HTTP `/mcp` endpoint expose the same task
tools and Delegated Work MCP App. The HTTP endpoint uses the MCP 2.0 server SDK
for protocol revision `2026-07-28`, including `server/discover`, tools,
resources and stateless connections.

- [Host capabilities](host-capabilities.md) covers host context, entrypoints,
  mentions and verification gaps.
- [Configuration](configuration.md) covers settings and repository access.

## Task tools

To delegate a task:

1. Find the chat's project with `get_current_project` and approved roots with
   `list_projects`. It reports `git` when known and flags missing folders with
   `missing`. A linked worktree's `project` groups tasks for display. Use its
   exact `repository` for task starts. Inspect enabled profiles with
   `list_workers`, passing the task's `repository` when known. Its `policy`
   field reports what [managed policy](configuration.md#managed-policy) limits.
   `start_task` fails with the reason when you ask for a mode or model it rules
   out.
2. Pass an approved root's absolute path as `repository` to `start_task`. For an
   unregistered root, the
   [task-start registration policy](configuration.md#repository-access) may
   apply. Otherwise, direct the user to **Allow tasks here**, **Add project**,
   **Browse** or the projects CLI and wait for registration.
3. Read replies with `list_messages`, which supports long polling. Read recorded
   edits with `get_changes`, using `scope: "turn"` for the latest turn.
   `list_tasks` returns summaries, without archived tasks unless `archived` asks
   for them. Read a task's full state with `get_task`.
4. Continue with `send_message`. Inspect pending input before answering it with
   `submit_input` and its request ID. A supported command, such as `/compact`,
   runs in its own turn. See
   [Steering, queues and budgets](panel-guide.md#steering-queues-and-budgets).

`list_workers` caches model lists, including partial results and failures, for
five minutes. Set `catalog` to `refresh` to retry now or `omit` for readiness
only. Claude's catalog follows the project and its settings. Codex shares a
catalog across projects that use the same Codex home and CLI.

Start `description` with a short title line and a blank line, then the full
worker request. The task title is the first sentence of that line, cut to 120
characters. The service names worktree branches and folders from the title.

The default `workspace_strategy: "current_repo"` uses the approved checkout with
its existing changes. `workspace_strategy: "worktree"` starts a task branch from
a committed revision. Follow-up turns keep the task's conversation scope and
workspace. See [Task continuation](task-continuation.md) for recovery.

Set per-task permissions under `provider_options.codex` or
`provider_options.claude`. Claude also accepts `sandbox: true` to sandbox Bash
for one task. Only you can turn off a sandbox enabled in settings. See
[Worker permissions](configuration.md#worker-permissions) and
[Session restrictions](configuration.md#session-restrictions).

### Worker plans

A worker can show a plan for its current turn. `get_task` returns it as `plan`,
with each step's `content` and `status`. `list_tasks` summaries and
`list_messages` add `plan: { done, total, current?, stale? }`, where `stale`
means a message reached the worker after its latest plan update. A plan update
doesn't end a `list_messages` wait.

### Worker wrap-ups

`list_messages` and `get_message` return a reply's `wrap_up` with a `recap` and
an `ask` with `actions` when the next move waits on someone. Each action is a
`{ label }`, which the panel shows as a button that sends it. `blocked` means
the worker can't go on until someone answers. `list_tasks` summaries include
`reply.recap` and, when set, `reply.ask` and `reply.blocked`. If you started the
turn with `send_message`, answer the `ask`. Ask the user only when the decision
is theirs.

### Worker visuals

A worker writes an HTML, SVG, PNG or JPEG file in its task's `visuals/staging`
folder and passes its path to `show_visual`. The service copies the file to
`<data>/tasks/<task id>/visuals/published`, which workers can't change.

`list_messages` returns each visual as a `visual` message. Its text contains the
visual's number and title, and `path` is the published file, which you can read.
An updated visual arrives as a new message with the same ID.

### Attachments

`attachments` gives the worker up to 20 artifacts it can't find itself.
`start_task` takes them for the request, and `send_message` and
`app_send_message` for a follow-up. The service snapshots them when it accepts
the message, even one that waits, and deletes the snapshots with the task. A
slash command can't carry attachments. See
[Session restrictions](configuration.md#session-restrictions) for worker access
rules.

Every attachment needs a one-sentence `summary` of at most 200 characters.
Optionally, specify `title` (up to 60 characters) to replace the generated
label.

| Kind   | Shape                                                               | Content                                                                            | Generated title                                       |
| ------ | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Inline | `{ source: "inline", summary, format, text, title?, path? }`        | `text`, at most 8,000 characters                                                   | The file name of `path`, otherwise "Note"             |
| Diff   | `{ source: "diff", summary, title?, paths? }`                       | The project's uncommitted changes against `HEAD`, untracked regular files included | "Uncommitted changes", or the path when it's one file |
| File   | `{ source: "file", path, summary, title?, start_line?, end_line? }` | The file, or lines `start_line` to `end_line`                                      | The file name, plus the line range when there is one  |

Use references for project content and inline attachments for short material
that exists only in the chat, such as decisions or another task's result.

- Inline `format` is `diff`, `code`, `markdown` or `text`. Its `path` is only a
  label that picks highlighting. The service never reads it.
- References resolve from the task's approved project folder, also for worktree
  tasks. A path must stay inside the folder after symlinks resolve, and outside
  `.git`. `paths` takes up to 50 literal paths of at most 1,024 characters.
- A diff fails in a folder without Git, in a repository with no commits, and
  when there are no changes. Tracked changes show as `git diff HEAD` shows them,
  with Git's built-in line-ending and encoding conversions, so a change to line
  endings alone may not show. External diff, textconv and clean filter commands
  never run. Untracked regular files show their checkout bytes, and untracked
  symlinks are left out. It shows submodule commit changes and skips changes
  inside submodule working trees. Binary changes fail and name the file, so
  `paths` can leave it out.
- File references take any regular file. Images and documents keep their type,
  other binary files are stored as `application/octet-stream`, and a line range
  needs a text file. Path checks are best-effort and do not provide filesystem
  isolation.
- One message's attachments together allow 50 MB. Errors name the attachment and
  suggest `paths` or a line range.

The panel also accepts [local files](panel-guide.md#chat-tab) with a user
request or follow-up.

### Waiting message limit

A task holds at most 10 waiting messages, counting queued messages and pending
steers. While a turn runs, a steer or queued send fails at the limit for both
the user and the parent agent. Interrupts and sends to an idle task start a turn
with their message, so the limit doesn't apply to them.

### Retrying message sends

`send_message` and `app_send_message` accept an optional `request_id`. Use a
unique ID for each intended message. When a response is uncertain, retry with
the same ID, task, sender, text, delivery and budget.

- The service coalesces concurrent requests and saves a receipt with the
  accepted message. A retry returns the original message ID and accepted state,
  with the task's current status.
- Reusing an ID with different content fails.
- Receipts survive service restart and last until the task is deleted.
- A receipt confirms acceptance. It says nothing about worker consumption or
  turn completion.

A timeout does not cancel server work. An interrupting send can be accepted
before its turn finishes shutting down, and retrying it confirms the message
without interrupting again. Repository approval and ownership checks still apply
to new messages.

When the service confirms that a failed send has no receipt, HTTP errors include
`send_rejected: true` and MCP tool errors include `_meta.send_rejected: true`.
Discard the request ID only for that explicit rejection. Other errors can occur
after acceptance, so retry them with the original ID.

## Recorded changes

`get_changes` reads the task's recorded net edits for `scope: "task"` (the
default) or `scope: "turn"` (the latest turn). Both workspace strategies and the
panel use the same stored diffs. Committing files, removing a worktree or
deleting its branch leaves a recorded diff unchanged.

- Every page lists all files, sorted by path. Diff pages split between whole
  files.
- Each file has `source: "tool" | "command"`, `incomplete`, and a status of
  `added`, `modified` or `deleted`.
- An incomplete file has no diff. It counts as a file but adds no lines to the
  totals.
- When a command changed files it could not name, the response says some command
  changes were not recorded.
- A reverted file, or one created and deleted in the same scope, drops out
  unless it is incomplete.

`get_changed_file` reads a file as it is now, from the task worktree or approved
checkout, so later edits by others can appear. It reads only paths recorded in
the task or latest-turn scope. A missing file returns `deleted`, and a removed
worktree returns `unavailable`. Images return base64 content and other binary
files return their size.

`app_get_change_counts` reads totals from the same stored diffs. The panel's
Changes tab reads the file list with `app_get_change_list` and each file's diff
with `app_get_file_change` when the file opens. A file read returns
`stale: true` once the recorded edits no longer match the list's revision.

### Recording limits

- Codex records native patches in Git repositories and plain folders. A rename
  marks both paths incomplete. A shell command with unknown effects marks
  changes incomplete without naming a file.
- Claude's edit tools and Bash commands are recorded. File-writing MCP tools and
  processes a command leaves running are not.
- In Claude, some Git checkout commands, such as `git restore file.txt`, report
  that changes were not recorded, without file diffs. Other Git commands can
  return precise diffs or no edit data. Read-only commands with no edit data
  create no warning.
- In a folder without Git, Claude Code reports no Bash edit data, so any command
  sets `unrecorded_commands`, even one that only read files. `Write` and `Edit`
  are still recorded. A Git repository without commits records both.
- Highly repetitive text can produce a valid diff that is not minimal.
- An `Edit` to an existing empty file appears as an added file.
- Claude renames appear as a deletion and an addition.
- File previews show current disk content, including later edits by others.

## App and user authority

Tools starting with `app_` are app-only. MCP hosts must hide them from the
model. Authenticated raw service clients are trusted administrators.

Model-visible tools may read settings and change ordinary defaults.
`get_settings` marks user-only setting groups with `userOnly: true` in its
schema. App-only tools carry user authority:

| Tool                                                                      | User authority                                                             |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `app_start_task`                                                          | Task overrides and first-use folder trust                                  |
| `app_submit_input`                                                        | Answers to permissions routed to the user                                  |
| `app_update_settings`, `app_import_settings`                              | Sensitive settings                                                         |
| `app_raise_budget`                                                        | Budget increases on existing tasks                                         |
| `app_register_project`, `app_browse_project`                              | Direct registration and folder browsing                                    |
| `app_trust_task_folder`                                                   | Trust an undecided project for future turns of the selected task           |
| `app_read_folder_trust`, `app_write_folder_trust`                         | Read and change native project trust                                       |
| `app_rename_project`, `app_remove_project`                                | [Project management](panel-guide.md#manage-projects)                       |
| `app_set_tasks_archived`, `app_preview_task_deletion`, `app_delete_tasks` | [Archive](panel-guide.md#archive-tasks) and deletion                       |
| `app_set_task_read`, `app_mark_tasks_read`, `app_mark_task_unread_from`   | [Read state](panel-guide.md#read-and-unread-tasks)                         |
| `app_set_task_pins`                                                       | [Pinned tasks](panel-guide.md#pin-tasks)                                   |
| `app_mark_updates_seen`                                                   | [Pending updates](panel-guide.md#pending-worker-updates) Codex hasn't read |
| `app_steer_queued_message`                                                | Moving a queued message into the running turn                              |

Other `app_` tools serve panel reads and controls. `app_list_tasks` lists tasks
without their conversations. Filter by `project` for a whole worktree group or
`repository` for one checkout. Set `unregistered` to `true` for folders without
an individual registration. Use `include` to request tasks outside the filters.
By default, it omits read, completed tasks except pinned, included and newest
tasks, and counts the omitted tasks by project in `read_completed`. Set
`read_completed` to `all` to list them, or to `page` to list 25 per project. A
page read returns each project's cursor in `read_completed_through`, which the
next read sends back. `read_completed_page` adds a project's next page, and
`search` limits pages to matching tasks.

Before deleting tasks, show the resources from `app_preview_task_deletion`. Send
its `confirmation` to `app_delete_tasks` with the same task IDs and
`delete_agent_task` choice. Deletion stops the tasks' pending work first.
Changed resources require a fresh preview, including changes a stopping turn
makes. For project task cleanup, preview with `repository` and send the
confirmation to `app_remove_project` with `delete_tasks: true` and the same
`delete_agent_task` choice. This removes only the saved registration with that
exact repository path.

`list_tasks` and `app_list_tasks` take the same `archived` filter: `exclude`
(the default) leaves archived tasks out, `include` lists them too and `only`
lists just them. Archived tasks carry `archived_at`.

`app_get_original_response` reads an original response saved with
[full-event recording](configuration.md#environment-variables). Pass `task_id`
and the event's `response_ref`. It returns `{ available: true, original }`, or
`{ available: false }` if the response is unavailable.

`app_record_timing` accepts best-effort panel diagnostics in strict batches of 1
to 50 records, with an optional bounded `dropped_count`. It rejects unknown
fields and arbitrary metadata, and stores only the hash of a send request ID.
See [Panel calls](logging.md#panel-calls) for accepted operations, fields,
timing boundaries and delivery limits.

For permissions routed to `parent_agent`, use `submit_input` with the pending
request ID. User-routed permissions and human-only Codex commands require the
panel's **Approve** or **Deny** buttons. The parent can answer questions. The
service checks ownership and the request ID for every answer.

Project rename and removal use the saved canonical path, so they work after the
directory is gone. Read points belong to the user and drive unread status and
Chat's **New** divider.

`app_steer_queued_message` keeps the message's ID, text and sender. The worker
must have no pending input request. If the turn can no longer accept the steer,
the message stays at the front of the queue.

`app_restore_queued_messages` undoes queued message removals. The panel names
each message and the position to restore. The service takes the text, sender and
steer state from the task's removed messages, so it restores only messages that
were removed and haven't been restored since. Task results leave the removed
messages out. A task that isn't busy gets a paused queue, so restoring never
starts a turn, and an archived task returns to the task lists. A restore that
would pass the [waiting message limit](#waiting-message-limit) fails and changes
nothing. `app_clear_queue` takes optional `message_ids` so redo removes only the
restored messages.

`app_wait_for_updates` returns when the owner's revision or a targeted reply
draft changes, or after at most 25 seconds. A later wait whose `replaces` names
an earlier wait's `wait_id` ends that wait at once, or as soon as it arrives
within 30 seconds. A revision is `bootId:count`. The boot ID changes after a
service restart, and the count only grows within a boot, so compare counts only
between revisions of the same boot. Given `view`, the wait also returns the
panel's settings, projects, task list, selected task's Chat and Activity, and
pending updates as of the returned revision, unless only the draft changed. The
settings are `values.panel` from `get_settings`, and saving settings changes the
revision. The list takes `app_list_tasks` arguments and returns its shape, and
the projects match `list_projects`. Chat and Activity take the selected
`task_id` and an `after` cursor, and pending updates take a `conversation_id`.
The first Chat read (cursor 0) returns the latest page, at least 50 items from
the start of a turn. When an unread task's first unread item is earlier, it
starts at that item's turn instead, unless the read passes `latest: true`.
`older: true` means earlier items remain. While they do, the panel passes its
first item's ID as `from`, and reads return only items from that turn on. Adding
`older: true` returns the page before it as `earlier`. `newer`, `to` and `later`
work the same way after the panel's last item. Messages include their
`attachments`, without where the service stores them. The view has `plan_usage`
when the `plan_usage_meter` panel setting is on and the provider has quota to
show. Empty `windows` means quota is unavailable. A reading with `stale: true`
keeps its last successful `read_at`. `app_refresh_plan_usage` reads at most once
every 10 seconds. The view has `updating: true` while the service
[drains for an update](task-continuation.md#updates-and-service-handoff).

`app_get_attachment` reads an attachment by `task_id`, the `message_id` of the
message it came with (`request` for the task's request) and its `position` in
that message. Text pages hold up to 512 KiB and end on whole characters. Image
and document content uses base64 and includes its MIME type. Each page returns
the attachment's metadata. Pass `next_cursor` for the next page. A cursor fails
once the stored file's content changes. Missing or unreadable snapshots return
`state: "unavailable"`. See [Transport](panel-guide.md#transport) for panel
refresh behavior.

`app_get_visual` returns the same pages for a published visual, given `task_id`
and the `file` its `agent.visual` event recorded. Pages include the visual's
MIME type and the file's absolute path. A missing or changed file is an error.

For [hosts that open files](host-capabilities.md#opening-files),
`app_get_attachment_path` returns the absolute path of the same attachment's
stored file, and fails when the file is missing. `app_get_task_file_path` does
the same for a file in a task's workspace, given a workspace-relative or
absolute `path`. `app_stage_file` takes a draft file's `name` and base64 `data`,
writes a copy and returns `{ id, path }`. A panel send can then pass
`{ source: "upload", name, summary, staged: id }` in place of `data`. A copy not
staged again for a day can be removed, and a send fails once its copy is gone or
changed.

The embedded app uses the authenticated MCP Apps bridge, and the standalone
console uses HTTP and SSE. See
[Panel network access](host-capabilities.md#panel-network-access).

### Settings transfer

`app_export_settings` returns a JSON string in `document`. The export contains a
`format` number, the extension `version` and the user's saved nested `settings`.
Format 3 supports provider-tagged profile models. `app_import_settings` accepts
format 2 and 3 with user authority and lists the dotted paths it skips.

`app_save_settings_file` writes the user's settings export to a new file in the
service computer's home folder. The panel uses it only when neither the host nor
the browser can save the file. It accepts no destination or file contents from
the caller and returns the saved path. See
[Copy settings between computers](configuration.md#copy-settings-between-computers).

## Parent delegation protocol

`src/hosts/codex/service/instructions.ts` defines the server instructions, and
`src/core/shared/tasks/conversation/parent-protocol.ts` defines the parent
protocol. Each rule appears once in what the model sees:

| Constant                      | Content                 | Delivered in                                 |
| ----------------------------- | ----------------------- | -------------------------------------------- |
| `SERVER_INSTRUCTIONS`         | The delegation workflow | Server instructions for both MCP entrypoints |
| `PARENT_SUPERVISION_PROTOCOL` | Polling and completion  | The `list_messages` description              |

Tool descriptions own each tool's contract, because hosts can drop server
instructions. The delegation skill covers the judgment calls the tools leave to
the agent and defers to the tool descriptions. Together they give this protocol:

1. Keep polling with `wait_seconds` while the worker runs, passing `next_cursor`
   as `after`. A timeout or empty message list does not mean the task completed.
2. Inspect `status`, `running`, `pending_input` and `queued_messages`. Handle
   input, failures and interruptions explicitly. Check the final reply before
   reporting success, and answer its wrap-up's `ask` on turns you sent. A queued
   follow-up is still pending work.
3. If you lose the cursor, read again from `after: 0`.

Workers never message the parent directly. Codex learns of results by polling,
and the panel counts the
[pending worker updates](panel-guide.md#pending-worker-updates) it hasn't read
yet.
