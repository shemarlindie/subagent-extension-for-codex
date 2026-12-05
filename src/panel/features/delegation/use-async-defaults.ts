import { useEffect, useRef } from "react";
import type { UseFormReturn } from "react-hook-form";

import type { Worker } from "../../app/state/types.ts";
import type { DelegateValues } from "./delegate-values.ts";
import { workerChoice } from "./delegation.ts";
import { providerOptionDefaults } from "./provider-defaults.ts";

/**
 * Async defaults fill untouched fields while preserving saved and active
 * edits: a field keeps its value once the user edits it or a draft saved it.
 */
export function useAsyncDefaults(
  form: UseFormReturn<DelegateValues>,
  initialValues: DelegateValues,
  saved: Partial<DelegateValues>,
) {
  const previous = useRef(initialValues);

  useEffect(() => {
    for (const key of Object.keys(initialValues) as (keyof DelegateValues)[]) {
      if (Object.is(initialValues[key], previous.current[key])) continue;

      const field = form.getFieldState(key);
      if (key in saved || field.isDirty || field.isTouched) continue;

      form.setValue(key, initialValues[key], { shouldDirty: false });
    }

    previous.current = initialValues;
  });
}

/** Apply the selected worker's permission defaults while preserving edits to its draft. */
export function useWorkerPermissions(
  form: UseFormReturn<DelegateValues>,
  worker: string,
  defaults: unknown,
  workers: Worker[],
  saved: Partial<DelegateValues>,
) {
  const previousWorker = useRef(worker);
  const { provider, profile } = workerChoice(worker);
  const info = workers.find((item) => item.provider === provider);

  const { permission_mode: mode, sandbox } = providerOptionDefaults(
    provider,
    info?.metadata,
    defaults,
    info?.policy,
    profile,
  );

  useEffect(() => {
    // A blank worker is a placeholder until settings load, not a profile.
    const switched =
      previousWorker.current !== "" && previousWorker.current !== worker;

    const changedProvider =
      switched && workerChoice(previousWorker.current).provider !== provider;

    previousWorker.current = worker;
    if (!worker) return;

    const sandboxField = form.getFieldState("sandbox");

    if (
      form.getValues("sandbox") !== sandbox &&
      (changedProvider ||
        (saved.sandbox === undefined &&
          !sandboxField.isDirty &&
          !sandboxField.isTouched))
    ) {
      form.setValue("sandbox", sandbox);
    }

    const field = form.getFieldState("permission_mode");

    // Drafts record what this sets too, so the saved mode isn't a choice.
    const chosen =
      saved.permission_mode !== undefined && saved.permission_mode !== mode;

    if (!switched && (chosen || field.isDirty || field.isTouched)) return;

    if (form.getValues("permission_mode") !== mode) {
      form.setValue("permission_mode", mode, { shouldDirty: false });
    }
  });
}
