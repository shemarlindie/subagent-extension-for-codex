import { Controller } from "../../../../panel/app/state/controller.ts";
import { hostUiState } from "../../../../panel/app/view-state.ts";
import { readingPage } from "../features/inspector/navigation.ts";
import { refreshOnReset } from "../features/providers/plan-resets.ts";
import { ChatReader } from "./chat-reader.ts";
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
  reader: ChatReader;
  previews?: Previews;
  /** Follows the attached Desktop session. Omit the ID on last detach. */
  previewSession: (id?: string) => void;
  /** Follows the session that `/clear` or `/resume` puts under the panel. */
  showSession: (id?: string) => void;
  /** Returns false if another scope replaced the requested task. */
  showTask: (id: string) => Promise<boolean>;
  /** Schedule the next time-dependent redraw, if any. */
  setClock: (at?: number) => void;
  /** Follows the full view only while the pane is open. */
  setVisible: (visible: boolean) => void;
};

/** Starts the panel's controller over the plugin's MCP server. */
export async function createPanel(host: Host): Promise<Panel> {
  const storage = await localStorageOver(host);
  const transport = new ModTransport(host);
  const visibility = new Set<() => void>();

  const controller = new Controller(
    transport,
    {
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

  const reader = new ChatReader(
    controller,
    host,
    () => transport.visible,
    () => readingPage(controller.getSnapshot(), local),
  );

  const local: LocalState = new LocalState(host.redraw, () => {
    reader.update();

    if (readingPage(controller.getSnapshot(), local) !== "conversation") {
      reader.startPage();
    }
  });

  let previous = controller.getSnapshot();

  controller.subscribe(() => {
    const state = controller.getSnapshot();

    // A closed dialog forgets its choices, so it reopens as new.
    if (previous.dialog && previous.dialog.kind !== state.dialog?.kind) {
      local.forget("dialog:");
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
      previous.dialog?.kind !== state.dialog?.kind ||
      previous.page !== state.page ||
      previous.newTask?.request !== state.newTask?.request ||
      previous.browsing !== state.browsing
    ) {
      local.forget("preview:draft");
    }

    if (previous.scopeVersion !== state.scopeVersion) {
      local.forget("page:quick-start:");
    }

    previous = state;
    reader.update();
    host.redraw();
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
    reader,
    showSession: (id) =>
      controller.run(() =>
        transport.showContext(id ? { conversation_id: id } : undefined),
      ),
    async showTask(id) {
      const applied = await transport.showContext({ task_id: id });
      if (!applied || controller.getSnapshot().selected !== id) return false;
      controller.backToTasks();

      return true;
    },
    setClock,
    setVisible(next) {
      if (transport.visible === next) return;
      transport.setVisible(next);

      if (!next) setClock();

      visibility.forEach((listener) => listener());
      reader.update();
    },
  };

  void controller.start();

  return panel;
}
