import type {
  FolderDecision,
  TrustPrompt,
} from "../../../../core/shared/projects/folder-trust.ts";
import { settingAt } from "../../../../core/shared/settings/setting-path.ts";
import { withSetting } from "../../../../core/shared/settings/settings-schema.ts";
import { titleCase } from "../../../../core/shared/text.ts";
import { DEFAULT_PAGE } from "../../../app/navigation/pages.ts";
import { narrowInspectorShown } from "../../../app/state/selection.ts";
import type { TaskSessionState } from "../../../app/state/session/session-state.ts";
import type {
  DelegateDialog,
  DelegateDialogRead,
  DialogReadStatus,
  NewTaskState,
  PersistedDialogDraft,
  Snapshot,
  Task,
  Worker,
} from "../../../app/state/types.ts";
import { errorMessage } from "../../../shared/utils/error-message.ts";
import {
  uploadArguments,
  type LoadedFile,
} from "../../attachments/draft-file.ts";
import type { Defaults } from "../../settings/types.ts";
import {
  applyDelegateRead,
  delegateReadsReady,
  initialDelegateStatuses,
  retryDelegateStatuses,
  startDelegateReads,
  type DelegateReadContext,
  type DelegateReadResult,
} from "../delegate-reads.ts";
import type { DelegateValues } from "../delegate-values.ts";
import { delegationTarget, projectGit } from "../delegation.ts";
import { startTaskArguments } from "../start-task.ts";
import { newTaskSessionId } from "./new-task-values.ts";

interface NewTaskLoaderContext extends DelegateReadContext {
  snapshot(): Snapshot;
  seedDraft(dialog: DelegateDialog, draft: PersistedDialogDraft): void;
  explicitSelection(): boolean;
  closed(): boolean;
  patch(patch: Partial<Snapshot>): void;
  tool<T>(name: string, args?: Record<string, unknown>): Promise<T>;
  addChatProjectForTask(repository: string): Promise<void>;
  /** A form's attached files, once each has loaded. */
  loadedFiles(form: "newTask" | "delegate", id: string): Promise<LoadedFile[]>;
  /** Clears the task selection, closing any open composer too. */
  leaveSelection(): void;
  /** Selects a task the composer just created, with Chat's arrival state. */
  created(task: Task, arrival: Partial<TaskSessionState>): Promise<void>;
  /** Retries the panel context read through the next refresh. */
  refresh(): void;
}

/**
 * The composer after a scope change `patch`: it follows project changes
 * within its conversation, and a different conversation closes it.
 */
export function rescopedNewTask(
  { newTask, conversation }: Snapshot,
  patch: Partial<Snapshot>,
  scope: number,
) {
  const sameChat =
    !("conversation" in patch) || patch.conversation === conversation;

  return newTask && sameChat ? { ...newTask, scope } : undefined;
}

/**
 * Owns the composer and Advanced form reads, retries, and task starts. Each opening or retry gets a request number, so a
 * late read for an older one is dropped.
 */
export class NewTaskLoader {
  private request = 0;
  /** The settings the composer last loaded, kept once it closes. */
  private loadedDefaults?: Defaults;
  /** Profile settings saved since a load that may not include them. */
  private savedSettings = new Map<string, unknown>();
  private savesRunning = 0;
  /** Whether the current settings read includes every profile save. */
  private readIncludesSaves = false;
  /** The latest settings read, which alone may replace the loaded defaults. */
  private settingsRead = 0;

  constructor(private context: NewTaskLoaderContext) {}

  /** Shows the composer in place of the selected task and starts its reads. */
  open() {
    const current = this.context.snapshot();
    if (current.dialog || current.busy || current.newTask) return;

    this.context.leaveSelection();
    const state = this.context.snapshot();

    const newTask: NewTaskState = {
      scope: state.scopeVersion,
      request: ++this.request,
      statuses: initialDelegateStatuses(state),
    };

    this.context.patch({ newTask });
    this.load(newTask);
  }

