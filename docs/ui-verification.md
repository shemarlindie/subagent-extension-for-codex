# UI verification

Check both panels against the [design review](#design-review). For interactive
checks, see the [browser workflow](#workflow) and
[Claude Code verification](claude-code-mod.md#build-and-verification).
[Local development](development.md#panel-dev-host) covers setup and
[fixture recording](development.md#recorded-fixtures).

## Drive either panel

`npm run panel:capture` defaults to Codex. Add `--surface claude-code` for
Claude Code. Find task IDs with `npm run panel:fixtures` and options with
`--help`. Use `--inspect` to list roles and names. Claude Code desktop replay
also lists control keys and selectors.

```sh
npm run panel:capture -- --task preview-plan --inspect
npm run panel:capture -- --surface claude-code --task preview-plan --inspect \
  --target plan --pad 8 --out step.png
npm run panel:capture -- --surface claude-code list \
  --click search-tasks --type config --press Enter \
  --click task-preview-question --click review-request \
  --wait 'role=button[name="YAML"]' --out question.png
```

- `--task <id>` opens Chat in Codex or the task desk in Claude Code. Choose
  `--width 360`, `480` or `760`, or set `--size WIDTHxHEIGHT` in pixels. Use
  `--theme light` or `dark`.
- `--host '{"planUsage":"limited"}'` sets fixture options. Both support
  `claudeUnavailable`, `claudeSignInEnding`, `managedPolicy`, `planUsage`,
  `successfulBudgetUpdates`, `slowAsyncReads`, `taskList`, `addedProjects`,
  `removedProjects` and `projectNames`. See
  [host controls](#scope-and-host-controls) for values.
- Steps run in order. `--click`, `--hover` and `--wait` take a
  [Playwright selector](https://playwright.dev/docs/other-locators) that matches
  one element. Use `--wait-hidden` to wait until all matches disappear. `--type`
  types into the focused field. `--press` presses a key such as `Enter`.
- Repeat `--out file.png`, `--aria tree.yml` or `--log calls.json` at any step.
  The log shows Codex bridge entries or Claude fixture calls with arguments,
  results and errors in completion order. It omits uploads and file pages.
  `--target <selector>` crops subsequent screenshots with optional `--pad <px>`.
  Use `--target ''` to return to the whole panel.
- If a step fails, look for `*-failure.png` and `*-failure.yml` beside the first
  output. With only `--inspect`, look for `capture-failure.*` in the working
  directory. If a Claude Code scene fails to open, check the last drawing in
  `*-failure.json` when available. With `--dir`, startup errors appear in
  `report.json`.

### Compare revisions

```sh
npm run panel:capture -- --task preview-plan --base HEAD
npm run panel:capture -- --surface claude-code --task preview-plan --base HEAD
```

Without an explicit output, the command prints a new directory containing the
final view and `report.json`. Use `--dir <folder>` to choose its parent.
`--base <ref>` replays the steps against a trusted Git revision using the
current fixtures and dependencies. It compares the final view and saves
`before`, `after` and a red `diff.png` for changed pixels. Explicit outputs come
from the working tree. Differences do not fail the command.

## Claude Code pane captures

Start with desktop replay (480 × 900 px, light theme). Check 360 px for narrow
layouts and 760 px for wide ones.

```sh
npm run panel:capture -- --surface claude-code task
npm run panel:capture -- --surface claude-code checkout --width 360 --theme dark
npm run panel:capture -- --surface claude-code discard --width 760
npm run panel:capture -- --surface claude-code --task preview-plan \
  --host '{"filePicker":"multiple"}' --click browse-files --wait draft-files \
  --click draft-files --out attachments.png
```

Install [Claude Code](claude-code-mod.md#claude-code-api) on your PATH or set
`SUBAGENT_PLATFORM_CLAUDE_PATH` to its executable. For screenshots, install
Chromium with `npx playwright install chromium`.

The Claude Code dev host and graphical captures replay a pinned Claude Desktop
build. On first use they download it from Anthropic (441 MB) and keep its
renderer archive, `ion-dist.asar`, in
`~/.cache/subagent-platform/claude-desktop/<version>/`. The download needs
`unzip`. To replay another build, such as the installed app, set
`CLAUDE_DESKTOP_ASAR` to its `ion-dist.asar`. Replay may not work with other
builds. Terminal captures and `--tree` don't need Claude Desktop.

To move to a newer build, update `BUILD` in
[`renderer.ts`](../dev/claude-code/capture/renderer.ts) with the version, the
zip URL that
`https://api.anthropic.com/api/desktop/darwin/universal/zip/latest/redirect`
redirects to, and the zip's SHA-256. Then update the names that `desktop.html`
imports and `renderer.ts` loads until captures pass.

Captures and the dev host run the mod in an isolated project with a fixture MCP
server. A local endpoint rejects model calls. Desktop replay sends input to the
CLI and redraws on updates. Verify native focus, scrolling and app shortcuts in
the host.

Use `--target` for close-ups. A redraw can detach the element during
Playwright's `locator.screenshot()`.

Omit `--task` to use a prepared scene. Choose `task` (default), `input`, `list`,
`chat`, `changes`, `settings`, `checkout`, `projects`, `removal` or `discard`.
Use `input` for the question form and `chat` for Conversation.

- `--tree` saves the CLI drawing as JSON without Chromium.
- `--platform terminal` records the interactive CLI and renders its output with
  xterm.js. Use the default task or choose a fixture with `--task preview-plan`.
  Terminal capture requires Unix and Python 3. Terminal and tree captures take
  `--size` in columns and rows and skip browser steps.
- `--platform vscode` and `--platform mobile` request separate CLI drawings.
  Screenshots simulate them with the desktop renderer. Verify native behavior in
  each app.

## Workflow

1. Reuse the `panel-dev` server from `.claude/launch.json` (port 5317), or start
   `npm run dev:ui`. Start `service-dev` (port 17317) only for live data. Start
   or restart a server without asking, and tell the user when you do.
2. Open `http://127.0.0.1:5317` and choose **Surface**. For Codex, set **Data**
   to **Fixtures**. Claude Code always uses fixtures.
3. Check the relevant scenarios at narrow and wide widths, and in both themes
   when layout or styling changes. Check keyboard navigation, focus, loading,
   error and empty states when the change involves them.
4. Afterwards, use **Reset projects** and clear **Claude Code unavailable** and
   **Claude sign-in ending** if you changed them. Stop the servers you started,
   and leave others running.

Fixture mode makes no model calls and sends nothing to a real parent chat. Its
interactions still update fixture state and temporary Git repositories. Use live
data only for behavior fixtures cannot show. During a read-only live check,
select **Launch: Global** and do not start tasks.

To add fixtures, build events with the typed builder in
`dev/panel/scenarios/timeline.ts` or record them. Add a fixture for every new
activity row or event kind in its owning scenario module, and register it in
`dev/panel/scenarios/fixtures.ts`. `preview-sdk-fixtures.test.ts` checks event
payloads and replays Claude SDK messages through the Claude provider.

## Screenshots

Capture the panel, never the whole dev host page. Screenshot the whole panel for
context or the changed element, such as a dialog or row, for detail. Use both
when the change is small within the panel. Screenshots people will see need 2x
pixels, which the command and `withPanel` produce. The built-in browser pane
captures at 1x, so use it only for checking. Add other widths or themes only
where they look different.

### Screenshot command

A dev host link selects the panel through its `surface` parameter. Pass the link
without `--surface`. For Claude Code screenshot comparisons, use
`--surface claude-code` with a scene or task instead of a link.

```sh
npm run panel:capture -- "/?data=fixtures&display=fullscreen&dw_page=settings&dw_section=about" \
  --click 'role=region[name="Codex"] >> role=button[name=/CLI upgrade/]' \
  --wait 'role=region[name="Codex"] >> text="Upgrade"' \
  --target 'role=region[name="Codex"]' --pad 12 --out codex.png
```

- The link is a dev host URL or path. Its params set the theme, display and
  width.
- `--host '<json>'` saves other [host settings](#scope-and-host-controls) before
  the page loads, keyed as in `Settings` in `dev/panel/host/host-helpers.ts`.
  Settings that hold JSON, such as `managedPolicy`, take it as a string:
  `--host '{"managedPolicy":"{\"claude\":{\"prompts_denied\":true}}"}'`. Link
  params apply over these, and unknown keys are ignored.
- The [shared steps](#drive-either-panel) run inside the iframe. The command
  grows the viewport to fit the target. Claude Code keeps its measured viewport,
  so increase `--size` if the target cannot fit.
- The Bridge log waits for calls to settle. Check it for host requests such as
  `open file` after **Open**.
- Console and page errors print as they happen.

### Screenshot scripts

For other flows, keep a script in your scratch folder and run it from the
checkout with `npx tsx < <script>.mts`, so it resolves the checkout's modules
and packages:

```ts
import { expect } from "@playwright/test";

import { withPanel } from "./dev/panel/capture/panel-video.ts";

await withPanel(
  "/?data=fixtures&display=fullscreen&dw_page=settings",
  async ({ panel, click, waitForAnimations, screenshot }) => {
    await click(panel.getByRole("tab", { name: "About" }));
    await expect(panel.getByRole("heading", { name: "About" })).toBeVisible();
    await waitForAnimations();
    await screenshot("about.png", {
      target: panel.locator(".settings-about-body"),
    });
  },
);
```

- Playwright's own clicks and element screenshots miss inside the zoomed panel.
  Use `click(locator)`, `hover(locator)` and `screenshot(out, { target, pad })`
  instead.
- Collapsible panels, popups and dialogs animate as they open. Wait for content
  that identifies the view, then call `waitForAnimations` before a screenshot,
  click or hover. It waits for the panel's animations that end, and skips loops
  and scroll-driven ones.

Avoid Playwright's `animations: "disabled"`. It also ends scroll-driven
animations, so scrolling lists show their edge fades as if scrolled to the
bottom. For an intermediate frame, use a [recording](#recordings).

`waitForAnimations` waits for animations, not content. The live conversation and
streaming fixtures in the [catalogue](#fixture-catalogue) repeat and have no
final state, so record them instead.

## Recordings

Install Playwright Chromium and FFmpeg. Record either fixture panel with a dev
host link and ordered actions. The command saves `panel.mp4` in `--dir`. Use
`--play <ms>` for a minimum playback duration.

```sh
npm run panel:record -- '/?surface=claude-code&dw_task=preview-edit-log' \
  --click '[data-press-key="tab-changes"]' --wait 'text=added.txt' --dir tabs
```

For custom captures, run a [script](#screenshot-scripts) that calls `record`.
For example, record a streamed reply from the chat timeline:

```ts
import { withPanel } from "./dev/panel/capture/panel-video.ts";

await withPanel(
  "/?data=fixtures&display=fullscreen&dw_task=preview-live-conversation&dw_tab=chat",
  async ({ panel, record }) => {
    const reply = panel.locator("[data-streaming]");
    await reply.waitFor({ timeout: 60_000 });

    await record(
      "video-captures/chat.mp4",
      () => reply.waitFor({ state: "hidden", timeout: 60_000 }),
      {
        target: panel.locator(".chat-timeline"),
        output: { width: 960, height: 960 },
      },
    );
  },
  { panelSize: { width: 640, height: 720 }, scale: 1.5 },
);
```

- `withPanel` accepts `panelSize` and `viewport` in CSS pixels, plus `scale`
  (default 2).
- `record` defaults to the whole panel. A `target` is a locator resolved at the
  start or a rectangle in `page.mouse` coordinates. An exact `output` uses even
  dimensions and supports `contain` (default), `cover` or `stretch`. Resize the
  browser between MP4 recordings.
- For custom encoding, call `capturePngFrames(page, dir, actions)` from
  `dev/panel/capture/screencast.ts`. Use a fresh directory and one capture per
  Chromium instance. Feed its `frames.ffconcat` into FFmpeg with
  `-safe 0 -f concat -i <dir>/frames.ffconcat`.

### Feature demos

Record a demo to show a new or changed feature in use.

- Follow the order a user meets the feature. Start before it appears, show live
  content arriving, then cover every action, each way to do it, and states such
  as missing content.
- Hold each new state for one to two seconds, or longer when there is text to
  read.
- Use realistic mock content with nothing private in it. Plain shapes make
  scrolling and zooming hard to follow.
- Draw a pointer that follows `page.mouse`, since recordings have none. Ease it
  between targets and shrink it on each press.
- Caption each step in one sentence below the panel, inside `record`'s `target`.
  Name the keys and gestures it uses.
- Simulate a trackpad pinch with small wheel steps while `Control` is held.
- Make demo-only fixture changes, such as revealing a task's events one at a
  time, in [another checkout](#comparison-recordings).
- Log the state after each step to catch missed clicks, then look over a contact
  sheet:
  `ffmpeg -i demo.mp4 -vf "fps=1/2,scale=400:-1,tile=8x8" -frames:v 1 sheet.png`.
- Show the user the video before adding it to the pull request, and replace it
  when the behavior changes.

### Comparison recordings

Add `--base <ref>` to replay the same actions against a trusted Git revision and
the working tree. Each side uses the current fixtures and dependencies. The
folder gets `comparison.mp4`, `comparison.png` and `report.json`.

For layout checks, freeze the fixture clock at `--start <ms>` and inspect
`comparison.png`. This example holds the reply at 22 seconds. With `--base`,
`--play 0` is the default. Interactions and UI animations still run.

```sh
npm run panel:record -- '/?surface=claude-code&dw_task=preview-live-conversation' \
  --base HEAD --start 22000 --play 0 --dir replies
```

For motion and scrolling, use `--start 20000 --play 5000` to play five seconds
from the 20-second mark. Review `comparison.mp4`. Each side polls and renders
independently, so even identical builds can show different text for over a
second.

`withComparison` records one fixture scenario on several versions of the panel
and joins them side by side into a video, stills or both. Each side shows a
header with its label, an optional note, a shared caption and live readouts. For
example, compare a variant of one file with the working tree:

```ts
import { withComparison } from "./dev/panel/capture/comparison.ts";

await withComparison({
  sides: [
    {
      label: "Before",
      note: "Native smooth scroll",
      color: "#b74331",
      source: {
        folder: "<scratch>/variants/before",
        paths: ["src/panel/features/tasks/evidence/end-follower.ts"],
      },
    },
    { label: "After", color: "#16825e" },
  ],
  path: "/?data=fixtures&display=fullscreen&dw_task=preview-live-fast-streaming&dw_tab=chat",
  clock: { startMs: 2000 },
  playMs: 7500,
  out: "video-captures/chat-scroll",
  caption: "Same reply · 1,500 characters per second",
  readouts: [
    {
      label: "Distance from latest",
      unit: "px",
      value: (panel) => {
        const chat = panel.document.querySelector(
          '[aria-label="Chat history"]',
        )!;
        return chat.scrollHeight - chat.clientHeight - chat.scrollTop;
      },
    },
  ],
  scenario: async ({ panel, play }) => {
    await panel.locator('[data-streaming="true"]').waitFor();
    await play();
  },
});
```

- A side's `source` sets the code it shows. Without one, it serves the working
  tree. Pick the source, or another approach, that isolates the change best, and
  say in the PR which you used:
  - **Git revision**, `{ ref }`, builds the selected panel with the current
    fixtures. Use this for Claude Code. File overlays apply only to Codex.
  - **Swapped files**, `{ ref, paths }` or `{ folder, paths }`, put those files
    at a Git ref or from a folder into today's panel and fixtures. This suits a
    change in a few files whose imports still match. The run fails if the
    swapped files fail type checks or never load. The side is not a true old
    version of the app, so don't present it as one.
  - **Another checkout**, `{ checkout }`, serves a whole tree, such as one from
    `git worktree add --detach <scratch>/before <ref>` with `node_modules`
    linked from this checkout. This suits larger changes. The checkout needs the
    scenario's fixture and the fixture clock line in
    `dev/panel/scenarios/live-preview.ts`. Remove it afterwards with
    `git worktree remove`.
  - **A running dev host**, `{ origin }`, records any server you start. Its live
    fixtures run from page load on their own clock, so the sides can drift
    apart.

  For a style-only change, the scenario can make it on one side instead, such as
  by appending a style tag through `panel.locator("head")` before `play`.

- `scenario` runs once per side. It waits for readiness, then calls `play` with
  any actions to record the video, `still(name)` to save a labeled image, or
  both. Every side must do the same. A side that finishes its actions sooner
  holds its last frame until the slowest side ends. Afterwards, the scenario can
  probe the side's `origin`.
- `clock` holds the live fixtures at `startMs` until `play`, then runs them at
  `speed` (default 1) for `playMs` (default 0, for interactions only). Start
  just before the event under test, and slow the clock to stretch streaming.
  `animationSpeed` separately slows CSS animations and transitions, such as 0.25
  to show a collapse at a quarter speed.
- Each readout's `value` returns a number or text every animation frame, and a
  frame where it throws is skipped. Numbers show rounded with `unit`, or through
  `format`. Both functions run in the page, so they can't use the script's
  variables.
- Sides are 640 × 900 by default. Set `size` to fit more, such as 480 wide for
  four sides.
- `out` gets `comparison.mp4`, `<name>.png` for each still, and `report.json`,
  with each side's source and commit, readout samples, frame check and page
  errors. A failed run still writes the report.

Record in your own worktree, since another session can switch a shared
checkout's branch. Take stills before or after `play`, and avoid other heavy CPU
or GPU work while recording. Init scripts you add run in both the host page and
the panel frame, so check `location.pathname` first. Before sharing a video,
extract a frame from the middle with
`ffmpeg -ss <seconds> -i comparison.mp4 -frames:v 1 frame.png` and check that
each side shows the expected behavior.

## Design review

Check each affected surface at narrow and wide widths and in both themes.

- The next step is obvious, and each state the workflow checks has a designed
  view, per
  [Loading and pending UI](panel-architecture.md#loading-and-pending-ui).
- Content doesn't jump as states change, per
  [Layout stability](panel-architecture.md#layout-stability). Fast shifts are
  easy to miss, so check with **Slow async reads** or a recording with delayed
  reads.
- Hierarchy, spacing, alignment and typography match nearby UI.
- Controls follow the
  [shared conventions](panel-architecture.md#shared-controls), icon-only
  controls have accessible names, and focus order and touch targets work.
- Text meets WCAG AA contrast (4.5:1 for body text, 3:1 for large text and UI
  components) in each host theme.

Compare before and after screenshots for visible changes. Where these docs are
silent, recommend a fix and leave the rules as they are.

## Scope and host controls

Both panels share **Launch**, **Theme**, **Width**, fixture options and the
inspector. Changing theme or width keeps the current session. Changing launch
scope or fixture options starts a new one. The host saves settings in browser
storage. Links can override them with `launch`, `theme` and `width`.

Choose **Launch > Task** to pick a fixture on either surface. Links can open a
task tab (`chat`, `activity`, `changes` or `details`) or a settings section.

- Codex opens by default. Try
  `/?display=fullscreen&launch=global&dw_task=preview-plan&dw_tab=chat`.
- For Claude Code, try
  `/?surface=claude-code&dw_task=preview-edit-log&dw_tab=changes` or
  `/?surface=claude-code&dw_page=settings&dw_section=about`. The Bridge log
  skips successful update polls. Switching surfaces or closing the tab ends the
  CLI session.

Codex also accepts `data`, `display` and the panel's other `dw_*` parameters.
The following table includes Codex host capabilities.

| Control                               | Use                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Launch**                            | **Thread** shows one conversation's tasks. **Global** shows every project and conversation. `dev-thread` has `/demo/project` and `/demo/website` tasks, `other-thread` owns two, and `projects-thread` fills `/demo/mobile` and `/demo/docs` to show long and short project groups. |
| **Theme**, **Display**, **Width**     | Width offers 360, 480, 760 and Fill. A short 360px frame can scroll the whole inspector, so use a taller or wider frame to check the fixed-header layout.                                                                                                                           |
| **Send messages**, **Update context** | Vary the host capabilities the panel sees.                                                                                                                                                                                                                                          |
| **File downloads**                    | Off, **Export file** takes the service save path, as it does in Codex.                                                                                                                                                                                                              |
| **Successful limit updates**          | Lets budget Apply, Continue prefill and the send-button tooltip succeed without a service.                                                                                                                                                                                          |
| **Slow async reads**                  | Delays fixture content reads, including the initial task list, so you can inspect loading placeholders. Writes and live mode are unaffected.                                                                                                                                        |
| **Inspector > Bridge log**            | Lists tool calls, message and context requests, file downloads and display-mode changes, including those made while the inspector was closed. `served` names the source that answered each call.                                                                                    |
| **Inspector > Host settings**         | Holds the controls below.                                                                                                                                                                                                                                                           |

In **Global** with **All**, search for `preview-mobile` to see linked, detached
and missing checkouts. Add `parent=1` to try an unlisted path under `/projects`
in **Advanced task**.

In `projects-thread`, `/demo/docs` holds 60 read completed tasks, which **Done**
and **All** load a page at a time.

`tasks=long` adds 12 missing folders and 3,000 failed tasks in `/demo/history`.
Those tasks can't be pinned or archived. Use `tasks=standard` to reset.

Host settings:

- **File picker** in Claude Code uses the native dialog by default on local
  Macs. Set `filePicker` to `single`, `multiple`, `partial` (one missing file)
  or `cancel` to simulate the selection. The pane reads the files from the
  disposable project. **Slow async reads** delays the selection.
- **Sandbox cwd** supplies the chat directory. The default is the checkout,
  which is not a fixture project and shows **Allow tasks here**. Enter
  `/demo/website` to open that project.
- **Automatically add chat projects** matches the user setting of that name.
- **Claude Code unavailable** shows readiness notices in the panel and the New
  task form.
- **Plan usage** previews usage levels, stale readings, unavailable quota and no
  plan.
- **Managed policy (JSON)** takes discovery policies keyed by `claude` or
  `codex`. **Insert example** shows both providers. Leave it blank for neither.
- **Added projects** lists projects you registered. They persist across reloads
  until **Reset projects**.
- **Host style variable overrides** takes JSON. See
  [Measurement and checks in Codex](#measurement-and-checks-in-codex).

## Fixture catalogue

`npm run panel:fixtures` lists each fixture task's id and title, for
`dw_task=<id>` links.

| Task                                         | Scenario                                                                                                                                                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Review recorded edits                        | Typed SDK tool results replay through the mapper. Covers added, modified, deleted, command and incomplete rows and the command warning in both scopes.                                                            |
| Refactor the billing module                  | Running task with recorded modified, added and deleted files, command tags, incomplete files and a command warning.                                                                                               |
| Live: …                                      | Latest activity and clocks for thinking, tool, compaction, retry, rate limit, ordinary work, finishing, hook, background task and provider failure.                                                               |
| Live: conversation cycle                     | Repeats a 32-second turn with thinking, two streamed replies, a long tool command, compaction and completion with a wrap-up question. The second reply uses rich Markdown. Reloads show up to three recent turns. |
| Live: streaming reply                        | Chat draft grows over time and restarts.                                                                                                                                                                          |
| Live: fast streaming reply                   | A long draft grows at 1,500 characters per second and restarts, for checking that pinned Chat follows smoothly.                                                                                                   |
| Recorded: …                                  | Real SDK runs: steer, interrupt and send now, streamed reply, question interrupted and resumed, read-only MCP review.                                                                                             |
| Review the session prompt change             | Request attachments of every kind: chips, overflow and expansion, each viewer, a text note labelled `.md` and a missing file. A parent follow-up with two attachments of its own.                                 |
| Limit upload sizes                           | Parent-started turns, user and parent follow-ups, Markdown lists, tables, code, footnotes, relative links and images, HTML-like prose. Recorded changes remain after later commits.                               |
| Tidy the settings copy                       | Taken and pending steers, and queued messages including one from the parent. New steers and queued messages stay until reload.                                                                                    |
| Rename the feature flags                     | Interrupted task with a paused queue: a leftover steer, then two messages to reorder, edit or remove until reload.                                                                                                |
| Move the date helpers                        | Cost limit reached. The warning notice applies a higher limit without sending a message.                                                                                                                          |
| Finish the date helper migration             | Runtime limit reached. The warning notice applies a higher runtime limit without sending a message.                                                                                                               |
| Move the screens to the new layout           | Long Chat conversation for scrolling.                                                                                                                                                                             |
| Inspect upload retries with Ask for approval | Simulated Codex permission reduction in Chat, Activity and Details.                                                                                                                                               |
| Clean up the upload retries                  | Managed policy limited the mode: the note in Chat, effective values in run settings and Details.                                                                                                                  |
| Find legacy config readers                   | Managed policy lowered the reasoning: the note in Chat and the effective level in run settings and Details.                                                                                                       |
| Map the upload retry paths                   | Prompt cache timer counts down from 2m 30s at load, through the warning under 2 minutes, to expired. Context usage at 25%.                                                                                        |
| Port the transcript reader                   | Context usage at 81%, in the warning color, close to auto-compact.                                                                                                                                                |
| Review reconnect behavior                    | A child finishes during the next turn and appears once in its original history. Active children stay above the plan.                                                                                              |
| Check the release is ready                   | Two concurrent Claude children. One finishes and one fails.                                                                                                                                                       |
| Document the cache policy                    | Codex child Chat outcomes, root and child Activity, image views, reasoning summaries, web actions, shell output, compaction, usage, reply file citations, a wrap-up and whole-tree deletion consent.              |
| Stabilise the retry timer test               | Worktree recreated from its branch in a new session.                                                                                                                                                              |
| Migrate the config loader                    | Pending inline question and queue-only composer. Queued messages stay until reload.                                                                                                                               |
| Plan the sign-in rollout                     | Three stacked questions, single and multiple choices, and queue-only composer.                                                                                                                                    |
| Investigate session expiry regression        | Pending permission request.                                                                                                                                                                                       |
| Save the expiry findings                     | Pending Codex MCP tool approval that needs the user, with a short and a long argument.                                                                                                                            |
| File the expiry findings                     | The same MCP tool approval from Claude.                                                                                                                                                                           |
| Convert the test suite to the new runner     | Trimmed timeline, scrolling, View activity for turns inside and outside the recent window, and custom instructions in Details.                                                                                    |
| Move the API clients onto the retry wrapper  | Many turns, including a failure. View activity loads older turns separately and scrolls to recent ones.                                                                                                           |
| Catalogue the design assets                  | Thinking, images, documents, web search, plugin and memory signals.                                                                                                                                               |
| Tighten the task inspector layout            | Two committed turns, the **This turn** option, recorded changes and clean worktree removal.                                                                                                                       |
| Fix the flaky retry test                     | Failed run with a denied permission, a sync error and a session not fully saved. Removed worktree with its branch retained.                                                                                       |
| Rename the session store                     | Worker crash with uncommitted worktree edits: **Retry turn**, and the crash warning in worktree removal and **Delete task**.                                                                                      |
| Monitor session health                       | Rare SDK signals: Claude notes, two quiet info lines and a warning.                                                                                                                                               |
| Draft the release notes                      | Removed worktree and deleted branch.                                                                                                                                                                              |
| Tidy the field notes                         | Folder without Git: the fallback notice, the Project folder reason in Details and the possibly unrecorded command note.                                                                                           |
| Outline the sketch                           | Repository with no commits: the fallback notice. **Field notes** and **Sketch** show their icons in **Manage projects…**, and adding a path with `no-git` in it adds a folder without Git.                        |
| Speed up the production build                | 60-file recorded diff, listed as 61 files because its rename shows as a deletion and an addition. Removal asks before discarding checkout changes.                                                                |
| Profile the production build                 | Large added files and multiple pages of diff and file previews.                                                                                                                                                   |
| Plan: split billing                          | 3 of 7 steps done: the card, the row count and Plan rows in Activity.                                                                                                                                             |
| Plan: steered mid-step                       | Stale header after a taken steer.                                                                                                                                                                                 |
| Plan: finished                               | History row in Chat, with no card or row count.                                                                                                                                                                   |
| Plan: unfinished                             | History row with steps left.                                                                                                                                                                                      |
| Wrap-up: recap                               | Recap with no question.                                                                                                                                                                                           |
| Wrap-up: question                            | An answered turn's question without buttons, then the latest question with reply buttons.                                                                                                                         |
| Wrap-up: blocked                             | **Needs input** on the row and in the **Needs attention** filter.                                                                                                                                                 |

Read state:

- Audit dependency licences, Fix the flaky retry test, Migrate the config loader
  and Investigate session expiry regression start unread. Use them to check the
  row dot and the **Unread** filter.
- Move the screens to the new layout starts read through the middle, so Chat
  opens at its **New** divider partway down. Scroll up to load earlier pages.
- The other fixtures start read. Read marks reset when the preview reloads.

Changes fixtures in `dev/panel/scenarios/change-fixtures.ts` replay recorded
edits into real temporary Git repositories for file previews and worktree
actions. Worktree actions change these repositories. A Vite restart or a service
source edit rebuilds them. To get fresh state without restarting a shared dev
host, start another with `npx vite --port <port> --strictPort`. `large-files.ts`
supplies the 60-file diff, minified JSON, a large CSV, a log file, long Markdown
with heading links, a single long line and an oversized SVG that displays as
source.

## Measurement and checks in Codex

### Browser measurement

The panel runs in an iframe. Inspect its `contentDocument` when the browser tool
supports DOM inspection.

- If the tool's form input does not change a host select, set `.value` and
  dispatch `change`.
- Use `getBoundingClientRect` for layout and `scrollIntoView` for long feeds.
- Hidden panes throttle frames. To inspect an exact animation state, pause
  `element.getAnimations()` and set `currentTime`.

### Host styles

The dev host sends no style variables by default. Enter JSON in **Host style
variable overrides** to test them. `dev/panel/host/host-styles-light.json` and
`host-styles-dark.json` hold captures from Codex desktop's MCP App context for
reference. The panel drops style keys the installed SDK does not recognize, so
new host keys do not break initialization.

### Checks in Codex

The dev host does not reproduce Codex's iframe sandbox, CSP or placement.
Automated tests and fixture screenshots cannot show message delivery or
placement in Codex. For changes that affect the panel in Codex, build and open
an approved repository in Codex, then check:

| Change            | Check                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Any panel change  | Scope and New task prefills, without submitting. Then reopen an existing task.                                                              |
| Entrypoints       | The sidebar entrypoint and switching between inline and expanded.                                                                           |
| Folder browsing   | On macOS, **Browse** and cancel leaves the selection unchanged. Choosing a valid Git root registers and selects it without starting a task. |
| Scope             | Two chats with different projects stay separate.                                                                                            |
| Composer mentions | Temporarily disabled.                                                                                                                       |
