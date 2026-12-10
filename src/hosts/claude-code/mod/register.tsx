import type { Engine, On } from "claude-code";

import "../../../providers/register.ts";

import { App } from "./app/app.tsx";
import type { Host } from "./runtime/host.ts";
import { openPanel, type Panel } from "./runtime/panel.ts";
import { Help } from "./ui/feedback.tsx";
import { drawWith } from "./ui/view.ts";

const PANE = "delegated-work";
const TITLE = "Delegated Work";

/** The plugin's MCP tools that take the current conversation. */
const CONVERSATION_TOOLS =
  /^mcp__plugin_subagent-platform_subx__(start_task|list_tasks|get_panel_context)$/;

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
    async scrollTo(to) {
      await $.ui.scroll({ to, in: PANE });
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

/** Adds the Delegated Work pane and the command that opens it. */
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

    return next(event);
  });

  // `/clear` and `/resume` put another session under the same panel.
  on("session.load", async (_$, event, next) => {
    const result = await next(event);
    panel?.rescope();

    return result;
  });

  on("command.run", { command: "delegated-work" }, async ($) => {
    opening ??= openPanel(engineHost($, directory));
    panel = await opening;
    panel.setShown(true);

    const { isPlaced, reason } = await $.ui.open({
      id: PANE,
      title: TITLE,
      focus: true,
    });

    if (isPlaced) return { text: "Opened Delegated Work." };

    return {
      // A command that starts a session can run before the app connects its
      // display. The pane stays open and draws once it does.
      text: reason?.startsWith("no-surface")
        ? "Delegated Work opens once the app connects to this session."
        : (reason ?? "This surface can't show the panel."),
    };
  });

  // The MCP server keeps the session it started with after `/clear` or
  // `/resume`. Adding the current one lets the pane list what Claude starts. A
  // task has its own conversation, and null means all of them.
  on("tool.call", { tool: CONVERSATION_TOOLS }, async ($, event, next) =>
    event.conversation_id === undefined && event.task_id === undefined
      ? next({ ...event, conversation_id: await $.session.id() })
      : next(event),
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
      const { offset, bodyRows, contentRows } = event;

      if (!result.deny) {
        panel?.reader.scrolled(offset + bodyRows >= contentRows);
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
