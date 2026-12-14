import { selectedTask } from "../../../../../panel/app/state/selectors.ts";
import type { Snapshot } from "../../../../../panel/app/state/types.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import type { LocalState } from "../../runtime/local-state.ts";
import { view } from "../../ui/view.ts";

type DeskPage =
  | "desk"
  | "conversation"
  | "plan"
  | "queue"
  | "request"
  | "children"
  | "actions"
  | "worker"
  | "workspace";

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

/** Only the full conversation follows the end and acknowledges new messages. */
export function readingPage(state: Snapshot, local: LocalState) {
  const page = taskPage(state, local);
  if (local.get("preview:inspect")) return "inspect";
  if (local.get("preview:draft")) return "draft";
  if (local.get("preview:event")) return "event";
  if (page === "conversation" && local.get(TURN) !== undefined) return "turn";

  if (page === "activity" && state.activityFocus) {
    return `activity-turn:${state.activityFocus.turn}`;
  }

  return page;
}

export function showPage(page: Destination) {
  const { controller, local, reader, host, event } = view();
  const state = controller.getSnapshot();

  const tab =
    page === "changes" || page === "details" || page === "activity"
      ? page
      : "chat";

  if (readingPage(state, local) === "conversation") {
    reader.cover(event.props.scroll.offset);
  }

  local.forget("preview:event");
  local.forget("preview:inspect");
  local.hold(PAGE, tab === "chat" ? page : "desk");

  local.hold(
    "preview:request",
    page === "request" ? selectedTask(state)?.pending_input?.id : undefined,
  );

  if (state.tab !== tab) {
    controller.selection.setTab(tab);
  } else {
    reader.update();
    host.redraw();
  }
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
  const { local, reader } = view();
  local.forget(TURN);
  showConversation();
  reader.showLatest();
}

export const focusedTurn = () => view().local.get<number>(TURN);

/** Keep the complete timeline's position while a single turn is open. */
export function focusTurn(turn?: number) {
  const { local, reader, event, host } = view();
  if (!focusedTurn()) reader.cover(event.props.scroll.offset);
  local.hold(TURN, turn);
  reader.update();
  if (turn) reader.startPage();
  host.redraw();
}
