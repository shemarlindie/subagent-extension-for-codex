import type { MessageAttachment } from "../../../core/shared/attachments/model.ts";
import type { Event } from "../../../core/shared/events/types.ts";
import type { PlanUsage } from "../../../core/shared/providers/plan-usage.ts";
import type { PanelSettings } from "../../../core/shared/settings/settings-schema.ts";
import type { PendingTaskUpdates } from "../../../core/shared/tasks/conversation/parent-updates.ts";
import type { GitState } from "../../../core/shared/tasks/model.ts";
import type {
  ChangeCountsState,
  ChangesState,
  FileDiffsState,
} from "../../features/changes/types.ts";
import type { PreviewFile } from "../../features/file-preview/file-format.ts";
import type { Project } from "../../features/projects/types.ts";
import type { Worker } from "../../features/providers/types.ts";
import type {
  Defaults,
  SettingsDocument,
} from "../../features/settings/types.ts";
import type {
  ActivityFocus,
  DroppedSummary,
} from "../../features/tasks/activity/event-history.ts";
import type { ChatState } from "../../features/tasks/chat/chat-state.ts";
import type { DraftState } from "../../features/tasks/chat/drafts/draft-state.ts";
import type { HandoffTarget } from "../../features/tasks/controls/handoff-message.ts";
import type { Filter, Tab, Task } from "../../features/tasks/types.ts";
import type { HostState } from "../../transports/types.ts";
import type { PageId } from "../navigation/pages.ts";
import type { ConnectionLabel } from "./connection.ts";
import type { ComposerDraftPersistence } from "./session/session-state.ts";
import type { UndoNotice } from "./undo-history.ts";

export type PanelData = {
  // Host data arrives unchecked; applyScope validates these before use.
  panel_scope?: {
    conversation_id?: unknown;
    repository?: unknown;
    revision?: string;
  };
  panel_project_candidate?: {
    repository: string;
    git?: GitState;
    auto_register?: boolean;
  };
  panel_selection?: { task_id?: string; tab?: string };
  tasks?: Task[];
  read_completed?: unknown;
};

/** An `app_list_tasks` read. */
export type TaskList = {
  tasks: Task[];
  /** Completed tasks the user has read that `tasks` leaves out, by repository. */
  read_completed?: Record<string, number>;
};

export type DialogReadStatus = "loading" | "ready" | "error";

export type DelegateDialogRead =
  "context" | "settings" | "projects" | "workers";

/** The new-task composer's reads; present while the user composes a task. */
export type NewTaskState = {
  scope: number;
  request: number;
  statuses: Record<DelegateDialogRead, DialogReadStatus>;
  errors?: Partial<Record<DelegateDialogRead, string>>;
  defaults?: Defaults;
  /** A project added from the composer's project chip, for the chip to select. */
  addedProject?: string;
};

/** Confirms removing a project from the panel. */
export type RemoveProjectDialog = {
  kind: "remove-project";
  project: Project;
  scope: number;
};

/** Adds a project, prefilled with `repository` when given. */
export type ProjectDialog = {
  kind: "project";
  repository?: string;
  /** Opened from the new-task composer, which selects the added project. */
  forNewTask?: boolean;
  scope: number;
};

/** The settings form. It uses dialog persistence for its page form, not DialogHost. */
type SettingsDialog = {
  kind: "settings";
  settings: SettingsDocument;
  scope: number;
};

/** The settings page while its settings read loads or after it fails. */
export type SettingsLoadingDialog = {
  kind: "settings-loading";
  scope: number;
  request: number;
  status: DialogReadStatus;
  error?: string;
};

/** The Advanced task dialog, which starts a task with explicit options. */
export type DelegateDialog = {
  kind: "delegate";
  defaults: Defaults;
  preferredWorker?: string;
  repository?: string;
  revision: string;
  scope: number;
};

/** The Advanced task dialog while its reads load, or after one fails. */
export type DelegateLoadingDialog = {
  kind: "delegate-loading";
  scope: number;
  request: number;
  preferredWorker?: string;
  repository?: string;
  revision?: string;
  defaults?: Defaults;
  statuses: Record<DelegateDialogRead, DialogReadStatus>;
  errors?: Partial<Record<DelegateDialogRead, string>>;
  message?: string;
};

/** Answers the task's pending request for input. */
type RespondDialog = { kind: "respond"; task: Task; scope: number };

