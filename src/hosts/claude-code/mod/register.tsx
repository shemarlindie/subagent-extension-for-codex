import type { EngineInterface, On } from "claude-code";

import "../../../providers/register.ts";

import { App } from "./app/app.tsx";
import { focusMessageAction } from "./features/chat/message-actions.tsx";
import { startedTask } from "./features/previews/history.ts";
import { HistoryCard, TaskPreview } from "./features/previews/task-preview.tsx";
import {
  callPanelTool,
  MCP_SERVER,
  publishPaneVerifier,
  restorePaneKey,
} from "./panel-call.ts";
import type { Host } from "./runtime/host.ts";
import { createPanel, type Panel } from "./runtime/panel.ts";
import { bindTimers } from "./runtime/timers.ts";
import { Help } from "./ui/feedback.tsx";
import { drawWith } from "./ui/view.ts";

const PANE_ID = "delegated-work";
const PANE_TITLE = "Delegated Work";

/** The engine calls the panel needs, each spelled here as the engine requires. */
function engineHost($: EngineInterface, directory: string): Host {
  return {
    directory,
    sessionId: () => $.session.id(),
    redraw: () => $.ui.invalidate("ui.render"),
    log: (text) => $.ui.log(text, { to: "debug" }),
    async submit(text) {
      await $.prompt.submit({ text, asUser: true });
    },
    async copy(text, surface) {
      const result = await $.ui.copy({ text, surface });
      if (!result.isCopied) throw new Error(result.reason);
    },
    async scrollTo(to, block) {
      await $.ui.scroll({ to, in: PANE_ID, block });
    },
    async focus(key) {
      await $.ui.focus({ requestId: PANE_ID, key });
    },
    async setExpanded(expanded) {
      await $.ui.open({
        id: PANE_ID,
        title: PANE_TITLE,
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
    callPanelTool: (name, args) => callPanelTool($, name, args),
  };
}

/** Opens the pane and returns what to tell whoever asked. */
async function openPane($: EngineInterface, options: { focus?: true } = {}) {
  const result = await $.ui.open({
    id: PANE_ID,
    title: PANE_TITLE,
    ...options,
  });

  if (result.isPlaced) return "Opened Delegated Work.";

  // A command that starts a session can run before the app connects its
  // display. The pane stays open and draws once it does.
  return result.reason.startsWith("no-surface")
    ? "Delegated Work opens once the app connects to this session."
    : result.reason;
}

// A session can switch while the pane is closed or the proxy is starting.
let pendingSession: string | undefined;

async function sendSessionHint($: EngineInterface, id: string) {
  pendingSession = id;

  try {
    await callPanelTool($, "set_session_hint", { session_id: id });
    if (pendingSession === id) pendingSession = undefined;
  } catch {
    $.ui.log("Session switch pending until subx reconnects.", {
      to: "debug",
    });
  }
}

/** Adds the Delegated Work pane, with the command and tool that open it. */
export function register(on: On) {
  const desktops = new Set<string>();
  let generation = 0;
  let directory = "";
  let panel: Panel | undefined;
  let opening: Promise<Panel> | undefined;

  function refreshPreviews() {
    if (panel?.previews) panel.controller.followPreviews(panel.previews);
  }

  // The engine can start the server before session.start finishes.
  on("mcp.connect", async ($, event, next) => {
    if (event.server === MCP_SERVER) await publishPaneVerifier($);

    return next(event);
  });

  on("session.start", async ($, event, next) => {
    bindTimers($);
    directory = event.cwd;
    // A hot install can skip mcp.connect. Prepare for a subsequent reconnect.
    await publishPaneVerifier($);

    await $.command.register({
      name: "delegated-work",
      description: "Open the Delegated Work panel",
      immediate: true,
    });

    await $.tool.register({
      name: "open_panel",
      title: PANE_TITLE,
      description:
        "Open the Delegated Work panel beside this chat. Pass task_id to show an existing task. Task tools work without the panel.",
      inputSchema: {
        type: "object",
        properties: { task_id: { type: "string" } },
      },
    });

    return next(event);
  });

  on("session.load", async ($, event, next) => {
    const result = await next(event);

    if (result.id) {
      const id = result.id;
      generation++;

      // Queue switches behind any request already waiting for pane creation.
      void opening?.then(
        (active) => {
          if (desktops.size) active.previewSession(id);
          active.showSession(id);
        },
        () => {},
      );

      await Promise.all([restorePaneKey($), sendSessionHint($, id)]);
    }

    return result;
  });

  on(
    "state.set",
    { plugin: "engine", key: "servers" },
    async ($, event, next) => {
      const result = await next(event);

      if (
        event.value?.some(
          (server) =>
            server.name === MCP_SERVER && server.state === "connected",
        )
      ) {
        if (pendingSession) await sendSessionHint($, pendingSession);
        refreshPreviews();
      }

      return result;
    },
  );

  // The pane's own route to the service, which carries the user's authority.
  on(
    "tool.offer",
    { tool: "mcp__plugin_subagent-platform_subx__panel_call" },
    () => ({ isOffered: false }),
  );

  /** Shares one panel across openings and retries a failed initialization. */
  function ensurePanel(host: Host) {
    opening ??= createPanel(host).then(
      (created) => (panel = created),
      (error: unknown) => {
        opening = undefined;
        throw error;
      },
    );

    return opening;
  }

  on("session.attach", { surface: "desktop" }, async ($, event, next) => {
    const version = generation;
    desktops.add(event.clientId);
    const result = await next(event);

    void Promise.all([ensurePanel(engineHost($, directory)), $.session.id()])
      .then(([active, id]) => {
        if (desktops.has(event.clientId) && version === generation) {
          active.previewSession(id);
        }
      })
      .catch(() => $.ui.log("Could not open task previews.", { to: "debug" }));

    return result;
  });

  on("session.detach", { surface: "desktop" }, async ($, event, next) => {
    desktops.delete(event.clientId);

    if (!desktops.size) {
      panel?.previewSession();

      const surfaces = await $.session.surfaces();

      if (
        !desktops.size &&
        surfaces.every((surface) => surface === "desktop")
      ) {
        panel?.setVisible(false);
      }
    }

    return next(event);
  });

  on(
    "tool.call",
    {
      tool: [
        "mcp__plugin_subagent-platform_subx__start_task",
        "mcp__plugin_subagent-platform_subx__send_message",
        "mcp__plugin_subagent-platform_subx__remove_queued_message",
      ],
    },
    async (_$, event, next) => {
      const result = await next(event);

      if (!result.deny && !result.isError) refreshPreviews();

      return result;
    },
  );

  on(
    "ui.render",
    { component: "ToolUse", surface: "desktop" },
    async ($, event, next) => {
      const native = await next(event);
      const previews = panel?.previews;
      const { tool, isRunning, isInterrupted, isErrored, output } = event.props;

      if (
        tool !== "mcp__plugin_subagent-platform_subx__start_task" ||
        isRunning ||
        isInterrupted ||
        isErrored ||
        !previews
      ) {
        return native;
      }

      const id = startedTask(output, previews.session);
      const task = id && previews.task(id);
      if (!task) return native;
      const table = $.ui.resolve(event);

      return drawWith(table, panel, event, () =>
        table.Box({
          flexDirection: "column",
          children: [native, <HistoryCard task={task} previews={previews} />],
        }),
      );
    },
  );

  on(
    "ui.render",
    { component: "AbovePrompt", surface: "desktop" },
    ($, event, next) => {
      const previews = panel?.previews;
      if (!previews?.summary) return next(event);
      const task = previews.summary;

      return drawWith($.ui.resolve(event), panel, event, () => (
        <TaskPreview task={task} previews={previews} />
      ));
    },
  );

  on(
    "ui.render",
    { component: "BesidePrompt", surface: "desktop" },
    ($, event, next) => {
      if (event.props.view.isScrolledBack || panel?.previews?.summary) {
        return next(event);
      }

      const { Box, Client } = $.ui.resolve(event);

      // A zero-width cell floats above the right edge even without a gutter.
      return (
        <Box width={0} height={0}>
          <Box
            position="absolute"
            anchor="above"
            bottom={0.5}
            right={1.25}
            width={19}
            height={2}
          >
            <Client
              key="launcher"
              module="../hooks/launcher.ts"
              width="100%"
              height="100%"
              props={{ title: PANE_TITLE }}
            />
          </Box>
        </Box>
      );
    },
  );

  on(
    "ui.message",
    { component: "BesidePrompt", element: "launcher" },
    async ($, event, next) => {
      if (event.data !== "open") return next(event);
      await ensurePanel(engineHost($, directory));
      await openPane($, { focus: true });

      return {};
    },
  );

  on("command.run", { command: "delegated-work" }, async ($) => {
    await ensurePanel(engineHost($, directory));

    return { text: await openPane($, { focus: true }) };
  });

  on(
    "tool.call",
    { tool: "mcp__subagent-platform__open_panel" },
    async ($, { task_id }) => {
      const active = await ensurePanel(engineHost($, directory));
      // The user may be typing, so the pane doesn't take the keyboard.
      const opened = openPane($);

      // Claude Code doesn't check a plugin tool's input, so reveal a misnamed field.
      if (typeof task_id !== "string") {
        return { result: `${await opened} No task_id was given.` };
      }

      try {
        const [text, selected] = await Promise.all([
          opened,
          active.showTask(task_id),
        ]);

        return {
          result: selected
            ? `${text} Selected task ${task_id}.`
            : `${text} Task ${task_id} was not selected.`,
        };
      } catch (error) {
        return {
          deny: `${await opened} Could not show the task. ${String(error)}`,
        };
      }
    },
  );

  on("ui.close", async (_$, event, next) => {
    if (event.id === PANE_ID) panel?.setVisible(false);

    return next(event);
  });

  on(
    "ui.focus",
    { component: "Pane", requestId: PANE_ID },
    async (_$, event, next) => {
      const result = await next(event);
      if (panel && !result.deny) focusMessageAction(panel.local, event.element);

      return result;
    },
  );

  on(
    "ui.scroll",
    { component: "Pane", requestId: PANE_ID },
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

  on(
    "ui.render",
    { component: "Pane", requestId: PANE_ID },
    async ($, event) => {
      // Claude Code can defer placement until the terminal widens.
      panel?.setVisible(true);
      panel?.reader.drawn(event.props.scroll.offset);

      return drawWith($.ui.resolve(event), panel, event, () =>
        panel ? <App /> : <Help>Opening…</Help>,
      );
    },
  );
}
