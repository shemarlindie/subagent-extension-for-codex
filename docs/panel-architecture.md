# Panel architecture

Use this guide when you change the React panel, its state or its transports.

- [The panel guide](panel-guide.md) describes user-visible behavior.
- [UI verification](ui-verification.md) covers browser checks.
- [Architecture](architecture.md) covers the service and shared code boundaries.

The embedded MCP App and the standalone console share one React application.
Bootstrap (`app/bootstrap.tsx`) picks the host bridge or HTTP transport, and
rendering and forms use the same controller for both. The production build
embeds the application in `dist/app.html` without development fixtures.

The Claude Code mod runs the same controller and draws its own views, so it
imports this panel's selectors, wording and form rules. Keep those in modules
without React, beside the components that use them.

The page loads nothing beyond itself and the service API. The embedded panel
declares no external domains in its MCP App metadata, and the service sends the
standalone console a matching Content Security Policy. Keep scripts, styles,
fonts and images inline, and don't load remote content that a worker could name.

## Module boundaries

Paths in this guide are relative to `src/panel/` unless they start with `src/`
or `dev/`.

| Area          | Responsibility                                                     |
| ------------- | ------------------------------------------------------------------ |
| `app/`        | Application composition, navigation, state and async coordination. |
| `features/`   | Domain UI, actions, selectors and feature styles.                  |
| `shared/`     | Reusable primitives, dialogs, forms and cross-feature helpers.     |
| `transports/` | HTTP/SSE and MCP bridge connections behind a common contract.      |
| `dev/panel/`  | Fixtures and the mock host, excluded from production.              |

The panel imports browser-safe contracts and domain functions from
`src/core/shared/<feature>/`, never service modules.

Keep helpers, focused tests and styles beside the feature or component they
serve. Global tokens and resets live in `styles/`, and application layouts in
`app/styles/`. `styles/app.css` imports production CSS in cascade order.

Some features have boundaries worth knowing:

- **Changes** (`features/changes/`) owns change reads, file selection, worktree
  actions and the Changes tab. File viewers stay in `features/file-preview/` so
  other views can reuse them.
- **Unread** (`features/tasks/unread/`) owns read tracking. The service stores
  read state. The panel updates the list optimistically and reconciles on
  refresh. Chat records only content it has loaded and shown at the latest
  position. Keep reading position and the unread divider coordinated, so
  incoming events never move a reader through history or briefly mark an open
  task unread.

## State ownership and component patterns

`Controller` (`app/state/controller.ts`) owns scope and async coordination, and
delegates feature work to loaders and actions. `ViewRefresh`
(`app/state/view-refresh.ts`) runs view reads one at a time and drops views
older than the last one, and the controller applies the parts that still fit.
`TaskDetailLoader` (`features/tasks/task-detail-loader.ts`) merges Chat and
Activity from the panel's views and reads turn history. `TaskSelection`
(`app/state/task-selection.ts`) decides which task and tab the panel shows and
keeps selection generations, which make outdated detail reads obsolete. The
controller retains scope invalidation and resets the selection when the scope
changes. Components use these entry points:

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

Components read the immutable snapshot with `useSnapshot` and call controller
actions. To keep a change from rendering what it doesn't affect:

- Select only the fields a component renders, as in
  `useSnapshot(["busy", "dialog"])`. A helper that needs several fields takes a
  named field constant, such as `TASK_LIST_FIELDS`.
- Read state needed only when the user acts with `controller.getSnapshot()` in
  the handler. Copy state outside React, such as the page title, from a
  `controller.subscribe` listener.
- List read data that each refresh rebuilds in `READ_FIELDS`
  (`app/state/patch-state.ts`), so patches keep its unchanged references.
- Wrap rows of lists that change one item at a time in `memo`, and give them
  data, ids and stable callbacks. A row that acts on its task takes the task's
  id and looks the task up when the user acts.
- Keep transport revisions and draft following outside rendering.

Components read session memory with `useSessionState(scope, id, select?)` and
write partial updates. Select stable fields or references to avoid unrelated
rerenders. Scroll hooks update stable reading cells without notifying on every
scroll. Answered questions clear their entry.

Forms keep editable drafts in React Hook Form, so refreshes preserve field nodes
and unsent input. A keystroke renders only its field: components around it watch
only what they show, such as whether it's empty, with `useWatch` and `compute`
or a session state selector. A form with many fields memoizes them and passes
them the `useForm` object, since `useFormContext` renders every field whenever
the form state changes.