/** Drafts a message about the task for Codex. */
export type HandoffDialog = {
  kind: "handoff";
  task: Task;
  target?: HandoffTarget;
  scope: number;
};

/** Sends worker updates Codex hasn't seen, or marks them seen. */
type PendingUpdatesDialog = { kind: "pending-updates"; scope: number };

/** Confirms deleting the task and everything related to it. */
export type DeleteDialog = { kind: "delete"; task: Task; scope: number };

/** A file the task changed, previewed as it is now and as its diff. */
type FileDialog = {
  kind: "file";
  task: Task;
  path: string;
  scope: number;
};

type DraftAttachmentDialog = {
  kind: "draft-attachment";
  file: PreviewFile;
  scope: number;
};

/** One of a message's attachments, from its chip. A reload doesn't restore it. */
type AttachmentDialog = {
  kind: "attachment";
  task: Task;
  attachment: MessageAttachment;
  /** All of the message's attachments, to step through in order. */
  attachments: MessageAttachment[];
  scope: number;
};

/** Confirms removing a worktree with uncommitted `files`, or deleting a branch. */
export type WorktreeDialog = {
  kind: "worktree";
  action: "remove" | "delete-branch";
  task: Task;
  warning?: string;
  crashTurn?: number;
  changesVersion?: string;
  files?: string[];
  scope: number;
};

export type DialogState =
  | RemoveProjectDialog
  | ProjectDialog
  | SettingsDialog
  | SettingsLoadingDialog
  | DelegateDialog
  | DelegateLoadingDialog
  | RespondDialog
  | HandoffDialog
  | PendingUpdatesDialog
  | DeleteDialog
  | FileDialog
  | AttachmentDialog
  | DraftAttachmentDialog
  | WorktreeDialog;

/** The settings page's dialog, loaded or still loading. */
export type SettingsPageDialog = SettingsDialog | SettingsLoadingDialog;

type Unscoped<D> = D extends DialogState ? Omit<D, "scope"> : never;

/** A dialog callers open directly. The controller adds the current scope. */
export type OpenDialogRequest = Unscoped<
  | RespondDialog
  | HandoffDialog
  | DeleteDialog
  | FileDialog
  | AttachmentDialog
  | DraftAttachmentDialog
  | WorktreeDialog
  | PendingUpdatesDialog
>;

/** Form edits are JSON-safe values keyed by each form's field names. */
export type PersistedDialogDraft = Record<string, unknown>;

/** Local dialog descriptors; server-owned task and settings data is reloaded. */
export type PersistedDialog =
  | { kind: "remove-project"; repository: string; draft?: PersistedDialogDraft }
  | {
      kind: "project";
      repository?: string;
      forNewTask?: boolean;
      draft?: PersistedDialogDraft;
    }
  | { kind: "settings"; draft?: PersistedDialogDraft }
  | {
      kind: "delegate";
      preferredWorker?: string;
      repository?: string;
      revision?: string;
      draft?: PersistedDialogDraft;
    }
  | {
      kind: "respond";
      taskId: string;
      requestId?: string;
      draft?: PersistedDialogDraft;
    }
  | {
      kind: "handoff";
      taskId: string;
      target?: HandoffTarget;
      draft?: PersistedDialogDraft;
    }
  | { kind: "pending-updates"; draft?: PersistedDialogDraft }
  | { kind: "delete"; taskId: string; draft?: PersistedDialogDraft }
  | {
      kind: "file";
      taskId: string;
      path: string;
      draft?: PersistedDialogDraft;
    }
  | {
      kind: "worktree";
      action: "remove" | "delete-branch";
      taskId: string;
      files?: string[];
      draft?: PersistedDialogDraft;
    };

/**
 * The "New" divider's position for the open task after the user marks it: the
 * read point just before the message they marked unread from, or no `through`
 * once they mark it read. Each mark gets a newer `revision`.
 */
export type NewMark = { task: string; through?: number; revision: number };

