# Panel architecture

The [React panel](react-panel.md) and [Claude Code mod](claude-code-mod.md)
share a controller, feature logic and [user workflows](panel-guide.md). Use this
guide for changes that affect either UI. Follow the renderer's guide for
components, layout and verification.

## Module boundaries

Shared panel code lives in `src/panel/`. Paths below are relative to it unless
they start with `src/`.

- `app/state/` owns navigation, scope, reads and actions.
- `features/` owns selectors, validation, labels and domain behavior. Keep these
  in React-free modules beside the feature. Both task forms, for example, use
  the same checkout options in each renderer.
- `shared/` holds stable cross-feature helpers and platform integrations.
- `transports/` defines the connection contract. Implement `Transport` and
  deliver `TransportEvents`. Keep HTTP and MCP envelopes out of views.
- Put functions and contracts also used by the service in
  `src/core/shared/<feature>/`. Follow the
  [import rules](architecture.md#import-rules).

## Change both panels

Both panels follow the work and hold the decisions only the user can make. The
pane leaves starting and managing work to Claude Code chat and takes only what
fits its [design](claude-code-mod.md#design-for-the-pane). Keep host features,
such as Claude Code's chat previews, in their renderer. Ask the user when a
feature's place is unclear, and note a feature left out of one panel in the pull
request.

Keep behavior in the shared modules above so each renderer only draws it, and
move logic you would otherwise write twice there. Keep the DOM, React and Claude
Code engine calls in their renderer. Change shared code only for what a renderer
uses, and confirm the other panel still behaves the same. `npm run check` type
checks and builds both, and tests of shared logic cover both.
[Capture](ui-verification.md#drive-either-panel) the affected state in each
panel.

## State ownership and component patterns

`Controller` owns scope and coordinates reads and actions. `ViewRefresh` runs
one view read at a time and drops stale views. `TaskDetailLoader` merges Chat
and Activity and reads turn history. `TaskSelection` tracks the current task and
tab so outdated reads cannot replace a newer selection.

- `controller.selection` selects tasks and tabs, and leaves the selection.
- `controller.taskActions` runs task mutations.
- `controller.newTasks` loads the new-task composer and Advanced task form.
- `controller.projects` adds, renames, removes and picks projects.
- `controller.changes` reads changes and removes worktrees, and
  `controller.taskDetails` shows a turn's activity.
- `controller.dialogs` keeps dialog drafts.
- `controller.panelSettings` loads Settings and saves panel preferences.
- `controller.submit` submits dialogs.
- `controller.session` holds session memory.
- `controller.undo` holds the undo history and the undo toast's notice.

Render from the current snapshot. Read changing values with
`controller.getSnapshot()` in action handlers. Keep scope checks in the
controller so late replies can't update a different selection. List rebuilt read
data in `READ_FIELDS` (`app/state/patch-state.ts`) so unchanged values keep
their references.

### New-task composer

The composer (`features/delegation/new-task/`) and the Advanced task dialog
share settings reads, task defaults, submission policy and task-start arguments.
Their read progress and retry logic live in
`features/delegation/delegate-reads.ts`. Both start with the default worker
profile from settings.

Both forms use the
[task start provider rule](configuration.md#provider-selection). The composer
treats its draft model as the profile default, even if saving it fails. Advanced
treats its model as a task override and looks up the saved profile model when
the field is blank.

## Shared controls

Reuse the [React controls](react-panel.md#shared-controls) or
[mod controls](claude-code-mod.md#shared-controls-and-forms). Key repeated
controls by task or row ID so sorting and filtering preserve identity. Give icon
actions accessible names. Keep search text separate from the selection.

Keep unsent input through refreshes. Apply the same validation and pending
checks to Enter and the submit button. Submit dialogs through
`controller.submit` to keep errors, busy state and the scope captured when the
dialog opened together. Only send messages or run the requested action after
submission.

## Layout stability

Keep controls in place across loading, success and failure. Reserve room for
changing content and show progress within existing space. Preserve reading
position when rows arrive or change size. Respect reduced motion.

## Loading and pending UI

Show progress beside the affected content. Keep navigation, labels and known
values visible. Disable only actions that depend on the pending read. If a
control has a value but can't be edited yet, disable it without a spinner. Show
errors and retries where the read failed.

## Page navigation

`app/navigation/pages.ts` defines each page's identity, availability and
retention. Navigate through the controller so its guards apply.

- Tasks and Settings are available in chat and global scope.
- Projects needs a connected, resolved global scope.
- Busy work and open modal dialogs block navigation.
- A host scope change into a chat moves a global-only page back to Tasks and
  invalidates stale dialogs.

## Undo

Use `controller.undo` or the action context's `undo` for deliberate user edits.
Use `change` for a service mutation. It waits for earlier changes and counts
once the service confirms it. Use `record` for a change already made locally.
Capture values when the change starts. Steps call service tools or session
memory and report failures in plain language.

Set `toast` when a change removes something from view. List a bulk change's
`items` and give a `view` such as `taskView` when the label needs context.
Refresh independent reads when `undoRevision` changes. Exclude automatic changes
and actions that start work or reach the worker.

## State and persistence

The controller keeps session memory apart from view state that can survive a
reload.

- **Session memory:** `controller.session` (`app/state/session/`) holds per-task
  tabs, composer visibility, reading positions, opened and viewed files in
  Changes, question answers and new-task options. It lasts until the controller
  is replaced.
- **Composer model and reasoning:** saved on the service as profile settings.
  See [New-task composer](#new-task-composer).
- **Panel settings:** display preferences such as worker icons are service
  settings under `panel`, so they import and export with the rest. Every update
  wait view carries them, and the controller keeps them in `panelSettings`. Add
  a new one as a leaf of that group and a row in the Appearance section. A
  setting changed only from its own control, such as a preview's **Wrap lines**,
  needs no row and saves through `controller.panelSettings`.

`app/state/persistence/` validates saved dialogs against freshly loaded projects
and tasks. Settings and task forms reload their data on restore or retry. See
[browser storage](react-panel.md#browser-storage) and
[mod storage](claude-code-mod.md#state-ownership-and-component-patterns) for
what survives a restart.

- Conversation IDs and authentication tokens are never saved as view state or
  drafts.
- Closing or submitting a dialog removes its saved descriptor. Settings stays
  open after saving and updates its draft baseline.
- Changing scope invalidates outstanding reads and closes stale dialogs. The
  panel never repeats a submitted mutation.

## Feature integration points

- **Changes** (`features/changes/`) owns change reads, file selection, worktree
  actions and the Changes tab. File viewers stay in `features/file-preview/` so
  other views can reuse them.
- **Unread** (`features/tasks/unread/`) owns read tracking. The service stores
  read state. The panel updates the list optimistically and reconciles on
  refresh. Chat records only content it has loaded and shown at the latest
  position. Keep reading position and the unread divider coordinated, so
  incoming events never move a reader through history or briefly mark an open
  task unread.
- **Chat:** browser-safe conversation functions in
  `src/core/shared/tasks/conversation/` serve both the service and the preview.
  Task actions own send, queue and interrupt. Transports deliver streamed drafts
  separately from stored messages. `DraftFollower` keeps completed streamed and
  task-list drafts shown until Chat holds the stored message, or until a Chat
  read that started later finds none, so a finished reply never disappears in
  between. A view's list and Chat come from one service snapshot, so the Chat in
  the view whose list ends a draft already counts as later.
- **Settings:** the form builds typed sections and rows from the service's
  inputs and unsaved values. Save only changed fields, preserve disabled budget
  amounts and keep section drafts during navigation and validation. Match search
  terms against metadata, including the schema's `keywords`, so editing a result
  keeps it in place.
