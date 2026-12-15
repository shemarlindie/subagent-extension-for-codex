import {
  CONNECTION,
  connectionTrouble,
} from "../../../../panel/app/state/connection.ts";
import { Controller } from "../../../../panel/app/state/controller.ts";
import { selectedTask } from "../../../../panel/app/state/selectors.ts";
import type { Snapshot } from "../../../../panel/app/state/types.ts";
import { hostUiState } from "../../../../panel/app/view-state.ts";
import { canOpenTask, taskPage } from "../features/inspector/navigation.ts";
import { refreshOnReset } from "../features/providers/plan-resets.ts";
import { editingList } from "../features/tasks/list-view.ts";
import type { Host } from "./host.ts";
import { LocalState } from "./local-state.ts";
import { localStorageOver } from "./local-storage.ts";
import { Previews } from "./previews.ts";
import { ModTransport } from "./transport.ts";

/** One session's panel: the shared controller with this mod's view state. */
export type Panel = {
  host: Host;
  controller: Controller;
  local: LocalState;
  storage: Storage;
  canBrowseFiles: boolean;

  previews?: Previews;
  /** Follows the attached Desktop session. Omit the ID on last detach. */
  previewSession: (id?: string) => void;
  /** Follows the session that `/clear` or `/resume` puts under the panel. */
  showSession: (id?: string) => void;
  /** Returns false if another scope replaced the requested task. */
  showTask: (id: string, confirmed?: boolean) => Promise<boolean>;
  /** Schedule the next time-dependent redraw, if any. */
  setClock: (at?: number) => void;
  /** Follows the full view only while the pane is open. */
  setVisible: (visible: boolean) => void;
};

/** Desktop replaces inputs on redraw. Ignore only data outside the open form. */
function backgroundUpdate(
  before: Snapshot,
  state: Snapshot,
  local: LocalState,
) {
  const form = local.get<string>("field:form");
  if (!form || local.get("incoming")) return false;

  if (form === "request" && selectedTask(state) !== selectedTask(before)) {
    return false;
  }

  const keys = Object.keys(state) as (keyof Snapshot)[];

  return keys.every(
    (key) =>
      key === "tasks" || key === "planUsage" || state[key] === before[key],
  );
}

