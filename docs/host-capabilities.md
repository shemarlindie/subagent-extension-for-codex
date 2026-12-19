# Host capabilities

Use this guide to integrate a host or check which host capabilities have been
verified. Host support can differ from the behavior this repository implements.
External references document the cited source or specification. They do not
establish compatibility with every desktop release.

- [Architecture](architecture.md) covers system responsibilities.
- [Panel guide](panel-guide.md) covers panel behavior.
- [MCP reference](mcp-reference.md) covers tool behavior and authority.

## Panel surfaces

The Codex panel advertises `inline` and `fullscreen` display modes and prefers
`inline`. Display modes are hints, and the host owns placement.

| Entrypoint                          | Opens                                     |
| ----------------------------------- | ----------------------------------------- |
| `open_subagent_platform`            | The thread panel                          |
| `app_open_subagent_platform_global` | The global panel. App-only.               |
| `start_task`                        | The thread panel with the new task's Chat |

### Sidebar icon

The global entrypoint supplies theme-specific assets for the **Delegated Work**
sidebar icon:

- Light theme: [`brand-glyph-black.svg`](../assets/brand/brand-glyph-black.svg).
- Dark theme: [`brand-glyph-white.svg`](../assets/brand/brand-glyph-white.svg).

Use pure black (`#000000`) and pure white (`#ffffff`) because Codex dims the
sidebar icon. To change the icon, update the assets, rebuild, restart the
service and reload the MCP connection.

## Panel network access

