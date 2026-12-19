import { selectedTask } from "../../../../../panel/app/state/selectors.ts";
import type { Snapshot } from "../../../../../panel/app/state/types.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import type { LocalState } from "../../runtime/local-state.ts";
import { view } from "../../ui/view.ts";

type DeskPage =
  "desk" | "conversation" | "plan" | "actions" | "worker" | "usage";

type Destination = DeskPage | "changes" | "details";

const PAGE = "preview:page";
const TURN = "preview:turn";
const NEW_FROM = "preview:new-from";

/** Shared tabs still own their reads. The chat tab hosts the desk and its pages. */
export function taskPage(state: Snapshot, local: LocalState): Destination {
  if (state.tab === "changes" || state.tab === "details") return state.tab;

  return local.get<DeskPage>(PAGE, "desk");
}

/**
 * Automatic opens and explicit arrival notices share the same editing guard:
 * they leave a desk alone while it shows a pending request.
 */
export function canOpenTask(state: Snapshot, local: LocalState) {
  const deciding =
    !state.browsing &&
    taskPage(state, local) === "desk" &&
    Boolean(selectedTask(state)?.pending_input);

  return !state.busy && !state.dialog && state.page === "tasks" && !deciding;
}

export function showPage(page: Destination) {
  const { controller, local } = view();
  const state = controller.getSnapshot();

  const tab = page === "changes" || page === "details" ? page : "chat";

  local.forget("preview:inspect");
  local.forget(NEW_FROM);
  local.resumeFollowing();
  if (state.selected) controller.taskActions.unread.release(state.selected);

  if (state.tab !== tab) controller.selection.setTab(tab);
  local.navigate(PAGE, tab === "chat" ? page : "desk");
}

export const showDesk = () => showPage("desk");
const showConversation = () => showPage("conversation");

/** The heading and return path for pages opened from the desk. */
export function taskHeading(task: Task) {
  return { subtitle: task.title, backLabel: "Task", onBack: showDesk };
}

/** Destinations shared by the desk and its pages. */
export const taskLinks = {
  conversation: {
    icon: "message",
    label: "Conversation",
    onPress: showConversation,
  },
  changes: {
    icon: "diff",
    label: "Changes",
    onPress: () => showPage("changes"),
  },
  worker: {
    icon: "sliders",
    label: "Worker",
    onPress: () => showPage("worker"),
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

/**
 * The last event read before the conversation's new messages. Its "New" divider
 * stays after they are read, until the reader leaves the conversation.
 */
export function newFrom(task: Task) {
  const { local } = view();
  if (task.unread) local.hold(NEW_FROM, task.read_through);

  return local.get<number>(NEW_FROM);
}

export const focusedTurn = () => view().local.get<number>(TURN);

/** Keep the complete timeline's position while a single turn is open. */
export function focusTurn(turn?: number) {
  view().local.navigate(TURN, turn);
}
