import { settingsDefaults } from "../../../core/shared/settings/settings-schema.ts";
import { scalarText } from "../../../core/shared/text.ts";
import type {
  DelegateDialog,
  DelegateLoadingDialog,
  DialogReadStatus,
  PersistedDialogDraft,
  Snapshot,
  Worker,
} from "../../app/state/types.ts";
import type { DelegateValues } from "./delegate-values.ts";
import {
  advancedWorker,
  PROJECT_TARGET_FIELDS,
  workerChoice,
  workerProfiles,
} from "./delegation.ts";
import { providerOptionDefaults } from "./provider-defaults.ts";

export type DelegateFormDialog = DelegateDialog | DelegateLoadingDialog;

/** The snapshot fields that decide a new task's worker and target. */
const DELEGATE_SCOPE_FIELDS = [
  "workers",
  "scopeKnown",
  "repository",
  "revision",
] as const;

export type DelegateScope = Pick<
  Snapshot,
  (typeof DELEGATE_SCOPE_FIELDS)[number]
>;

/** The snapshot fields the delegate forms pass to their helpers. */
export const DELEGATE_FORM_FIELDS = [
  ...PROJECT_TARGET_FIELDS,
  ...DELEGATE_SCOPE_FIELDS,
] as const;

export type DelegateFormState = Pick<
  Snapshot,
  (typeof DELEGATE_FORM_FIELDS)[number]
>;

// Keep untouched fields stable while the dialog waits for its settings.
let fallbackDefaults: ReturnType<typeof settingsDefaults> | undefined;

const READY = {
  context: "ready",
  settings: "ready",
  projects: "ready",
  workers: "ready",
} satisfies Record<
  "context" | "settings" | "projects" | "workers",
  DialogReadStatus
>;

/** The dialog's read statuses, errors and defaults; a loaded dialog has every read. */
export function delegateReads(dialog: DelegateFormDialog) {
  const loading = dialog.kind === "delegate-loading";

  return {
    loading,
    statuses: loading ? dialog.statuses : READY,
    errors: loading ? dialog.errors : undefined,
    message: loading ? dialog.message : undefined,
    defaults:
      dialog.kind === "delegate"
        ? dialog.defaults
        : (dialog.defaults ?? (fallbackDefaults ??= settingsDefaults(""))),
  };
}

/** Every `provider:profile` worker choice. */
export function workerChoices(workers: Worker[]) {
  return workers.flatMap((worker) =>
    worker.profiles.map((profile) => `${worker.provider}:${profile}`),
  );
}

/** The project and revision a new task targets: the dialog's, then the panel scope's. */
export function delegateTarget(
  dialog: DelegateFormDialog,
  scope: DelegateScope,
) {
  if (dialog.kind === "delegate") {
    return { repository: dialog.repository, revision: dialog.revision };
  }

  return {
    repository:
      dialog.repository ?? (scope.scopeKnown ? scope.repository : undefined),
    revision: dialog.revision ?? (scope.scopeKnown ? scope.revision : "HEAD"),
  };
}

/** A new task's revision: blank until settings and context load, HEAD for the current repo. */
function startingRevision(ready: boolean, strategy: string, revision: string) {
  if (!ready) return "";

  return strategy === "current_repo" ? "HEAD" : revision;
}

/** A new task's profile: the default, then the first available. */
function startingProfile(
  profiles: string[],
  preferred: string,
  settingsReady: boolean,
) {
  if (!settingsReady) return "";

  return profiles.includes(preferred) ? preferred : (profiles[0] ?? "");
}

/** A budget's starting mode: blank until settings load, then limited unless turned off. */
function startingBudgetMode(settingsReady: boolean, unlimited: boolean) {
  if (!settingsReady) return "";

  return unlimited ? "none" : "limited";
}

/** A saved draft's budget amount, while settings have not supplied one yet. */
function draftAmount(draft: PersistedDialogDraft, key: "runtime" | "cost") {
  const value = draft[key];

  return typeof value === "number" && Number.isFinite(value) ? value : "";
}

interface DelegateInitialValuesInput {
  dialog: DelegateFormDialog;
  scope: DelegateScope;
  draft: PersistedDialogDraft;
}

/**
 * The form's starting values. Fields that depend on settings or context stay
 * blank until those reads finish, so the form can fill them in later.
 */
export function delegateInitialValues({
  dialog,
  scope,
  draft,
}: DelegateInitialValuesInput): DelegateValues {
  const { statuses, defaults } = delegateReads(dialog);
  const settingsReady = statuses.settings === "ready";
  const contextReady = statuses.context === "ready";
  const target = delegateTarget(dialog, scope);
  const { budget } = defaults.task;

  // A draft's profile and model, as the composer hands them over, decide the
  // provider whose option defaults the form starts with.
  const { provider: preferredProvider } = workerChoice(
    advancedWorker(
      {
        profile: scalarText(draft.profile) || defaults.task.worker_profile,
        model: scalarText(draft.model),
      },
      defaults,
      scope.workers,
    ),
  );

  const preferredInfo = scope.workers.find(
    (worker) => worker.provider === preferredProvider,
  );

  const strategy = settingsReady ? defaults.task.workspace_strategy : "";

  return {
    ...providerOptionDefaults(
      preferredProvider,
      preferredInfo?.metadata,
      defaults,
    ),
    repository: target.repository ?? "",
    revision: startingRevision(
      settingsReady && contextReady,
      strategy,
      target.revision,
    ),
    workspace_strategy: strategy,
    description: "",
    model: "",
    profile: startingProfile(
      workerProfiles(scope.workers),
      defaults.task.worker_profile,
      settingsReady,
    ),
    runtimeMode: startingBudgetMode(
      settingsReady,
      !budget.max_runtime_minutes.enabled,
    ),
    runtime: settingsReady
      ? budget.max_runtime_minutes.amount
      : draftAmount(draft, "runtime"),
    costMode: startingBudgetMode(settingsReady, !budget.max_cost_usd.enabled),
    cost: settingsReady
      ? budget.max_cost_usd.amount
      : draftAmount(draft, "cost"),
    reasoning_effort: settingsReady ? "default" : "",
  };
}