Codex desktop's fixed sandbox CSP blocks direct connections from the embedded
panel to the loopback service. The panel sends all reads and writes through the
authenticated MCP Apps bridge and needs no browser bearer token. The panel
pauses [long polling](architecture.md#context-and-result-delivery) when the host
marks the document as hidden.

Host support for long-lived MCP calls needs separate verification. See the
[MCP reference](mcp-reference.md#app-and-user-authority) for the wait contract
and [Transport](panel-guide.md#transport) for refresh behavior.

## Panel messages to the parent chat

The panel sends nothing to the chat on its own. In a thread panel, **Ask Codex**
and **Send to Codex** in
[Pending worker updates](panel-guide.md#pending-worker-updates) use the portable
`App.sendMessage` call. Codex sends the text at once, or queues it behind an
active turn. Global panels send nothing to the chat.

### Observed and unverified behavior

- Observed: during an active parent turn, Codex accepts the message into its
  queue. After the turn ends, the first queued message arrives as an MCP App
  message and starts the next parent turn. The API has no steer option.
- Untested: delivery to an already idle thread.
- A queued result does not show that Codex received the message or began a new
  turn.

## File downloads

Settings **Export file** and visual and image downloads use the portable
`App.downloadFile` call when the host advertises `downloadFile`. The host
decides where the file goes and whether to prompt. Without the capability,
settings exports go to the home folder, as
[Copy settings between computers](configuration.md#copy-settings-between-computers)
describes, and other downloads show that the host can't save files.

Observed in the Codex desktop app 26.1117: Codex advertises `downloadFile`, asks
the user to confirm each download in its own dialog and saves to `~/Downloads`.
A cancelled dialog returns an error, which the panel can't tell apart from a
refusal.

## Opening files

When the host advertises `capabilities.experimental["openai/files"]`, the panel
opens files in the host's viewer through `openai/files/open`:

- attachment chips open their stored file
- worker file links in Chat and Activity open the task workspace file
- Codex file citations open their cited path, wherever it is
- the Changes preview's **Open** action opens the changed file
- an image visual's **Open** action opens its published file

Other hosts use the panel's preview for attachments, show file links as text and
leave out **Open**.

Verified in the Codex desktop app 26.1120 with PDFs, images and text. There the
thread panel gets `openai/files`, but the **Delegated Work** sidebar panel
doesn't.

## Project context and registration

Portable MCP Apps host context has presentation fields but no standard
repository identity. See the
[host-context reference](https://apps.extensions.modelcontextprotocol.io/api/interfaces/types.McpUiHostContext.html).
Extra host properties, model-supplied directories and conversation IDs never
grant access, except the Claude Code session project.

### Codex directory hint

The Codex [host adapter](architecture.md#host-adapters) advertises
`capabilities.experimental["codex/sandbox-state-meta"]` and reads `sandboxCwd`
as the directory hint. The service treats it as a local `file:` URI and resolves
its canonical Git root. Without one, it uses the nearest registered folder, then
the directory itself. It checks the result against approved projects. An
unsupported, malformed, unavailable or unapproved hint falls back to explicit
project selection or same-chat task history. The adapter reads directory context
only and inherits no host permission profile.

The adapter follows public Codex source at
[`c5d242fa`](https://github.com/openai/codex/commit/c5d242fa7907bff1b7a7e26e95febc548c0a6963)
and the reviewed `rust-v0.160.0` release:

- [MCP tool metadata](https://github.com/openai/codex/blob/c5d242fa7907bff1b7a7e26e95febc548c0a6963/codex-rs/core/src/mcp_tool_call.rs)
  supplies optional `threadId` and `sessionId`.
- [MCP client capability detection](https://github.com/openai/codex/blob/c5d242fa7907bff1b7a7e26e95febc548c0a6963/codex-rs/codex-mcp/src/rmcp_client.rs)
  opts into sandbox metadata through `experimental`.
- [Sandbox serialization](https://github.com/openai/codex/blob/c5d242fa7907bff1b7a7e26e95febc548c0a6963/codex-rs/codex-mcp/src/runtime.rs)
  and
  [PathUri](https://github.com/openai/codex/blob/c5d242fa7907bff1b7a7e26e95febc548c0a6963/codex-rs/utils/path-uri/src/lib.rs)
  define the camelCase cwd field and file-URI form.

Public CLI and core source does not prove that a particular closed-source
desktop installation delivers this metadata.

### Context precedence

- The conversation comes from an explicit argument, then the optional
  [`openai/session`](https://developers.openai.com/plugins/reference), then the
  Codex `threadId`. The service never substitutes `sessionId` for `threadId`.
- An explicitly selected owned task supplies its own scope. Conflicting
  repository, revision or conversation arguments cause an error.
- `conversation_id: null` bypasses host correlation and means all chats.
- Global launches ignore chat and directory context. Same-chat history can
  supply defaults, and unrelated global history cannot.

### Folder picker

The macOS folder picker runs on the service machine. On other platforms, enter
the path.

## Composer mentions

Composer mentions are temporarily disabled. The flow in Codex is unverified. To
test, set `composerMentionsEnabled` to `true` in
`src/hosts/codex/service/mentions.ts`.

## Plugin startup and hooks

`mcp.json` launches the packaged stdio proxy described in
[Runtime boundaries](architecture.md#runtime-boundaries). The launcher's working
directory belongs to the installed package, so it cannot identify the chat
project. See [Build](development.md#build) for package contents.

The package has no lifecycle hooks or native settings entrypoint. Edit settings
in the panel. See
[plugin packaging](https://developers.openai.com/plugins/build/plugins).

## Claude Code

Claude Code 2.1.341 or later can delegate through the plugin's `subx` MCP
server. Enter `/delegated-work` to open the pane, or ask Claude to open a
specific task with `open_panel`.

On Desktop, a preview above the composer shows one task from the conversation:
the one you pinned there, or else one that needs attention, an unread result or
active work. Without one, a **Delegated Work** button opens the pane. A
successful `start_task` result in the transcript shows a preview of its own
task. **Open in sidebar** opens the previewed task in the pane.

- Ask Claude Code to delegate. Tasks start from chat with `start_task`, and
  Claude Code steers the worker with `send_message`. The pane has no composer.
- A task shows the current step and the latest update, then **Needs you** with
  what only you can do: permission requests, questions, budget limits and folder
  trust. Claude Code can also answer questions with `submit_input`.
- **Worker** shows the model, reasoning, permissions, prompt cache and context
  use. **Compact** sends `/compact`, which runs at the end of a running turn.
- The footer shows Codex plan usage on the task list and on Codex tasks. Claude
  Code shows the Claude plan itself.
- **Conversation** is the task's timeline, with both agents' messages, child
  agents, attachments and visuals. Opening it at the newest message or scrolling
  there marks it read. Replies that arrive while it's open stay unread until you
  scroll to them or choose **Mark read through here**.
- **Changes** summarizes recorded edits for the task or its latest turn. **Ask
  Claude Code** drafts a review request. **Insert** adds it to your prompt and
  **Send** submits it.
- When a permission request is too large to display, use **Copy path** to open
  the full request in an editor before you allow or deny it. The pane removes
  its copy when the request clears, you switch tasks or you close the pane or
  session. On startup, it removes request files older than a day. Review
  oversized questions in the standalone console.
- The terminal keeps local **Open** links. Opening them depends on the terminal.
  Desktop, VS Code and mobile receive plain text for `file:` links.
- Desktop and supported terminals can display PNGs. VS Code and mobile show the
  image description. The pane can display SVGs outside the terminal. HTML
  visuals and other image types have no inline preview. Images the worker viewed
  appear as file links. If an image exceeds the drawing limit, the pane shows a
  message in its place.
- To restore an archived task, open **Manage**, then **Archived tasks**, and
  choose **Unarchive**.

In narrow terminals, Claude Code may delay opening the pane. Enter
`/delegated-work` to open it yourself. If the pane can't connect after a
mid-session install, reconnect `subx` in `/mcp` or restart Claude Code.

The proxy starts with `CLAUDE_PROJECT_DIR` and `CLAUDE_CODE_SESSION_ID`. The mod
sends the new session ID after `/clear` or `/resume`, even when the pane is
closed. When the pane is closed and no tasks are running, work started elsewhere
appears on the next refresh, such as when you reopen the pane. Claude workers
disable the plugin to prevent recursive delegation.

### Claude Code session project

The proxy sends `CLAUDE_PROJECT_DIR`, which Claude Code sets to the folder the
session runs in, as the directory hint. `start_task` resolves it to its Git
root, or the folder itself without Git, approves it if needed and uses it when
`repository` is omitted. An approved parent never replaces a plain session
folder. A subfolder selects its checkout or the closest approved plain project
within the session folder. Linked worktrees of the project are also valid
targets. To use a nested repository, open a session there. For repositories
inside the session folder, you can also grant approval in the standalone
console. The pane has no project management. If the session folder is
unavailable, task starts fail even when another project is approved.

## Verification boundary

| Evidence                | Establishes                                                   |
| ----------------------- | ------------------------------------------------------------- |
| Transport/context tests | Precedence, scope isolation, validation and protocol behavior |
| Browser fixtures        | Rendering without paid workers                                |
| Observation in Codex    | Sidebar startup                                               |

None of these proves host placement, folder selection, mention selection and
handoff, or background message delivery.
[UI verification](ui-verification.md#measurement-and-checks-in-codex) lists the
checks to run in Codex, and
[What reloads when](development.md#what-reloads-when) covers applying changes.
