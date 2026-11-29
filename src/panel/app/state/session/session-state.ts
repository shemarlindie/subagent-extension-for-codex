import type { DraftFile } from "../../../features/attachments/draft-file.ts";
import type { ChangesReading } from "../../../features/changes/changes-reading.ts";
import type { DelegateValues } from "../../../features/delegation/delegate-values.ts";
import type { ReadingState } from "../../../features/tasks/evidence/reading-state.ts";
import type { PlanCollapse } from "../../../features/tasks/plan/plan-collapse.ts";
import type { QuestionDraft, Tab } from "../types.ts";

type FilesDraft = { files?: DraftFile[]; fileErrors?: string[] };

export type TaskSessionState = FilesDraft & {
  tab: Tab;
  composerDraft: string;
  /** Keeps pending send feedback visible if Chat remounts during the request. */
  composerSending?: boolean;
  /** Shows interrupt feedback until the stop request settles or times out. */
  composerStopping?: boolean;
  /** Retains action failures when Chat closes before the request finishes. */
  composerError?: string;
  composerCollapsed?: boolean;
  /**
   * The new-task composer box's height when this task started from it, so
   * Chat's composer can ease down from it on arrival.
   */
  composerArrival?: number;
  /** Chat's composer takes focus once it can, after the new-task composer started the task. */
  composerFocus?: boolean;
  // Scroll hooks mutate these stable cells without rendering on every scroll event.
  reading: {
    chat: ReadingState;
    activity: ReadingState;
    changes: ChangesReading;
  };
  /** Whether the user collapsed or expanded the worker's current plan. */
  planCollapse?: PlanCollapse;
  /** Changed files the reader marked viewed: each path's change signature. */
  viewedChanges: ReadonlyMap<string, string>;
};

type QuestionSessionState = {
  draft?: QuestionDraft;
};

/** The new-task composer's message and the options the user changed. */
type NewTaskSessionState = FilesDraft & {
  draft: Partial<DelegateValues>;
};

type SessionStates = {
  task: TaskSessionState;
  question: QuestionSessionState;
  newTask: NewTaskSessionState;
  /** The Advanced task form's files. Its fields persist with the dialog. */
  delegate: FilesDraft;
};

export type SessionScope = keyof SessionStates;
export type SessionState<S extends SessionScope> = SessionStates[S];

export interface ComposerDraftPersistence {
  read(scope: "task" | "newTask", id: string): string;
  write(scope: "task" | "newTask", id: string, text: string): void;
}

type SessionEntry<T> = { value: T; listeners: Set<() => void> };

type SessionEntries = {
  [S in SessionScope]: Map<string, SessionEntry<SessionState<S>>>;
};

const defaults = {
  task: (): TaskSessionState => ({
    tab: "chat",
    composerDraft: "",
    reading: { chat: {}, activity: {}, changes: { open: new Map() } },
    viewedChanges: new Map(),
  }),
  question: (): QuestionSessionState => ({}),
  newTask: (): NewTaskSessionState => ({ draft: {} }),
  delegate: (): FilesDraft => ({}),
};

/** In-memory UI state. Its lifetime is the owning controller's session. */
export class SessionStateStore {
  private entries: SessionEntries = {
    task: new Map(),
    question: new Map(),
    newTask: new Map(),
    delegate: new Map(),
  };

  constructor(private drafts?: ComposerDraftPersistence) {}

  private saveDraft<S extends SessionScope>(
    scope: S,
    id: string,
    value: SessionState<S>,
  ) {
    if (scope === "task") {
      this.drafts?.write("task", id, (value as TaskSessionState).composerDraft);
    } else if (scope === "newTask") {
      this.drafts?.write(
        "newTask",
        id,
        (value as NewTaskSessionState).draft.description ?? "",
      );
    }
  }

  private entry<S extends SessionScope>(scope: S, id: string) {
    const entries = this.entries[scope] as Map<
      string,
      SessionEntry<SessionState<S>>
    >;

    let entry = entries.get(id);

    if (!entry) {
      entry = {
        value: defaults[scope]() as SessionState<S>,
        listeners: new Set(),
      };

      const text =
        scope === "task" || scope === "newTask"
          ? this.drafts?.read(scope, id)
          : "";

      if (text && scope === "task") {
        (entry.value as TaskSessionState).composerDraft = text;
      } else if (text && scope === "newTask") {
        (entry.value as NewTaskSessionState).draft.description = text;
      }

      entries.set(id, entry);
    }

    return entry;
  }

  get<S extends SessionScope>(scope: S, id: string): SessionState<S> {
    return this.entry(scope, id).value;
  }

  update<S extends SessionScope>(
    scope: S,
    id: string,
    patch: Partial<SessionState<S>>,
  ) {
    const entry = this.entry(scope, id);

    if (
      Object.keys(patch).every((key) => {
        const field = key as keyof SessionState<S>;

        return Object.is(entry.value[field], patch[field]);
      })
    ) {
      return;
    }

    entry.value = { ...entry.value, ...patch };

    if ("composerDraft" in patch || "draft" in patch) {
      this.saveDraft(scope, id, entry.value);
    }

    entry.listeners.forEach((listener) => listener());
  }

  subscribe<S extends SessionScope>(
    scope: S,
    id: string,
    listener: () => void,
  ) {
    const entry = this.entry(scope, id);
    entry.listeners.add(listener);

    return () => entry.listeners.delete(listener);
  }

  remove<S extends SessionScope>(scope: S, id: string) {
    if (!this.entries[scope].has(id)) return;
    const entry = this.entry(scope, id);

    this.saveDraft(scope, id, defaults[scope]() as SessionState<S>);

    // Keep subscriptions attached when a request is cleared before unmounting.
    if (entry.listeners.size) {
      entry.value = defaults[scope]() as SessionState<S>;
      entry.listeners.forEach((listener) => listener());
    } else {
      this.entries[scope].delete(id);
    }
  }
}
