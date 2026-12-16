# Built-in provider contract

Use this guide when you implement or change a provider. It defines what a
provider owns and how it behaves across a task's lifecycle.

- [Configuration](configuration.md) covers user-facing permissions and session
  restrictions.
- [Claude execution verification](claude-verification.md) covers live execution
  checks.

Export a browser-safe `ProviderDefinition` from the provider's `shared` folder.
It supplies the ID, discovery metadata, settings and task facts. Native
permission metadata names the read-only mode for reviewer and researcher tasks
and the short labels that the panel displays. Set `requiredReadOnlyModeHelp`
when those roles enforce the mode. A provider whose readiness reports
`credential_expires_at` sets `signInCommand`, which the panel shows when the
sign-in nears its end.

Implement `Provider` in the provider's `service` folder. Its
`ProviderRegistration.create(store, data)` constructs the worker at startup. A
worker can expose `about(refresh)` to report its CLI readiness, recommended
version and upgrade instructions under `providers.<id>` in About. Wire the
definition and registration into the
[composition roots](architecture.md#import-rules).

| Owner                | Responsibilities                                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared control plane | Scheduling, workspaces, recorded diffs, budget checks, task ownership, persistence, conversation messages, steers, drafts and input serialization. |
| Provider             | Model discovery, native execution, session creation and deletion, and native permissions.                                                          |

## A turn

`Provider.run(context, prompt)` runs one turn. It returns the final reply on
success and throws on failure or interruption. Only successful turns record a
reply.

Throw `RunError(code, details?)` for a failure with a machine-readable code.
Budget failures use `cost_budget_exhausted` or `runtime_budget_exhausted`. The
task and its `task.failed` event retain `error_code` and any raw provider
details in `error`. Clients map the code to display text. Failures without
details save only the code.

The task conversation layer builds the prompt. A new session receives the
original request, supplied context and bounded conversation history. A resumed
session receives unsent messages. Each message links its attachments' stored
copies by title, with their summaries.

`RunContext.attachments` is the real path the provider exposes to the worker for
read-only access without prompts. Task control supplies the path on every turn
and creates the folder when it writes the first attachment, which can arrive
mid-turn.

During a turn, the provider must tell accepted steers apart from steers the
worker actually consumed. Unconsumed steers return to the front of the task's
queue. Claude uses native streaming input and cancels untaken messages at turn
end, so the CLI cannot run them as an extra turn. An interrupt ends the current
turn and keeps the session where possible.

A worker must exit with the service. Claude's CLI and Codex's app server are
child processes that exit when it does. On restart, task control ends the turns
that were running.

A provider with `retainsExecution` gets `RunContext.execution` on every turn,
which records its prompt and steer submissions. Its rules:

1. Publish a completed root reply with `execution.publishRoot`. A restart then
   completes the turn instead of interrupting it.
2. Stop the worker before the turn ends. If the provider lost contact with a
   running worker, stop it and throw `RunError("turn_lost")`, which shows as
   interrupted. Call `RunContext.promptHeld` for a prompt the worker never
   received.
3. If the worker exited on its own or didn't stop cleanly, throw
   `ExecutionLost`. The task holds for **Retry turn** and warns that a command
   may still be running.

If a Codex child or its background command outlives the parent turn, save the
parent's reply and mark its turn complete together. While the child runs, the
task keeps its concurrency slot and workspace, and handles the child's
permission requests. It keeps the original deadline until the next root turn
starts. A follow-up can reuse the same server. Record late child activity under
the parent turn that requested the work.

A provider reports the worker's plan with
`RunContext.planUpdated(steps, changed?)`. Task control saves it on the task,
records an `agent.plan` event and marks an open plan stale when a steer is
taken. The plan ends with its turn, and `task.plan_ended` records its move to
Chat history.

A provider shows a worker's visual in Chat with `RunContext.visualShown`, given
a file in `RunContext.visuals.staging`. The provider lets the worker write there
in every mode, and keeps `RunContext.visuals.published` read-only.
`RunContext.fileShown` shows a file from anywhere, such as an image the provider
generated. `RunContext.imageViewed` copies an image the worker viewed from the
task's workspace or attachments. Add what it returns to the view's
`tool.completed` event as `viewed_image`, and Chat shows the copy.

A provider passes the worker's wrap-up with `RunContext.wrappedUp`. Task control
checks off the plan and adds the latest wrap-up to the turn's `agent.reply` as
`wrap_up`. A steer taken after it drops it.

Claude workers get `update_plan`, `wrap_up`, `show_visual` and `visual_guide`
from the in-process `subx` MCP server. Their calls need no approval and show no
tool rows. Subagents can't call them. `visual_guide` returns style rules for
visuals, plus a section for each kind the worker names. A `SessionStart` hook
gives an open plan back to the worker after a compaction. Claude Code's
`Artifact` tool is blocked, since it publishes to the signed-in claude.ai
account outside the task.

Codex identifies completed items by thread, turn and item ID. Child activity
carries its thread and turn IDs. The root thread supplies usage and compaction
counts. Only the root can call panel reporting tools. After compaction, it reads
its saved plan by calling `subx_update_plan` with no arguments.

A Claude subagent's thread ID is the ID of the Agent call that started it, and
its turn ID is its task run. Its task messages mark its start and outcome in
place of the Agent call.

Text deltas are transient drafts. Completed messages and the final reply are
durable. Report the cumulative session cost with `agent.completed`, and the
control plane accounts for the increase across resumed turns. If a provider
without `cost_budget` reports no cost, the turn records `null`.

## Recording file edits

Report each successful text edit through `RunContext.fileChanged(edit)`. A
`FileEdit` contains:

- `path`, as the tool reported it.
- `hunks`, a unified diff against the file just before that edit.
- Optional `created` and `deleted` flags.
- `source`, either `"tool"` or `"command"`.

Call `editUnrecorded(path, source)` when you know the changed file but not its
hunks. Pass `"tool"` for an edit tool so the incomplete diff keeps its source.
The source defaults to `"command"`. Omit the path when a command changed files
it could not name.

The control plane resolves paths through `realpath`, including deleted files
through their parent directory. It drops paths outside the task workspace or
inside `.git`, and composes each edit into the durable task and latest-turn
diffs immediately.

- Turn start clears only the latest-turn rows.
- Steers the CLI runs as extra turns stay attributed to the current service
  turn.
- Failed and interrupted turns keep their edits.
- Late child edits update the task diff. They also update the latest-turn diff
  if no newer turn has started.

The changes feature owns composition and persistence. A contradictory or missing
edit marks that file incomplete and clears its hunks, and later edits cannot
restore that diff. See [Recorded changes](mcp-reference.md#recorded-changes) for
reads and recording limits.

### Claude edit recording

Claude records edits in a `PostToolUse` hook beside its permission hook,
including subagent calls. The hook maps `tool_response` through the pure
`claudeFileEdits` function. Main-worker stream results support fixture replay,
but subagent stream results lack the data recording needs. Recording errors are
logged and never block or deny a tool.

The mapper handles each response this way:

- `Write` and `Edit` use their structured patches.
- Notebook edits and writes without a patch get computed patches with three
  context lines. Full file text is discarded after the hunks are produced.
- Bash uses `bashEditDiff` entries. Claude runs with the `bashEditDiffEnabled`
  flag setting.
- Errored results, staged writes and no-op edits record nothing.
- Git-relative `gitDiff` status does not decide whether an edit created a file.

A Bash response with `bashEditDiff.unavailable` or `bashEditDiff.skipped` maps
to an unknown-files warning. A skipped diff can hide a real checkout edit, such
as `git restore file.txt`. Other Git commands can report precise hunks or no
edit data, so the provider follows the reported fields and never infers changes
from the command text.

Claude Code omits `bashEditDiff` outside a Git work tree. For a task with
`no_git`, a Bash response without it maps to the same warning, because absence
can't show that the command edited nothing.

## Lifecycle policy

Each provider supplies a `taskPolicy`, and the control plane never branches on
provider identity. The policy:

- Resolves and validates options at task creation.
- Decides native permission requests and selects their approver.
- Classifies questions separately. Questions stay interactive.
- Refuses unsupported slash commands with a reason. An unlisted name reaches
  `commandRefusal` with `builtin` set to `undefined`.

Resolved restrictions are stored with the task, so later settings changes cannot
broaden an existing task's authority. Native policies own their defaults. A
provider without per-tool native permissions can use `executionTaskPolicy` for
whole-execution approval. Presentation metadata never selects policy.

A provider can name who must answer a request by passing a required decider to
`RunContext.input`. When the stored input reads poorly, its presentation can set
`input`, the fields the panel shows instead.

`validateSession` reports `session_missing` only after confirming that the saved
session is gone, and so does a resume by a provider with `retainsExecution`.
That starts a new session. Other failures fail the turn and keep the session and
its unsent input for retry. See
[Task continuation](task-continuation.md#continue-a-task).

For providers with `slash_commands`, the control plane sets `RunContext.command`
for a lone slash command on a resumed turn. Use that field for native dispatch.
The steer sink refuses commands so they run in their own turn. On interrupt and
send, pending steers run first. A missing session fails the command. If the
provider rejects it with `start_rejected`, the service records
`command_rejected` and leaves the command out of subsequent turns.

## Presentation and settings

Worker discovery exposes serializable `Provider.metadata` for delegation forms,
including native permission controls, effort choices and budget help. Providers
also define their settings schemas and sections.

The approval decision maker is shared by every provider. A provider whose native
checks leave permission requests open sets `nativePermissions.approvalDecider`,
and its task policy defaults the task's decider to the `approvals.decider`
setting.

A provider's own settings form one block under `providers.<id>`, registered by
its provider definition. Settings there are user-only. Metadata names the
block's permission mode by path in `nativePermissions.permissionSetting`. A
provider whose managed policy changes the settings document also registers there
how the policy applies to its sections and what Inherit lands on.

Use the typed `RunContext.emit` for known project events and `emitOpaque` for
provider-owned or future event names. Keep native decoding in the provider and
normalize activity and rate-limit windows for consumers. Preserve unfamiliar or
incomplete event data for inspection. See
[Architecture](architecture.md#code-ownership) for the shared event validation
boundary.

Claude omits original responses by default. Enable
[full-event recording](configuration.md#environment-variables) to retain them
for diagnostics and fixture recording. In that mode, every event derived from
one received response carries the same unique `response_ref`, and only the first
also carries the response as `raw_response`. The store keeps that original
outside the event data and drops `raw_response` from any event without a
`response_ref`.

Claude events also omit file contents by default. Read, Write, Edit and
NotebookEdit calls keep their paths and options in `tool.started.input`, without
`content`, `old_string`, `new_string` or `new_source`. A successful result's
`tool.completed.content` reads "File content isn't stored." and a failed result
keeps its error text. Approval prompts and the Changes tab read their own
copies, so they keep full file contents. Full-event recording keeps file
contents in the events.

## Stored provider state

Store and validate provider-specific options under
`provider_options.<provider_id>` so they stay out of the shared task schema.

Claude tasks store their native permission mode, permission source, approval
decision maker and resolved session restrictions under
`provider_options.claude`. The shared `approval_mode` serves providers with
whole-execution approval. Changing the execution approval default does not
change Claude's native defaults.

A session can run with less than a task asked for, such as when managed policy
rules out its mode. Requested values stay as they were.
`RunContext.sessionOption(key, value)` stores what a session reports under
`provider_options.<provider_id>.<key>`, replacing the earlier value.

Claude compares the first `init` of each turn with the request. It stores
differences under `effective` and emits `agent.limited` for each new one. Codex
stores the verified thread settings and emits any new permission reduction
notice when a thread opens.

`prompt_cache` holds when the session's latest main request started and how long
its prompt cache lives. Claude refreshes it on each `message_start` that reads
or writes the cache, taking the TTL from its writes, and on `compact_boundary`.

`context_usage` holds how full the context window was after the latest main
response, as `/context` reports it. Claude measures with
`getContextUsage({ detail: "summary" })`, which makes no API call, on each main
`message_delta` and on `compact_boundary`. A turn waits up to 2 seconds for a
measurement still running before it closes the stream, and drops one that takes
longer. At `compact_boundary` it waits before recording the event, and keeps the
total as the compaction's `context_tokens_after`. Claude Code's own
`post_tokens` counts only the summary, so the compaction note shows `pre_tokens`
→ `context_tokens_after`.

A provider calls `RunContext.promptSent` once the worker has the prompt, and
`RunContext.promptHeld` if the turn ends before then. The next turn sends held
instructions again, as it does after a restart before `promptSent`.

## Provider lifecycle methods

| Method                                 | Purpose                                                                                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `capabilities`                         | Declares supported task features and limits. The control plane rejects unsupported budgets before execution.                                    |
| `readiness()`                          | Optional. Checks the local runtime and can block new tasks while the worker stays visible. Authentication and network failures can still occur. |
| `models(settings)`                     | Optional. Supplies model and effort suggestions using the requesting user's settings. Custom model IDs are still accepted.                      |
| `policy(settings)`                     | Optional. Reports managed limits for new tasks. An absent policy means the limits are unknown. Checks continue as tasks run.                    |
| `commands(task)`                       | Optional. Lists task commands for suggestions and send checks. Providers can cache the list.                                                    |
| `deleteSession(task, expectedVersion)` | Optional. Removes the confirmed session resources. Rejects a changed version.                                                                   |
| `sessionDeletionStatus(task)`          | Required for session deletion. Lists the verified resources and their version for confirmation.                                                 |
| `setSessionArchived(task, archived)`   | Optional. Follows local archive and unarchive. The next turn waits for this hook. Failures are logged and preserve the local change.            |
| `close()`                              | Optional. Releases provider resources during service shutdown.                                                                                  |

When the provider creates a native session, it calls
`RunContext.session(id, stateRef)` so the service stores the session's identity,
host owner and state reference. Record a state reference only after locating the
session's data.

For fixed targets, list the verified files and directories and remove only those
resources. Reject a changed location or identity. Codex deletes by verified root
ID. Its preview lists the root and current spawned descendants and asks for
consent to include children added before deletion finishes. Recheck the tree
immediately before the native call. A changed preview requires another
confirmation. The native writer check handles other clients. Codex keeps a
deleted thread's `generated_images/<thread id>` folder, so the provider removes
the tree's folders afterwards.

The service blocks task deletion for the whole selection while any selected task
is running. This includes child sessions running under a service-owned Codex
turn.

A cleanup failure keeps the local task for retry. For Codex, retain the
confirmed identities across restarts. Before treating the tree as gone, look for
every confirmed ID across active and archived storage. Require a known session
to appear in the same lookup so unreadable storage cannot count as deletion.

The fixture definition supplies a display name and model settings scope in all
builds. Only the development service registers its worker. See
[Fixture scenarios](fixture-scenarios.md).