/** Starts the panel's controller over the plugin's MCP server. */
export async function createPanel(host: Host): Promise<Panel> {
  const [storage, canBrowseFiles] = await Promise.all([
    localStorageOver(host),
    host.canBrowseFiles().catch(() => false),
  ]);

  const transport = new ModTransport(host);
  const visibility = new Set<() => void>();

  const controller = new Controller(
    transport,
    {
      undo: false,
      hidden: () => !transport.visible,
      // The pane shows the task list or a task, never both.
      wide: () => false,
      onVisibilityChange(listener) {
        visibility.add(listener);

        return () => visibility.delete(listener);
      },
    },
    hostUiState({ localStorage: storage, sessionStorage: storage }),
  );

  const local = new LocalState(host.redraw, () =>
    controller.run(() => host.scrollToStart()),
  );

  let previous = controller.getSnapshot();
  let warned = false;

  const notify = (state: typeof previous) => {
    const offline = connectionTrouble(state.connection);

    if (!warned && offline && previous.connection === CONNECTION.connected) {
      host.notify("Delegated Work disconnected");
      warned = true;
    }

    if (warned && state.connection === CONNECTION.connected) {
      host.notify("Delegated Work reconnected");
      warned = false;
    }

    if (
      state.tasks === previous.tasks ||
      state.scopeVersion !== previous.scopeVersion ||
      !previous.tasks.length
    ) {
      return;
    }

    const known = new Map(
      previous.tasks.map((t) => [t.id, t.pending_input?.id]),
    );

    const request = state.tasks.find(
      (t) =>
        t.pending_input &&
        known.has(t.id) &&
        known.get(t.id) !== t.pending_input.id,
    );

    if (!request) return;
    host.notify("A task needs your input");

    if (request.id !== state.selected && !local.get("incoming")) {
      local.hold("incoming", request.id);
    }
  };

  function clearPages(state: typeof previous) {
    // A closed dialog forgets its choices, so it reopens as new.
    const dialogChanged = previous.dialog?.kind !== state.dialog?.kind;
    if (dialogChanged) local.forget("dialog:");

    if (
      previous.projects !== state.projects ||
      previous.workers !== state.workers
    ) {
      local.forget("workers:");
    }

    if (previous.newTask && !state.newTask) local.forget("new-task:");
    if (previous.page !== state.page) local.forget("page:");

    if (
      previous.selected !== state.selected ||
      previous.scopeVersion !== state.scopeVersion
    ) {
      local.forget("preview:");
      local.forget("new-task:feedback");
    }

    if (
      dialogChanged ||
      previous.page !== state.page ||
      previous.newTask?.request !== state.newTask?.request ||
      previous.browsing !== state.browsing
    ) {
      local.forget("preview:draft");
    }

    if (previous.scopeVersion !== state.scopeVersion) {
      local.forget("incoming");
      local.forget("list-selection");
    }

    if (state.selected === local.get("incoming")) local.forget("incoming");
  }

  controller.subscribe(() => {
    const before = previous;
    const state = controller.getSnapshot();
    clearPages(state);
    if (transport.visible) notify(state);
    transport.offline = connectionTrouble(state.connection);
    previous = state;

    if (state.filter === null) {
      controller.setFilter("all");

      return;
    }

    if (transport.visible && !backgroundUpdate(before, state, local)) {
      host.redraw();
    }
  });

  let clock: ReturnType<typeof setTimeout> | undefined;
  let deadline: number | undefined;

  function setClock(at?: number) {
    if (at === deadline) return;
    clearTimeout(clock);
    deadline = at;
    if (at === undefined) return;

    // A sign-in can last longer than the maximum timer delay.
    clock = setTimeout(
      () => {
        deadline = undefined;
        host.redraw();
      },
      Math.min(Math.max(0, at - Date.now()), 2_147_483_647),
    );
  }

  refreshOnReset(controller);

  const panel: Panel = {
    previewSession(id) {
      if (panel.previews?.session !== id) {
        panel.previews = id ? new Previews(id, host.redraw) : undefined;
        host.redraw();
      }

      controller.followPreviews(panel.previews);
    },
    host,
    controller,
    local,
    storage,
    canBrowseFiles,

    showSession: (id) =>
      controller.run(() =>
        transport.showContext(id ? { conversation_id: id } : undefined),
      ),
    async showTask(id, confirmed) {
      const before = controller.getSnapshot();

      const page = taskPage(before, local);

      const ready = () => {
        const now = controller.getSnapshot();

        return (
          now.scopeVersion === before.scopeVersion &&
          now.selected === before.selected &&
          canOpenTask(now, local) &&
          page === taskPage(now, local) &&
          (confirmed ||
            ((!now.selected || now.browsing) &&
              !editingList(local) &&
              !now.search))
        );
      };

      if (
        id === before.selected &&
        !before.browsing &&
        !before.dialog &&
        !before.newTask &&
        before.page === "tasks"
      ) {
        return true;
      }

      const applied =
        ready() && (await transport.showContext({ task_id: id }, ready));

      const now = controller.getSnapshot();

      if (!applied || now.selected !== id) {
        if (before.scopeVersion === now.scopeVersion) local.set("incoming", id);

        return false;
      }

      return true;
    },
    setClock,
    setVisible(next) {
      if (transport.visible === next) return;
      transport.setVisible(next);

      if (!next) {
        setClock();
        // Reopened inputs need the current draft, not the previous mount's initial text.
        local.forget("field:");
      }

      visibility.forEach((listener) => listener());
    },
  };

  void controller.start();

  return panel;
}