Use Base UI (`@base-ui/react`) with project styling for dialogs, tabs,
selection, autocomplete and switches. Keep simple buttons, text inputs and
textareas native, except the shared Base UI search field. Reuse the shared
selection fields and `TabList` for consistent keyboard and focus behavior. Keep
search text separate from selected values in lookup fields. When selection can
change outside a tab strip, reveal the selected tab without scrolling its
parent.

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

The project chip's **Add project…** opens the Add project dialog marked
`forNewTask`. After registration, the controller passes the project to
`controller.newTasks.projectAdded`, and the chip selects it, so the task list
keeps its scope.

## Layout stability

Content stays where the reader left it when something loads, fails, retries,
arrives or leaves. Use the first approach that fits:

1. **Keep the element.** Render one element across loading, ready and error
   states, as `LoadingSwap` and the plan card's header row do.
2. **Reserve the space.** Size a placeholder like the content it stands in for,
   with a matching skeleton or a size the data already gives, such as a row
   count. Keep room for content that comes and goes, as the chat's working line
   and hover actions do.
3. **Overlay pending feedback.** Show progress and spinners within existing
   space, as `AsyncControl` and the file preview's progress bar do. Keep a
   control in place while its action runs, marked busy.
4. **Animate the rest.** When a size must change, use the [Motion](#motion)
   primitives so neighbors slide. `Presence` collapses content that arrives or
   leaves, and `useAnimatedHeight` eases a box that grows or shrinks.

## Motion

Motion shows what changed and eases the size changes that
[Layout stability](#layout-stability) can't avoid. Reuse the primitives in
`shared/components/motion/` for presence, keyed lists, height changes and
changing text. Keep the JavaScript `MOTION` values and their matching CSS tokens
in sync. Loading timing has its own configuration.

- Use Base UI's transition attributes for its popups and collapsible panels.
- Keep padding and borders inside a collapsing panel so they don't disturb its
  height animation.
- Give children animated by `useAutoList` their own layout boxes, without
  `Presence` wrappers.
- Make controls inert while they leave.

Animations must preserve reading position. Use opacity for arrival fades in
measured timelines. Avoid row transforms, which can distort measurements and
grow the scroll area. Chat eases message height changes and reports intermediate
sizes to `useReadingScroll`, which glides to the new end while following
overflowing content. Respect reduced-motion preferences. Skip animation when the
Web Animations API is unavailable, including in tests.

## Loading and pending UI

Show feedback as soon as a read is pending. Keep the surrounding layout,
navigation, labels and known values visible, and keep still-valid content on
screen with progress beside it.

- When the content's structure is known, show a skeleton that matches it. Each
  feature builds its own skeleton layouts from shared `SkeletonShape` blocks.
- When layouts vary widely, as with file previews, show a centered spinner.

Use `SkeletonShape`'s text measurement helpers with the same typography and
width as the loaded content, so placeholders reserve realistic space. Plain
shapes suit icons and controls. `LOADING_SKELETON_CONFIG` sets the delay that
avoids flashes on fast reads and the minimum time a shown skeleton stays
visible.

Use `LoadingSwap` to hand off from a placeholder to content. It keeps the same
instance mounted through loading and readiness, and hides its inactive layer and
makes it inert. Keep task navigation mounted while task and tab reads finish in
place. Restore saved reading positions before revealing content. Avoid duplicate
status announcements when a parent already announces loading.

Forms and dialogs render their known structure immediately and finish async
reads in place, with stable labels, help text and control geometry. Show a
pending control like this:

- Input or textarea: `AsyncControl` overlays a spinner.
- Toggle: `FormSwitch` shows the pending state.
- Select with an unresolved value or options: `SelectField` with `loading`
  replaces its caret with a spinner and announces loading.

If a value is known but another pending read blocks editing, keep the value
visible and disable the control without a spinner. Disable actions that depend
on pending data and leave unrelated controls responsive. Replace failed reads
with local error and retry UI.

Turn on [Slow async reads](ui-verification.md#scope-and-host-controls) to
inspect pending states in the fixture UI.

## Shared controls

- `SearchField` shares Base UI input and clear-button controls between task and
  settings search. It clears on Escape and restores focus after clearing. Its
  `/` shortcut focuses the field on the visible page, and an inline key hint
  shows while the field is empty and unfocused. Tasks also blur on Escape when
  empty.
- `Notice` shows banner messages, and `NoticeText` shows expandable long text.
  Keep shared presentation out of feature-specific banner classes.
- `Icon` renders the shared icon catalog, and `Chevron` renders compact carets.
  Icons are decorative unless given a label. Each icon is an SVG in
  `assets/icons` listed in `ICON_NAMES`. Its artwork fills the 24-unit viewBox.
  Scale the source geometry and stroke width together until the artwork, strokes
  included, reaches the edges on its longer axis, and center it on the other.
  The icon unit test checks this fit and accepts only `path`, `circle`, `rect`
  and `g` elements without transforms, with unitless numbers. Every file sets a
  stroke width on the root `<svg>`, which the catalog requires. Pick `size` for
  the visible size, and render shapes that cover more area, such as squares, a
  little smaller than circles beside them.
- The `view-switch` and `view-option` classes style a Base UI `ToggleGroup` as a
  segmented control.
- `ProgressBar` and `ProgressRing` draw a decorative fill for a 0 to 1 value in
  the current color. Pair them with text or a label that states the value.
- `TooltipWrapper` labels controls for mouse and keyboard users. Base UI turns
  tooltips off for touch, so use `Infotip` for info triggers whose note must
  open on tap. Plain labels get compact padding, and formatted content gets even
  padding through `tooltip-popup-rich`. To show text the panel cuts off, measure
  it with `useClampOverflow`, disable the tooltip while the text fits, pass
  `triggerLabel={null}`, and make the text focusable only while it's cut off, as
  `ActivitySummary` does.
- `Button` variants cover primary, secondary, toolbar and inline actions. Pass
  `type="submit"` explicitly for form submission. Base UI button parts can reuse
  `buttonClass`. Domain controls such as task rows may keep their own native
  buttons and styles.

## Page navigation

`app/navigation/pages.ts` defines each page's identity, availability and
retention. The controller guards user-requested page changes:

- Tasks and Settings are available in chat and global scope.
- Projects needs a connected, resolved global scope.
- Busy work and open modal dialogs block navigation.
- A host scope change into a chat moves a global-only page back to Tasks and
  invalidates stale dialogs.

`PageOutlet` renders the registered pages. Tasks stays mounted while inactive to
preserve drafts and reading positions, with its container hidden and inert.
Projects and Settings unmount when you leave. The outlet restores focus to the
control that had it when you return to a retained page.

`PageFrame` provides a labeled full-width section, heading focus on entry, a
back control (`BackButton`) and actions. The Tasks page owns task selection and
inspector tabs. Add project and removal confirmation stay dialogs.

To add a page:

1. Declare its identity, label, scope requirement, retention policy and fallback
   focus target in `pages.ts`.
2. Add its component to the outlet's typed component map.
3. Keep its content in the owning feature, and use `PageFrame` when it has a
   heading and toolbar.
4. Navigate through the controller so the scope, busy and dialog guards apply.
5. Test its availability, URL restoration, lifetime and focus behavior.

## Extending the UI

- **Component:** add one when a section has a clear responsibility, reused
  presentation or an independent interaction. Compose sections in the inspector
  or shell. Keep networking and scope bookkeeping out of JSX. Put computed text,
  validation and tool calls in plain modules beside the component, without
  React.
- **Dropdown:** reuse the selection fields, and the project autocomplete for
  editable project suggestions. Pass `appearance="inline"` for a borderless
  trigger that reads as text, like the header's project scope.
- **Styles:** keep primitive styling beside its component or dialog. Define
  surface colors through CSS variables in `styles/theme.css`, and put panel
  layout in `app/styles/`. Mix translucent gray fills from `--tint`. Add solid
  grays as theme tokens, where dark theme gives each the same `--cool` share of
  the accent. Give anything that floats, such as menus, toasts and floating
  buttons, `--raised-bg` and `--raised-shadow` with no border. Dialogs use
  `--dialog-bg`.
- **Form:** add one for a new user-reviewed operation. Share fields and footers,
  declare its typed dialog variant, and export a `defineDialog` definition from
  the form with its title, render function, optional title-row controls and
  initial focus. Register it in `shared/dialogs/dialog-registry.ts`.
  `DialogHost` stays a generic shell. Submit through `controller.submit` to keep
  busy and error handling and the scope captured when the dialog opened. Send
  messages or run tools only after the user submits.
- **Undoable action:** remember each deliberate user change in
  `controller.undo`, or the action context's `undo`. Use `change` for a change
  the service saves. It waits for earlier changes and steps, and counts once the
  service confirms it. Use `record` for a change already made, such as a local
  one. Steps call service tools or session memory with the values read when the
  change starts, never component state, and reject with a message the user can
  read. Set `toast` only when the change takes something off the screen, list a
  bulk change's `items`, and give a `view` such as `taskView` when the label
  doesn't name what changed. Views with their own reads, such as a project's
  archive, read again when `undoRevision` changes. Don't record automatic
  changes, such as Chat marking a task read, or changes that start work or reach
  the worker.
- **Selector:** add one for a pure calculation shared across views. Keep
  transport calls and mutations out of selectors.
- **Transport:** add one when the connection mechanism changes. Implement
  `Transport`, deliver `TransportEvents` and select it in bootstrap. Rendering
  and forms must not branch on HTTP versus MCP tool envelopes.

Keep scope handling in the controller. Task and detail generation checks discard
delayed responses after selection changes, and disposal cancels refresh
scheduling and connection resources.

## State and persistence

The controller keeps session memory apart from view state that can survive a
reload.

- **Session memory:** `controller.session` (`app/state/session/`) holds per-task
  tabs, composer visibility, reading positions, opened and viewed files in
  Changes, question answers and new-task options. It lasts until the controller
  is replaced.
- **Reload state:** the standalone console and the development host keep view
  choices (page, project, task, new-task view, filter, search and tab) in the
  browser URL. They keep open dialog descriptors, form drafts and the last
  Settings section in browser storage. A `dw_section` link param overrides that
  section once on load. Unsent task and new-task composer text also stays in
  browser storage until sent or cleared.
- **Task list width and collapsed project groups:** saved in browser storage
  wherever it is available. Groups expanded with **Show more** stay expanded
  while the project groups are shown.
- **Composer model and reasoning:** saved on the service as profile settings.
  See [New-task composer](#new-task-composer).
- **Panel settings:** display preferences such as worker icons are service
  settings under `panel`, so they import and export with the rest. Every update
  wait view carries them, and the controller keeps them in `panelSettings`. Add
  a new one as a leaf of that group and a row in the Appearance section. A
  setting changed only from its own control, such as a preview's **Wrap lines**,
  needs no row and saves through `controller.panelSettings`.

`app/view-state.ts` provides the reload adapters, and `app/bootstrap.tsx`
installs them. The development host mirrors view choices into its outer URL. A
real host keeps everything but view choices in its frame's storage, since the
host chooses each panel's view. Codex's panels share that storage, so a saved
dialog reopens only in the chat it was opened in. `app/state/persistence/`
validates and restores saved dialogs from the freshly loaded projects and tasks.
Settings and the task forms reload their data on restore or retry.

- Conversation IDs and authentication tokens are never saved as view state or
  drafts.
- Closing or submitting a dialog removes its saved descriptor. Settings stays
  open after saving and updates its draft baseline.
- Changing scope invalidates outstanding reads and closes stale dialogs. The
  panel never repeats a submitted mutation.
- Collapsing the embedded panel hides dialogs and keeps their drafts for when it
  expands.

## Feature integration points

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
  amounts, and keep section drafts during navigation and validation. Search and
  browsing share mounted controls to retain drafts and field identity. Search
  matches metadata independently of draft values, so editing a result keeps it
  in place. Synonyms come from each setting schema's `keywords` metadata.
- **Task list:** past 500 loaded rows, `WindowedRows` mounts only the rows near
  view and keeps the open and focused rows mounted. Work from list data, such as
  selection does, since other rows may not be in the DOM.
- **Activity:** grouping keeps the original events for debug inspection. Render
  event data only when its inspector opens. Original responses load from the
  service while that inspector is open and are released when it closes.
- **File preview:** `features/file-preview/` owns format detection and reusable
  viewers. See the
  [file-preview guide](../src/panel/features/file-preview/README.md) for
  rendering policy and limits.

## Build and verification

`scripts/build-panel.mjs` builds self-contained HTML with no runtime CDN
requests. It uses its own build configuration, separate from the development
host, and rejects service, development and test code in the bundle. Edit the
source files and rebuild to regenerate the HTML.

Controller and transport tests cover scope, races and lifecycle. Component tests
cover interactions and draft preservation. Use
[UI verification](ui-verification.md) for browser layout and native host
placement.

### Render report

`npm run report:renders` runs each scenario in
`tests/ui/render-audit/render-scenarios/` against the app shell in jsdom and
writes `render-report/render-report.md`. It lists wasted renders, whose output
matches the output before, with a likely cause. The report never fails. Fix a
finding when the fix adds less complexity than the render costs, and add a
scenario for a new kind of change, such as a new read or user action.

To measure a change, save results on each version and compare them. `save` keeps
each scenario's median render time over 7 runs. Times come from React's
development build and vary by a few percent between runs.

```sh
node scripts/compare-renders.mjs save before
node scripts/compare-renders.mjs save after
node scripts/compare-renders.mjs before after
```

`tests/ui/render-audit/render-guards.test.ts` runs with `npm test` and fails
when a protected isolation result regresses. Add a guard with a fix worth
keeping.
