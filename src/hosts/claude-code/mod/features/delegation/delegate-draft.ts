import type { DelegateDialog } from "../../../../../panel/app/state/types.ts";
import {
  delegateInitialValues,
  delegateTarget,
  formDefaults,
} from "../../../../../panel/features/delegation/delegate-initial-values.ts";
import type { DelegateValues } from "../../../../../panel/features/delegation/delegate-values.ts";
import {
  advancedWorker,
  projectGit,
  taskWorkerStatus,
} from "../../../../../panel/features/delegation/delegation.ts";
import { newTaskSessionId } from "../../../../../panel/features/delegation/new-task/new-task-values.ts";
import { providerOptionDefaults } from "../../../../../panel/features/delegation/provider-defaults.ts";
import { permissionField } from "../../../../../panel/features/delegation/task-permission.ts";
import { runsInPlace } from "../../../../../panel/features/projects/selectors.ts";
import { view } from "../../ui/view.ts";
import { dialogField } from "../dialogs/dialog-field.ts";
import { withoutWorkerChoices } from "./new-task-draft.ts";
import { profileChoices, projectWorkers } from "./project-workers.ts";

/** The saved fields the user changed. A cleared field is saved as undefined. */
const savedDraft = (draft: Record<string, unknown> = {}) =>
  Object.fromEntries(
    Object.entries(draft).filter(([, value]) => value !== undefined),
  ) as Partial<DelegateValues>;

/** The Advanced form's values: the user's choices over their defaults. */
export function delegateDraft(dialog: DelegateDialog) {
  const { controller, state, host } = view();
  const defaults = formDefaults(dialog);
  const draft = savedDraft(controller.dialogs.draft("delegate"));
  const initial = delegateInitialValues({ dialog, scope: state, draft });
  const values = { ...initial, ...draft };
  const { repository } = values;

  // Models and policy follow a listed project or the panel's own folder. A
  // path being typed reads nothing until it matches one.
  const listed =
    repository === state.repository ||
    state.projects.some((project) => project.repository === repository);

  const scope = listed && repository ? repository : undefined;
  const project = projectWorkers(scope);

  const place = (target: Pick<DelegateValues, "profile" | "model">) =>
    advancedWorker(target, defaults, project.workers);

  const worker = place(values);

  if (worker.provider) {
    Object.assign(values, providerOptionDefaults(worker, defaults), draft);
  }

  const permission = permissionField(worker, values.permission_mode, defaults);
  values.permission_mode = permission.value;

  // A project with no commit has one valid workspace.
  const git = projectGit(state, repository);
  const inPlace = runsInPlace(git);
  if (inPlace) values.workspace_strategy = "current_repo";

  if (
    values.workspace_strategy === "current_repo" ||
    // Another project's checkout starts from its own HEAD.
    (!draft.revision && repository !== delegateTarget(dialog, state).repository)
  ) {
    values.revision = "HEAD";
  }

  const update = (patch: Partial<DelegateValues>) => {
    const saved = savedDraft(controller.dialogs.draft("delegate"));
    const next = { ...saved, ...patch };

    const kept =
      "profile" in patch || "model" in patch
        ? withoutWorkerChoices(next, worker, place({ ...values, ...next }))
        : next;

    controller.dialogs.saveDraft("delegate", {
      ...patch,
      ...("repository" in patch ? { revision: undefined } : {}),
      ...(kept.permission_mode ? {} : { permission_mode: undefined }),
      ...(kept.sandbox ? {} : { sandbox: undefined }),
    });

    host.redraw();
  };

  return {
    filesId: newTaskSessionId(state.conversation),
    defaults,
    description: dialogField("delegate", "description", values.description),
    values,
    worker,
    project,
    profiles: profileChoices(dialog.statuses),
    status: taskWorkerStatus(state.workers, worker),
    scope,
    permission,
    git,
    inPlace,
    update,
  };
}

export type DelegateDraft = ReturnType<typeof delegateDraft>;
