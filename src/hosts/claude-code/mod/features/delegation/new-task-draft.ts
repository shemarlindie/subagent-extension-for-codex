import type { FolderDecision } from "../../../../../core/shared/projects/folder-trust.ts";
import { splitModel } from "../../../../../core/shared/providers/model-provider.ts";
import { aboveEffortCap } from "../../../../../core/shared/providers/policy.ts";
import type { NewTaskState } from "../../../../../panel/app/state/types.ts";
import type { DelegateValues } from "../../../../../panel/features/delegation/delegate-values.ts";
import {
  composerWorker,
  taskWorkerStatus,
  type TaskWorker,
} from "../../../../../panel/features/delegation/delegation.ts";
import {
  newTaskInitialValues,
  newTaskProjects,
  newTaskSessionId,
  profileValues,
} from "../../../../../panel/features/delegation/new-task/new-task-values.ts";
import { resolvedOptions } from "../../../../../panel/features/delegation/new-task/options/resolved-options.ts";
import {
  providerOptionDefaults,
  workerChanges,
} from "../../../../../panel/features/delegation/provider-defaults.ts";
import { permissionField } from "../../../../../panel/features/delegation/task-permission.ts";
import { updateSession, view } from "../../ui/view.ts";
import { profileChoices, projectWorkers } from "./project-workers.ts";
import { startFeedback } from "./start-feedback.ts";

/** The project last added from this composer, which becomes its choice once. */
const ADDED = "new-task:added";

/**
 * The values left once the worker changes: the sandbox and permission choices
 * belong to the worker that offered them.
 */
export function withoutWorkerChoices<T extends Partial<DelegateValues>>(
  draft: T,
  before: TaskWorker,
  after: TaskWorker,
) {
  const next = { ...draft };

  const { changedProvider, switched } = workerChanges(before, after);
  if (changedProvider) delete next.sandbox;
  if (switched) delete next.permission_mode;

  return next;
}

/**
 * The composer's values, the user's choices over the defaults they start
 * from, and the start they lead to. The quick start shares them.
 */
export function newTaskDraft(newTask: NewTaskState) {
  const { controller, state, local } = view();
  const { defaults, addedProject } = newTask;
  const id = newTaskSessionId(state.conversation);

  if (addedProject && local.get(ADDED, "") !== addedProject) {
    local.hold(ADDED, addedProject);

    controller.session.update("newTask", id, {
      draft: {
        ...controller.session.get("newTask", id).draft,
        repository: addedProject,
      },
    });
  }

  const currentDraft = () => controller.session.get("newTask", id).draft;
  const draft = currentDraft();
  const choices = newTaskProjects(state);
  const values = { ...newTaskInitialValues(newTask, state, choices), ...draft };

  // A saved draft can name a checkout outside the current project.
  const repository =
    choices.find((row) => row.repository === values.repository)?.repository ??
    "";

  const project = projectWorkers(repository || undefined);

  const place = (target: Pick<DelegateValues, "profile" | "model">) =>
    composerWorker(target, defaults, project.workers);

  let worker = place(values);
  let options = resolvedOptions(newTask, project.workers, worker, values.model);

  // A saved model policy excludes shows as what will run.
  if (options.modelExcluded) {
    Object.assign(values, { model: "", reasoning_effort: "default" });
    worker = place(values);
    options = resolvedOptions(newTask, project.workers, worker, "");
  }

  const { reasoning_effort: effort } = values;

  if (
    aboveEffortCap(effort, options.cap) ||
    (!project.pending &&
      effort &&
      effort !== "default" &&
      !options.supported.some((level) => level === effort))
  ) {
    values.reasoning_effort = "default";
  }

  if (worker.provider) {
    Object.assign(values, providerOptionDefaults(worker, defaults), {
      ...(draft.sandbox ? { sandbox: draft.sandbox } : {}),
      ...(draft.permission_mode
        ? { permission_mode: draft.permission_mode }
        : {}),
    });
  }

  const permission = permissionField(worker, values.permission_mode, defaults);
  values.permission_mode = permission.value;

  const update = (patch: Partial<DelegateValues>) => {
    const next = { ...currentDraft(), ...patch };

    updateSession("newTask", id, {
      draft:
        "profile" in patch || "model" in patch
          ? withoutWorkerChoices(next, worker, place({ ...values, ...next }))
          : next,
    });
  };

  const feedback = startFeedback(
    local,
    "new-task",
    newTask.request,
    repository,
    worker.provider,
  );

  const status = taskWorkerStatus(state.workers, worker);

  const canStart =
    status.ready &&
    Object.values(newTask.statuses).every((status) => status === "ready") &&
    !project.pending &&
    state.connected &&
    !state.busy &&
    Boolean(repository);

  /** Starts the task, or keeps the trust prompt or error it returns. */
  const start = async (decision?: FolderDecision) => {
    // The message can be newer than the last drawing.
    const description = currentDraft().description?.trim();

    if (!canStart || !description) return;
    feedback.set();

    const failure = await controller.newTasks.start(
      {
        ...values,
        repository,
        description,
        // Another project's checkout starts from its own HEAD.
        revision: repository === state.repository ? values.revision : "HEAD",
      },
      worker.provider,
      { decision, listScope: state.newTask ? undefined : state.scopeVersion },
    );

    feedback.set(failure);
  };

  return {
    id,
    choices,
    feedback,
    canStart,
    status,
    start,
    values: { ...values, repository },
    worker,
    project,
    profiles: profileChoices(newTask.statuses),
    options,
    permission,
    update,
    setDescription: (description: string) =>
      controller.session.update("newTask", id, {
        draft: { ...currentDraft(), description },
      }),
    /** Choosing a profile returns model and reasoning to its saved settings. */
    chooseProfile: (profile: string) =>
      update({
        profile,
        ...profileValues(profile, defaults, project.workers),
      }),
    /** The running model's ID without its provider's tag. */
    model: splitModel(values.model).model,
  };
}

export type NewTaskDraft = ReturnType<typeof newTaskDraft>;