  /** Open Advanced with its own draft and reads, including when the composer remains behind it. */
  openDelegate(
    repository?: string,
    revision?: string,
    draft?: PersistedDialogDraft,
  ) {
    const state = this.context.snapshot();

    const dialog: DelegateDialog = {
      kind: "delegate",
      scope: state.scopeVersion,
      request: ++this.request,
      ...(repository && { repository }),
      ...(revision && { revision }),
      statuses: initialDelegateStatuses(state),
    };

    if (draft) this.context.seedDraft(dialog, draft);
    this.context.patch({ dialog, formError: "" });
    this.load(dialog);
  }

  /** Retry the failed dependencies on the form that issued the request. */
  retry(request: number) {
    const form = this.form(request);
    if (!form) return;
    const retry = { ...retryDelegateStatuses(form), request: ++this.request };

    this.context.patch(
      "kind" in retry ? { dialog: retry } : { newTask: retry },
    );

    this.load(retry);
    if (form.statuses.context === "error") this.context.refresh();
  }

  private form(request: number) {
    const { dialog, newTask } = this.context.snapshot();
    if (this.context.closed()) return undefined;

    if (dialog?.kind === "delegate" && dialog.request === request) {
      return dialog;
    }

    return newTask?.request === request ? newTask : undefined;
  }

  private update(
    request: number,
    resource: DelegateDialogRead,
    status: DialogReadStatus,
    result?: DelegateReadResult,
    error?: unknown,
  ) {
    const current = this.form(request);
    if (!current) return;
    const form = applyDelegateRead(current, resource, status, result, error);

    if ("kind" in form) {
      if (delegateReadsReady(form)) {
        const settled = { ...this.context.snapshot(), ...result?.snapshot };

        const target = delegationTarget(
          settled,
          settled.projects,
          this.context.explicitSelection(),
        );

        form.repository ??= target.repository;
        form.revision ??= target.revision;
      }

      this.context.patch({ ...result?.snapshot, dialog: form });
    } else {
      if (result?.defaults && request === this.settingsRead) {
        this.defaultsRead(result.defaults);
      }

      this.context.patch({ ...result?.snapshot, newTask: form });
    }
  }

  /** Hands a project added from the project chip to the open composer. */
  projectAdded(repository: string) {
    const newTask = this.context.snapshot().newTask;

    if (newTask) {
      this.context.patch({ newTask: { ...newTask, addedProject: repository } });
    }
  }

  /** Records the panel context read, which the controller's refresh owns. */
  contextRead(status: DialogReadStatus, error?: unknown) {
    const { newTask, dialog } = this.context.snapshot();

    for (const form of [
      newTask,
      dialog?.kind === "delegate" ? dialog : undefined,
    ]) {
      if (form && form.statuses.context !== "ready") {
        this.update(form.request, "context", status, undefined, error);
      }
    }
  }

  /**
   * Waits for the form's files to load, registers the chat project and sends
   * the same start request from either task form.
   */
  async requestTask(
    values: DelegateValues,
    provider: string,
    form: "newTask" | "delegate",
    decision?: FolderDecision,
    workers?: Worker[],
  ) {
    const state = this.context.snapshot();

    const choices =
      workers ?? state.projectWorkers[values.repository] ?? state.workers;

    // Waits first, so a file that fails to load stops the start before the
    // project is added.
    const files = await this.context.loadedFiles(
      form,
      newTaskSessionId(state.conversation),
    );

    const request = {
      ...startTaskArguments(
        values,
        provider,
        choices,
        state.conversation,
        projectGit(state, values.repository),
        decision,
      ),
      ...uploadArguments(files),
    };

    await this.context.addChatProjectForTask(values.repository);

    return this.context.tool<Task | TrustPrompt>("start_task", request);
  }

