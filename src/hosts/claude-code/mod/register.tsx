import type { EngineInterface, On } from "claude-code";

import "../../../providers/register.ts";

import { App } from "./app/app.tsx";
import { startedTask } from "./features/previews/history.ts";
import { HistoryCard, TaskPreview } from "./features/previews/task-preview.tsx";
import {
  callPanelTool,
  MCP_SERVER,
  publishPaneVerifier,
  restorePaneKey,
} from "./panel-call.ts";
import { PANE_TITLE, type Host } from "./runtime/host.ts";
import { createPanel, type Panel } from "./runtime/panel.ts";
import { removeStaleRequests } from "./runtime/request-file.ts";
import { bindTimers } from "./runtime/timers.ts";
import { Help } from "./ui/feedback.tsx";
import { drawWith } from "./ui/view.ts";

const PANE_ID = "delegated-work";

/** The engine calls the panel needs, each spelled here as the engine requires. */
function engineHost($: EngineInterface): Host {
  return {
    async appendPrompt(text) {
      const result = await $.prompt.fill({
        mode: "append",
        text: (await $.prompt.read()).text ? "\n\n" + text : text,
      });

      if (!result.isFilled) {
        throw Error(
          result.refusal === "unanswered"
            ? "Check the prompt before trying again. Claude Code didn’t confirm insertion."
            : "Claude Code didn’t accept the text. Copy it instead.",
        );
      }
    },
    sessionId: () => $.session.id(),
    redraw: () => $.ui.invalidate("ui.render"),
    notify: (text) => $.ui.toast(text),
    log: (text) => $.ui.log(text, { to: "debug" }),
    async submit(text) {
      await $.prompt.submit({ text, asUser: true });
    },
    async copy(text, surface) {
      const result = await $.ui.copy({ text, surface });
      if (!result.isCopied) throw new Error(result.reason);
    },
    async scroll(to) {
      await $.ui.scroll({ to, in: PANE_ID });
    },
    async focus(key) {
      await $.ui.focus({ requestId: PANE_ID, key });
    },
    async openPane({ focus = true, expanded = false } = {}) {
      const result = await $.ui.open({
        id: PANE_ID,
        title: PANE_TITLE,
        ...(focus && { focus: true }),
        ...(expanded && { placement: "full" }),
      });

      if (result.isPlaced) return `Opened ${PANE_TITLE}.`;

      // A command can run before the first display connects.
      return result.reason.startsWith("no-surface")
        ? `${PANE_TITLE} opens once the app connects to this session.`
        : result.reason;
    },
    async writeDataFile(name, text) {
      const path = `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA}/${name}`;
      await $.fs.write(path, text);

      return path;
    },
    async listDataFiles(folder) {
      const dir = `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA}/${folder}`;
      const entries = await $.fs.list(dir);

      return entries
        .filter(({ kind }) => kind === "file")
        .map(({ name, mtimeMs }) => ({
          name,
          mtimeMs,
          path: `${dir}/${name}`,
        }));
    },
    removeFile: (path) => $.fs.remove(path),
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

const subxTool = (name: string) =>
  "mcp__plugin_subagent-platform_subx__" + name;

const START_TASK = subxTool("start_task");

/** Adds the Delegated Work pane, with the command and tool that open it. */
export function register(on: On) {
  const desktops = new Set<string>();
  let generation = 0;
  let panel: Panel | undefined;
  let opening: Promise<Panel> | undefined;

  // A session can switch while the pane is closed or the proxy is starting.
  let pendingSession: string | undefined;

  async function sendSessionHint(host: Host, id: string) {
    pendingSession = id;

    try {
      await host.callPanelTool("set_session_hint", { session_id: id });
      if (pendingSession === id) pendingSession = undefined;
    } catch {
      host.log("Session switch pending until subx reconnects.");
    }
  }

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

    // A hot install can skip mcp.connect. Prepare for a subsequent reconnect.
    await Promise.all([
      publishPaneVerifier($),
      removeStaleRequests(engineHost($)),
    ]);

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

  on("session.end", async (_$, event, next) => {
    await panel?.requestFile.clear();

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

      await Promise.all([
        restorePaneKey($),
        sendSessionHint(engineHost($), id),
      ]);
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
        if (pendingSession) {
          await sendSessionHint(engineHost($), pendingSession);
        }

        refreshPreviews();
      }

      return result;
    },
  );

  // The pane's own route to the service, which carries the user's authority.
  on("tool.offer", { tool: subxTool("panel_call") }, () => ({
    isOffered: false,
  }));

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

  async function launch(host: Host) {
    await ensurePanel(host);

    return host.openPane();
  }

  on("session.attach", { surface: "desktop" }, async ($, event, next) => {
    const version = generation;
    desktops.add(event.clientId);
    const result = await next(event);

    void Promise.all([ensurePanel(engineHost($)), $.session.id()])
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
        START_TASK,
        subxTool("send_message"),
        subxTool("remove_queued_message"),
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
        tool !== START_TASK ||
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
      await launch(engineHost($));

      return {};
    },
  );

  on("command.run", { command: "delegated-work" }, async ($) => ({
    text: await launch(engineHost($)),
  }));

  on(
    "tool.call",
    { tool: "mcp__subagent-platform__open_panel" },
    async ($, { task_id }) => {
      const active = await ensurePanel(engineHost($));
      // The user may be typing, so the pane doesn't take the keyboard.
      const opened = active.host.openPane({ focus: false });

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

  on("ui.scroll", { requestId: PANE_ID }, (_$, event, next) => {
    const person = event.origin.kind === "person";
    // Desktop rounds each count to whole rows, which can lose two at the end.
    const end = event.offset + event.bodyRows >= event.contentRows - 2;

    // Desktop can report an upward adjustment that still lands at the end.
    if (person && event.by < 0 && !end) panel?.local.pauseFollowing();
    if (person && event.by > 0 && end) panel?.local.reachedEnd();

    return next(event);
  });

  on("ui.close", async (_$, event, next) => {
    if (event.id === PANE_ID) panel?.setVisible(false);

    return next(event);
  });

  on(
    "ui.render",
    { component: "Pane", requestId: PANE_ID },
    async ($, event) => {
      // Claude Code can defer placement until the terminal widens.
      panel?.setVisible(true);

      return drawWith($.ui.resolve(event), panel, event, () =>
        panel ? <App /> : <Help>Opening…</Help>,
      );
    },
  );
}
