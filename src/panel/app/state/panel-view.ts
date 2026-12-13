import type { PlanUsage } from "../../../core/shared/providers/plan-usage.ts";
import type { PanelSettings } from "../../../core/shared/settings/settings-schema.ts";
import type { ActivityPage } from "../../../core/shared/tasks/activity/activity-tail.ts";
import type { PendingTaskUpdates } from "../../../core/shared/tasks/conversation/parent-updates.ts";
import type { TaskPreviews } from "../../../core/shared/tasks/task-previews.ts";
import type { ChatRead } from "../../features/tasks/chat/chat-state.ts";
import type { DraftRead } from "../../features/tasks/chat/drafts/draft-follower.ts";
import { detailReads } from "../../features/tasks/task-detail-loader.ts";
import { taskListArgs } from "./task-list-read.ts";
import type { Project, Snapshot, TaskList } from "./types.ts";

/** The `view` an update wait reads: each part's own tool arguments. */
type ViewArgs = {
  list: ReturnType<typeof taskListArgs>;
  chat?: {
    task_id: string;
    after: number;
    from?: string;
    to?: string;
    older?: true;
    newer?: true;
    latest?: true;
  };
  activity?: { task_id: string; after: number };
  pending?: { conversation_id: string };
};

/** The panel's data as of one revision, each part in its own tool's shape. */
export type PanelView = {
  /** When the service built it, in epoch milliseconds. */
  built_at: number;
  /** The UTF-8 size of the view's other fields as JSON. */
  json_bytes: number;
  settings: PanelSettings;
  auto_register_chat?: boolean;
  /** The account's plan usage, once read, when plan limits apply. */
  plan_usage?: PlanUsage;
  projects: Project[];
  list: TaskList;
  chat?: ChatRead;
  activity?: ActivityPage;
  pending?: { tasks: PendingTaskUpdates[] };
  /** Set while a newer service waits for running turns to end before it takes over. */
  updating?: true;
};

/** Snapshot fields shared by every scope in the panel. */
export function viewSettings(view: PanelView) {
  return {
    updating: view.updating ?? false,
    panelSettings: view.settings,
    autoRegisterChat: view.auto_register_chat,
    planUsage: view.plan_usage,
  };
}

/** An `app_wait_for_updates` result. */
export type UpdateRead = {
  revision: string;
  view?: PanelView;
  previews?: TaskPreviews;
} & Partial<DraftRead>;

/**
 * A view's arguments and the controller's counters when it asked, which
 * tell whether each returned part still fits the panel.
 */
export type ViewRequest = {
  args: ViewArgs;
  /** The draft follower's number for this view's Chat read. */
  draftRead: number;
  scope: number;
  projects: number;
  selection: number;
  tab: number;
};

/** A view and the revision and request it answers. */
export type ViewRead = {
  revision: string;
  view: PanelView;
  request: ViewRequest;
};

/** The view arguments for the panel's list, selected task and chat. */
export function viewArgs(state: Snapshot, restored?: string): ViewArgs {
  return {
    list: taskListArgs(state, restored),
    ...detailReads(state),
    ...(state.conversation
      ? { pending: { conversation_id: state.conversation } }
      : {}),
  };
}

/**
 * Compare counts within a service boot. If the client saw a restart during
 * the request, a reply from the original boot is also stale.
 */
export function olderRevision(
  revision: string,
  than?: string,
  atRequest?: string,
) {
  if (than === undefined) return false;
  const [boot, count] = parts(revision);
  const [thanBoot, thanCount] = parts(than);

  if (boot === thanBoot) return count < thanCount;

  return atRequest !== undefined && boot === parts(atRequest)[0];
}

function parts(revision: string) {
  const at = revision.lastIndexOf(":");

  return [revision.slice(0, at), Number(revision.slice(at + 1))] as const;
}