  /** Start from the open composer or the list that showed Quick start. */
  async start(
    values: DelegateValues,
    provider: string,
    {
      composerHeight,
      decision,
      listScope,
    }: {
      composerHeight?: number;
      decision?: FolderDecision;
      listScope?: number;
    } = {},
  ): Promise<string | TrustPrompt | undefined> {
    const state = this.context.snapshot();
    if (state.busy || state.dialog || this.context.closed()) return;

    const scope = listScope ?? state.newTask?.scope;
    if (scope === undefined || scope !== state.scopeVersion) return;

    if (
      listScope !== undefined &&
      (state.page !== DEFAULT_PAGE || narrowInspectorShown(state))
    ) {
      return;
    }

    this.context.patch({ busy: true });
    let task: Task | TrustPrompt;

    try {
      task = await this.requestTask(values, provider, "newTask", decision);
    } catch (error) {
      return errorMessage(error);
    } finally {
      this.context.patch({ busy: false });
    }

    if (this.context.closed()) return undefined;

    if (this.context.snapshot().scopeVersion !== scope) {
      return "The project or conversation changed while the task was starting. Check the original scope before retrying.";
    }

    if ("folder_trust" in task) return task;

    // Chat's composer eases down from this box's height and takes over focus.
    await this.context.created(task, {
      composerCollapsed: false,
      composerArrival: composerHeight,
      composerFocus: true,
    });

    return undefined;
  }

  /**
   * Saves a model or reasoning choice as the profile's default setting, so
   * choosing the profile again starts with it. Returns an error message.
   */
  async saveProfileSetting(
    profile: string,
    field: "model" | "reasoning_effort",
    value: string,
  ): Promise<string | undefined> {
    if (!profile) return undefined;

    const path = `models.profiles.${profile}.${field}`;

    // Keeps the composer's loaded defaults in step, while it stays open.
    const setDefault = (next: unknown, replacing: unknown) => {
      const newTask = this.context.snapshot().newTask;

      if (
        !newTask?.defaults ||
        settingAt(newTask.defaults, path) !== replacing
      ) {
        return;
      }

      const defaults = withSetting(newTask.defaults, path, next);
      this.context.patch({ newTask: { ...newTask, defaults } });
    };

    const previous = settingAt(this.context.snapshot().newTask?.defaults, path);
    setDefault(value, previous);
    this.savesRunning++;

    try {
      await this.context.tool("update_settings", {
        set: withSetting({}, path, value),
      });
    } catch (error) {
      // Restore the loaded default unless a later choice replaced it.
      setDefault(previous, value);

      return `The ${titleCase(profile)} profile's default could not be saved: ${errorMessage(error)}`;
    } finally {
      this.savesRunning--;
    }

    this.savedSettings.set(path, value);
    this.readIncludesSaves = false;

    return undefined;
  }

  /**
   * Reads the settings defaults for a quick start, which has no composer to
   * hold them. `savedDefaults` then returns them with later profile saves.
   */
  async readDefaults() {
    const request = ++this.request;
    this.settingsRead = request;
    this.readIncludesSaves = !this.savesRunning;

    const { values } = await this.context.tool<{ values: Defaults }>(
      "get_settings",
    );

    if (request === this.settingsRead) this.defaultsRead(values);
  }

  private defaultsRead(defaults: Defaults) {
    this.loadedDefaults = defaults;
    if (this.readIncludesSaves) this.savedSettings.clear();
  }

  /**
   * The defaults as saved, which undo of a profile choice returns to: the
   * last loaded ones with each profile save confirmed since. They outlast the
   * composer.
   */
  savedDefaults() {
    let defaults = this.loadedDefaults;

    for (const [path, value] of this.savedSettings) {
      defaults = defaults && withSetting(defaults, path, value);
    }

    return defaults;
  }

  private load(form: NewTaskState | DelegateDialog) {
    // A read that starts while no profile save runs includes every save so
    // far. One that starts during a save can miss it.
    if (!("kind" in form) && form.statuses.settings === "loading") {
      this.settingsRead = form.request;
      this.readIncludesSaves = !this.savesRunning;
    }

    startDelegateReads(this.context, form.statuses, (...update) =>
      this.update(form.request, ...update),
    );
  }
}
