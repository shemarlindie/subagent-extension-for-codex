import type { FolderDecision } from "../../../../../core/shared/projects/folder-trust.ts";
import { aboveEffortCap } from "../../../../../core/shared/providers/policy.ts";
import type { NewTaskState } from "../../../../../panel/app/state/types.ts";
import { validateAmount } from "../../../../../panel/features/delegation/budget-limits.ts";
import { formDefaults } from "../../../../../panel/features/delegation/delegate-initial-values.ts";
import type { DelegateValues } from "../../../../../panel/features/delegation/delegate-values.ts";
import {
  composerWorker,
  projectGit,
  taskWorkerStatus,
} from "../../../../../panel/features/delegation/delegation.ts";
import {
  modelDefaults,
  validateModel,
  validateReasoning,
} from "../../../../../panel/features/delegation/model-defaults.ts";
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
import { runsInPlace } from "../../../../../panel/features/projects/selectors.ts";
import { view } from "../../ui/view.ts";
import { pickingFiles } from "../attachments/pick-files.ts";
import { profileChoices, projectWorkers } from "./project-workers.ts";
import { startFeedback } from "./start-feedback.ts";

/** The project last added from this composer, which becomes its choice once. */
const ADDED = "new-task:added";

/** Resolve only the choices supported by this project and worker. */
function resolveWorker(
  newTask: NewTaskState,
  project: ReturnType<typeof projectWorkers>,
  values: DelegateValues,
  draft: Partial<DelegateValues>,
) {
  const defaults = formDefaults(newTask);

  const place = (target: Pick<DelegateValues, "profile" | "model">) =>
    composerWorker(target, defaults, project.workers);

  let worker = place(values);
  let options = resolvedOptions(newTask, project.workers, worker, values.model);

  // Show the effective default if a saved model is no longer allowed.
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

  const inherited = providerOptionDefaults(worker, defaults);

  if (worker.provider) {
    values.approval_decider =
      draft.approval_decider || inherited.approval_decider;

    values.sandbox = draft.sandbox || inherited.sandbox;
    values.permission_mode = draft.permission_mode || inherited.permission_mode;
  }

  if (worker.info && !worker.info.capabilities.cost_budget) {
    values.costMode = "none";
  }

  const permission = permissionField(
    worker,
    values.permission_mode,
    inherited.permission_mode,
  );

  values.permission_mode = permission.value;

  const resolved =
    options.selection ??
    modelDefaults(defaults, project.workers, worker, values.model);

  return { defaults, worker, place, permission, options, resolved };
}

/**
 * The composer's values, the user's choices over the defaults they start
 * from, and the start they lead to.
 */
export function newTaskDraft(newTask: NewTaskState) {
  const { controller, state, local } = view();
  const { addedProject } = newTask;
  const id = newTaskSessionId(state.conversation);

  const currentDraft = () => controller.session.get("newTask", id).draft;

  if (addedProject && local.get(ADDED, "") !== addedProject) {
    local.hold(ADDED, addedProject);

    controller.session.update("newTask", id, {
      draft: {
        ...currentDraft(),
        repository: addedProject,
        revision: undefined,
      },
    });
  }

  const draft = currentDraft();

  const choices = newTaskProjects(state, "all");
  const values = { ...newTaskInitialValues(newTask, state, choices), ...draft };

  // A saved draft can name a checkout outside the current project.
  const listed = choices.some((row) => row.repository === values.repository);
  const allowPath = state.projects.some((row) => row.kind === "parent");
  const repository = listed || allowPath ? values.repository : "";
  const scope = listed ? repository : undefined;
  const project = projectWorkers(scope);
  const git = projectGit(state, repository);
  const inPlace = runsInPlace(git);
  if (inPlace) values.workspace_strategy = "current_repo";

  if (draft.revision === undefined && repository !== state.repository) {
    values.revision = "HEAD";
  }

  const { defaults, worker, place, permission, options, resolved } =
    resolveWorker(newTask, project, values, draft);

  const update = (patch: Partial<DelegateValues>, redraw = true) => {
    const next = { ...currentDraft(), ...patch };

    if ("repository" in patch && patch.repository !== values.repository) {
      delete next.revision;
    }

    if ("profile" in patch) {
      delete next.permission_mode;
      delete next.approval_decider;
      delete next.sandbox;
    } else if ("model" in patch) {
      const { changedProvider, switched } = workerChanges(
        worker,
        place({ ...values, ...next }),
      );

      if (changedProvider) delete next.sandbox;
      if (switched) delete next.permission_mode;
    }

    controller.session.update("newTask", id, { draft: next });

    if (redraw) view().host.redraw();
  };

  const feedback = startFeedback(
    local,
    newTask.request,
    repository,
    worker.provider,
  );

  const status = taskWorkerStatus(state.workers, worker);

  const issue = [
    values.workspace_strategy !== "worktree" ||
      values.revision.trim().length > 0 ||
      "Enter a revision.",
    validateModel(values.model, worker.info?.models ?? [], worker.info?.policy),
    validateReasoning(values.reasoning_effort, resolved),
    validateAmount("Runtime limit", values.runtimeMode, values.runtime),
    validateAmount("Cost limit", values.costMode, values.cost),
  ].find((check) => typeof check === "string");

  const canStart =
    !issue &&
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

    const now = controller.getSnapshot();

    if (
      !canStart ||
      pickingFiles(local) ||
      !description ||
      now.newTask?.request !== newTask.request ||
      now.busy ||
      now.scopeVersion !== newTask.scope
    ) {
      return;
    }

    feedback.set();

    const failure = await controller.newTasks.start(
      {
        ...values,
        repository,
        description,
      },
      worker.provider,
      { decision },
    );

    feedback.set(failure);
  };

  return {
    id,
    choices,
    statuses: newTask.statuses,
    scope,
    defaults,
    allowPath,
    git,
    inPlace,
    issue,
    feedback,
    canStart,
    status,
    start,
    values: { ...values, repository },
    worker,
    project,
    profiles: profileChoices(newTask.statuses),
    options,
    resolved,
    permission,
    update,
    setDescription: (description: string) => update({ description }, false),
    /** Choosing a profile returns model and reasoning to its saved settings. */
    chooseProfile: (profile: string) =>
      update({
        profile,
        ...profileValues(profile, defaults, project.workers),
      }),
  };
}

export type NewTaskDraft = ReturnType<typeof newTaskDraft>;
