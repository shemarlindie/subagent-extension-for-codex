import { selectedTask } from "../../../../../panel/app/state/selectors.ts";
import type { Snapshot } from "../../../../../panel/app/state/types.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import type { LocalState } from "../../runtime/local-state.ts";
import { view } from "../../ui/view.ts";
import { pickingFiles } from "../attachments/pick-files.ts";

type DeskPage =
  | "desk"
  | "conversation"
  | "plan"
  | "queue"
  | "request"
  | "actions"
  | "worker"
  | "commands"
  | "usage";

type Destination = DeskPage | "changes" | "details" | "activity";

const PAGE = "preview:page";
const TURN = "preview:turn";

/** Shared tabs still own their reads. The chat tab hosts the desk and its pages. */
export function taskPage(state: Snapshot, local: LocalState): Destination {
  if (state.tab !== "chat") return state.tab;
  const page = local.get<DeskPage>(PAGE, "desk");
  if (page !== "request") return page;

  // A new request must open as a card, even if it replaces one in the same update.
  const request = selectedTask(state)?.pending_input;

  return request && request.id === local.get("preview:request") ? page : "desk";
}

/** Automatic opens and explicit arrival notices share the same editing guard. */
export function canOpenTask(state: Snapshot, local: LocalState) {
  return (
    !state.busy &&
    !state.dialog &&
    !state.newTask &&
    state.page === "tasks" &&
    !local.get("preview:draft") &&
    !pickingFiles(local) &&
    (state.browsing || taskPage(state, local) !== "request")
  );
}

export function showPage(page: Destination) {
  const { controller, local } = view();
  const state = controller.getSnapshot();

  const tab =
    page === "changes" || page === "details" || page === "activity"
      ? page
      : "chat";

  local.forget("preview:event");
  local.forget("preview:inspect");

  local.hold(
    "preview:request",
    page === "request" ? selectedTask(state)?.pending_input?.id : undefined,
  );

  if (state.tab !== tab) controller.selection.setTab(tab);
  local.navigate(PAGE, tab === "chat" ? page : "desk");
}

export const showDesk = () => showPage("desk");
export const showConversation = () => showPage("conversation");

/** The heading and return path for pages opened from the desk. */
export function taskHeading(task: Task) {
  return { subtitle: task.title, backLabel: "Task", onBack: showDesk };
}

/** Destinations shared by the desk and its pages. */
export const taskLinks = {
  conversation: {
    icon: "agent",
    label: "Conversation",
    onPress: showConversation,
  },
  activity: {
    icon: "current",
    label: "Activity",
    onPress: () => showPage("activity"),
  },
  changes: {
    icon: "diff-search",
    label: "Changes",
    onPress: () => showPage("changes"),
  },
  details: {
    icon: "info",
    label: "Details",
    onPress: () => showPage("details"),
  },
} as const;

/** Continue reading the update shown on the desk, even from a past turn. */
export function showLatestReply() {
  const { local, controller } = view();
  local.forget("preview:messages:");
  local.forget(TURN);
  const loaded = controller.taskDetails.loadLatestChat();
  showConversation();

  return loaded;
}

export const focusedTurn = () => view().local.get<number>(TURN);

/** Keep the complete timeline's position while a single turn is open. */
export function focusTurn(turn?: number) {
  view().local.navigate(TURN, turn);
}
