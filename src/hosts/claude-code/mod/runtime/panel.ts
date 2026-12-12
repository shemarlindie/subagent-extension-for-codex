import { Controller } from "../../../../panel/app/state/controller.ts";
import { hostUiState } from "../../../../panel/app/view-state.ts";
import { runtimeLive } from "../../../../panel/features/tasks/list/duration.ts";
import { refreshOnReset } from "../features/providers/plan-resets.ts";
import { ChatReader } from "./chat-reader.ts";
import type { Host } from "./host.ts";
import { LocalState } from "./local-state.ts";
import { localStorageOver } from "./local-storage.ts";
import { ModTransport } from "./transport.ts";

/** One session's panel: the shared controller with this mod's view state. */
export type Panel = {
  host: Host;
  controller: Controller;
  local: LocalState;
  storage: Storage;
  reader: ChatReader;
  /** Follows the session that `/clear` or `/resume` puts under the panel. */
  showSession: (id?: string) => void;
  /** Returns false if another scope replaced the requested task. */
  showTask: (id: string) => Promise<boolean>;
  /** Pauses reads while the pane is closed. */
  setVisible: (visible: boolean) => void;
};

/** The prefixes of view state that lasts as long as a dialog. */
const DIALOG_STATE = ["dialog:", "deletion:"];

/** The prefix of view state that lasts until the user opens another page. */
const PAGE_STATE = "page:";

/** Starts the panel's controller over the plugin's MCP server. */
export async function createPanel(host: Host): Promise<Panel> {
  const storage = await localStorageOver(host);
  const transport = new ModTransport(host);
  const visibility = new Set<() => void>();
  let visible = false;
  transport.setVisible(false);

  const controller = new Controller(
    transport,
    {
      hidden: () => !visible,
      // The pane shows the task list or a task, never both.
      wide: () => false,
      onVisibilityChange(listener) {
        visibility.add(listener);

        return () => visibility.delete(listener);
      },
    },
    hostUiState({ localStorage: storage, sessionStorage: storage }),
  );

  const reader = new ChatReader(controller, host, () => visible);
  const local = new LocalState(host.redraw);
  let previous = controller.getSnapshot();

  controller.subscribe(() => {
    const state = controller.getSnapshot();

    // A closed dialog forgets its choices, so it reopens as new.
    if (previous.dialog && previous.dialog.kind !== state.dialog?.kind) {
      DIALOG_STATE.forEach(local.clear);
    }

    if (previous.page !== state.page) local.clear(PAGE_STATE);
    if (previous.selected !== state.selected) local.clear("preview:");
    previous = state;
    host.redraw();
  });

  // Running tasks show their elapsed time, and countdowns show minutes.
  setInterval(() => {
    if (!visible) return;
    const running = controller.getSnapshot().tasks.some(runtimeLive);

    if (running || new Date().getSeconds() === 0) host.redraw();
  }, 1000);

  refreshOnReset(controller);
  void controller.start();

  return {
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
    setVisible(next) {
      if (visible === next) return;
      visible = next;
      transport.setVisible(next);
      visibility.forEach((listener) => listener());
      reader.update();
    },
  };
}