export type Snapshot = {
  page: PageId;
  tasks: Task[];
  /**
   * Completed tasks the user has read that `tasks` leaves out, by
   * repository, while the list shows neither Done nor All.
   */
  readCompleted?: Record<string, number>;
  workers: Worker[];
  /**
   * Workers as tasks in a folder would find them, by folder, for the new-task
   * forms. Cleared when the project list or global workers change.
   */
  projectWorkers: Record<string, Worker[]>;
  projects: Project[];
  /** True once the project registry has been read successfully. */
  projectsLoaded: boolean;
  /** True once available worker profiles have been read successfully. */
  workersLoaded: boolean;
  events: Event[];
  /** Tally of the selected task's events that fell off the front of `events`. */
  droppedEvents?: DroppedSummary;
  activityCursor?: number;
  /** A turn whose activity Chat's View activity asked to show. */
  activityFocus?: ActivityFocus;
  /** The selected task's Chat, read alongside its events. */
  chat?: ChatState;
  /** The selected task's initial Chat history read is pending. */
  chatHistoryLoading?: string;
  /** The selected task's initial Activity history read is pending. */
  activityHistoryLoading?: string;
  /** The current scope's first task-list read is still pending. */
  taskListLoading: boolean;
  /** The complete paragraphs of the selected task's message being written. */
  draft?: DraftState;
  /** Where Chat's "New" divider moved when the user marked the task unread from a message. */
  newMark?: NewMark;
  taskArrival?: Pick<Task, "id" | "title">;
  /** Worker updates Codex hasn't seen, from the last read in a conversation. */
  pendingUpdates?: { conversation: string; tasks: PendingTaskUpdates[] };
  /** The undo toast's message, until it times out or is closed. */
  undoNotice?: UndoNotice;
  /** Counts applied undo and redo steps, so views with their own reads reload. */
  undoRevision: number;
  /** A change is saving or an undo step running, so undo, redo and bulk actions wait. */
  undoPending?: boolean;
  selected?: string;
  /** The last task closed, which the list keeps marked until another opens. */
  previousTask?: string;
  /** Set while the inspector shows the new-task composer instead of a task. */
  newTask?: NewTaskState;
  conversation?: string;
  repository?: string;
  projectCandidate?: string;
  projectCandidateAuto?: boolean;
  projectCandidateGit?: GitState;
  revision: string;
  // Null until the user picks one; the list then follows the first nonempty filter.
  filter: Filter | null;
  search: string;
  tab: Tab;
  /** The selected task's change totals, for its tab count and Details. */
  changeCounts?: ChangeCountsState;
  /** The selected task's changes, read while the Changes tab is open. */
  changes?: ChangesState;
  /** Diffs read for the selected task's change list, by path. */
  changeDiffs?: FileDiffsState;
  connected: boolean;
  scopeKnown: boolean;
  busy: boolean;
  connection: ConnectionLabel;
  /** Whether a newer service takes over once running turns end. */
  updating: boolean;
  /** The saved panel settings, from the latest view. */
  panelSettings: PanelSettings;
  /** The account's plan usage, from the latest view, when plan limits apply. */
  planUsage?: PlanUsage;
  error: string;
  /** A user action failure that stays visible until dismissed. */
  actionFailure?: string;
  loginRequired: boolean;
  dialog?: DialogState;
  formError: string;
  scopeVersion: number;
  host: HostState;
};

/** Shareable view choices restored from the browser URL. */
export type PersistedViewState = Partial<
  Pick<
    Snapshot,
    "repository" | "selected" | "filter" | "search" | "tab" | "page"
  >
> & {
  /** The user explicitly returned to the task list instead of selecting a task. */
  browsing?: boolean;
  composing?: boolean;
};

/** Browser-local UI state that should survive reloads but not appear in copied URLs. */
type PersistedUiState = {
  view: PersistedViewState;
  /** The last selected settings section, kept separately from unsaved drafts. */
  lastSettingsSection?: string;
  /** Oldest to newest; the last dialog is the active one. */
  dialogs?: PersistedDialog[];
};

export type UiStatePersistence = {
  initial: PersistedUiState;
  composerDrafts?: ComposerDraftPersistence;
  save(state: PersistedUiState): void;
  flush?(): void;
};

export type { Event } from "../../../core/shared/events/types.ts";

export type {
  HostState,
  SaveResult,
  Transport,
  TransportEvents,
} from "../../transports/types.ts";

export type { Project } from "../../features/projects/types.ts";

export type { Worker } from "../../features/providers/types.ts";

export type {
  Defaults,
  SettingsDocument,
} from "../../features/settings/types.ts";

export type {
  Filter,
  Question,
  QuestionAnswers,
  QuestionDraft,
  Tab,
  Task,
} from "../../features/tasks/types.ts";
