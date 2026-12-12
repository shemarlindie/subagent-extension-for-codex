import type { Engine, On } from "claude-code";

import "../../../providers/register.ts";

import { App } from "./app/app.tsx";
import type { Host } from "./runtime/host.ts";
import { openPanel, type Panel } from "./runtime/panel.ts";
import { Help } from "./ui/feedback.tsx";
import { drawWith } from "./ui/view.ts";

const PANE = "delegated-work";
const TITLE = "Delegated Work";

/** The plugin's MCP server, as Claude Code lists it. */
const SERVER = "plugin:subagent-platform:subx";

/** The engine calls the panel needs, each spelled here as the engine requires. */
function engineHost($: Engine, directory: string): Host {
  return {
    directory,
    sessionId: () => $.session.id(),
    redraw: () => $.ui.invalidate("ui.render"),
    toast: (text) => $.ui.toast(text),
    log: (text) => $.ui.log(text, { to: "debug" }),
    async submit(text) {
      await $.prompt.submit({ text, asUser: true });
    },
    async copy(text, surface) {
      const { isCopied, reason } = await $.ui.copy({ text, surface });
      if (!isCopied) throw new Error(reason ?? "Could not copy the text.");
    },
    async scrollTo(to, block) {
      await $.ui.scroll({ to, in: PANE, block });
    },
    async focus(key) {
      await $.ui.focus({ requestId: PANE, key });
    },
    async setExpanded(expanded) {
      await $.ui.open({
        id: PANE,
        title: TITLE,
        focus: true,
        ...(expanded ? { placement: "full" } : {}),
      });
    },
    async readFile(path) {
      return (await $.fs.read(path, { as: "bytes" })).base64;
    },
    storedKeys: () => $.store.keys(),
    load: (key) => $.store.get(key),
    async save(key, value) {
      await $.store.set(key, value);
    },
    async forget(key) {
      await $.store.delete(key);
    },
    async startBridge() {
      const { token } = await $.process
        .open({ argv: ["node", `${$.plugin.root}/dist/mod-bridge.js`] })
        .catch((error: unknown) => {
          throw new Error(
            `Could not start the panel's connection. ${String(error)}`,
          );
        });

      return {
        send: (text) => $.process.send({ token, text }),
        read: () => $.process.read({ token }),
        close: () => $.process.close({ token }),
      };
    },
  };
}

/** Opens the pane and returns what to tell whoever asked. */
async function openPane($: Engine, options: { focus?: true } = {}) {
  const { isPlaced, reason } = await $.ui.open({
    id: PANE,
    title: TITLE,
    ...options,
  });

  if (isPlaced) return "Opened Delegated Work.";

  // A command that starts a session can run before the app connects its
  // display. The pane stays open and draws once it does.
  return reason?.startsWith("no-surface")
    ? "Delegated Work opens once the app connects to this session."
    : (reason ?? "This surface can't show the panel.");
}

/** Adds the Delegated Work pane, with the command and tool that open it. */
export function register(on: On) {
  let directory = "";
  let panel: Panel | undefined;
  let opening: Promise<Panel> | undefined;

  on("session.start", async ($, event, next) => {
    directory = event.cwd;

    await $.command.register({
      name: "delegated-work",
      description: "Open the Delegated Work panel",
      immediate: true,
    });

    await $.tool.register({
      name: "open_panel",
      title: TITLE,
      description:
        "Open the Delegated Work panel beside this chat. Pass task_id to show an existing task. Task tools work without the panel.",
      inputSchema: {
        type: "object",
        properties: { task_id: { type: "string" } },
      },
    });

    return next(event);
  });

  // `/clear` and `/resume` put another session under the same panel and MCP
  // server. Both follow it, so the panel lists what Claude starts.
  on("session.load", async ($, event, next) => {
    const result = await next(event);

    if (result.id) {
      panel?.rescope();

      await $.mcp
        .call(SERVER, "follow_session", { session_id: result.id })
        .catch((error: unknown) =>
          $.ui.log(`Session switch not sent: ${String(error)}`, {
            to: "debug",
          }),
        );
    }

    return result;
  });

  on(
    "tool.offer",
    { tool: "mcp__plugin_subagent-platform_subx__follow_session" },
    () => ({ isOffered: false }),
  );

  /** Starts the panel on its first opening and resumes its reads after. */
  async function showPanel(host: Host) {
    opening ??= openPanel(host);
    panel = await opening;
    panel.setShown(true);

    return panel;
  }

  on("command.run", { command: "delegated-work" }, async ($) => {
    await showPanel(engineHost($, directory));

    return { text: await openPane($, { focus: true }) };
  });

  on(
    "tool.call",
    { tool: "mcp__subagent-platform__open_panel" },
    async ($, { task_id }) => {
      const shown = await showPanel(engineHost($, directory));
      // The user may be typing, so the pane doesn't take the keyboard.
      const text = await openPane($);

      // Claude Code doesn't check a plugin tool's input, so the reply has to
      // reveal a misnamed field.
      if (typeof task_id !== "string") {
        return { result: `${text} No task_id was given.` };
      }

      try {
        await shown.showTask(task_id);
      } catch (error) {
        return { deny: `${text} Could not show the task. ${String(error)}` };
      }

      return { result: `${text} Selected task ${task_id}.` };
    },
  );

  on("ui.close", async (_$, event, next) => {
    if (event.id === PANE) panel?.setShown(false);

    return next(event);
  });

  on(
    "ui.scroll",
    { component: "Pane", requestId: PANE },
    async (_$, event, next) => {
      const result = await next(event);
      const { by, offset, bodyRows, contentRows } = event;

      if (!result.deny) {
        panel?.reader.scrolled({
          by,
          below: contentRows - bodyRows - offset,
        });
      }

      return result;
    },
  );

  on("ui.render", { component: "Pane", requestId: PANE }, async ($, event) => {
    panel?.reader.drawn(event.props.scroll.offset);

    return drawWith($.ui.resolve(event), panel, event, () =>
      panel ? <App /> : <Help>Opening…</Help>,
    );
  });
}
