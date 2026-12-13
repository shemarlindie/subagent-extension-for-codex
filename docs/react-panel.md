# React panel

Use this guide for the embedded MCP App and standalone console. See
[Panel architecture](panel-architecture.md) for shared state and behavior. Paths
below are relative to `src/panel/` unless they start with `src/` or `dev/`.

Bootstrap (`app/bootstrap.tsx`) picks the host bridge or HTTP transport, and
rendering and forms use the same controller for both. The production build
embeds the application in `dist/app.html` without development fixtures.

The page loads nothing beyond itself and the service API. The embedded panel
declares no external domains in its MCP App metadata, and the service sends the
standalone console a matching Content Security Policy. Keep scripts, styles,
fonts and images inline, and don't load remote content that a worker could name.

## Module boundaries

`app/` composes the UI, `features/` owns domain components and `shared/` holds
reusable controls, dialogs and forms. The mock host and fixtures live in
`dev/panel/`.

Keep helpers, focused tests and styles beside the feature or component they
serve. Global tokens and resets live in `styles/`, and application layouts in
`app/styles/`. `styles/app.css` imports production CSS in cascade order.

## State ownership and component patterns

Components read the immutable snapshot with `useSnapshot` and call controller
actions. To keep a change from rendering what it doesn't affect:

- Select only the fields a component renders, as in
  `useSnapshot(["busy", "dialog"])`. A helper that needs several fields takes a
  named field constant, such as `TASK_LIST_FIELDS`.
- Copy state outside React, such as the page title, from a
  `controller.subscribe` listener.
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
selection fields and `TabList` for consistent keyboard and focus behavior. When
selection changes outside a tab strip, reveal the selected tab without scrolling
its parent.

The new-task project chip opens **Add project…** with `forNewTask` set. After
registration, `controller.newTasks.projectAdded` selects the project without
changing the task list's scope.

## Motion

Motion shows what changed and eases the size changes that
[Layout stability](panel-architecture.md#layout-stability) can't avoid. Reuse
the primitives in `shared/components/motion/` for presence, keyed lists, height
changes and changing text. Keep the JavaScript `MOTION` values and their
matching CSS tokens in sync. Loading timing has its own configuration.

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
overflowing content. Skip animation when the Web Animations API is unavailable,
including in tests.

## Loading and pending UI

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

Keep form fields mounted while their values load. Use the matching pending
state.

- Input or textarea: `AsyncControl` overlays a spinner.
- Toggle: `FormSwitch` shows the pending state.
- Select with an unresolved value or options: `SelectField` with `loading`
  replaces its caret with a spinner and announces loading.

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

`PageOutlet` renders the registered pages. Tasks stays mounted while inactive to
preserve drafts and reading positions, with its container hidden and inert.
Projects and Settings unmount when you leave. The outlet restores focus to the
control that had it when you return to a retained page.

`PageFrame` provides a labeled full-width section, heading focus on entry, a
back control (`BackButton`) and actions. The Tasks page owns task selection and
inspector tabs. Add project and removal confirmation stay dialogs.

To add a page:

1. Declare identity, scope, retention and fallback focus in
   [`app/navigation/pages.ts`](panel-architecture.md#page-navigation).
2. Add its component to the outlet's typed component map.
3. Keep its content in the owning feature, and use `PageFrame` when it has a
   heading and toolbar.
4. Test availability, URL restoration, lifetime and focus behavior.

## Extending the UI

- **Dropdown:** reuse the selection fields. Pass `appearance="inline"` for a
  borderless trigger that reads as text, like the header's project scope.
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
  `DialogHost` stays a generic shell.

## Browser storage

- **Reload state:** the standalone console and the development host keep view
  choices (page, project, task, new-task view, filter, search and tab) in the
  browser URL. They keep open dialog descriptors, form drafts and the last
  Settings section in browser storage. A `dw_section` link param overrides that
  section once on load. Unsent task and new-task composer text also stays in
  browser storage until sent or cleared.
- **Task list width and collapsed project groups:** saved in browser storage
  wherever it is available. Groups expanded with **Show more** stay expanded
  while the project groups are shown.

`app/bootstrap.tsx` installs the adapters from `app/view-state.ts`. The dev host
mirrors view choices into its outer URL. Codex chooses each panel's view and
shares frame storage across panels. A saved dialog reopens only in its original
chat. Collapsing the panel hides dialogs and keeps their drafts.

## Feature integration points

- **Settings:** search and browsing share mounted controls to retain drafts and
  field identity.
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
