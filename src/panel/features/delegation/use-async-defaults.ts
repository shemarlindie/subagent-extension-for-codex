import { useEffect, useMemo, useRef } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";

import type { Defaults, Worker } from "../../app/state/types.ts";
import type { DelegateValues } from "./delegate-values.ts";
import type { advancedWorker } from "./delegation.ts";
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

/** Resolve each form's model placement, then apply worker defaults while preserving its draft. */
export function useTaskWorker(
  form: UseFormReturn<DelegateValues>,
  defaults: Defaults | undefined,
  workers: Worker[],
  saved: Partial<DelegateValues>,
  place: typeof advancedWorker,
) {
  const [profile, model] = useWatch({
    control: form.control,
    name: ["profile", "model"],
  });

  const worker = useMemo(
    () => place({ profile, model }, defaults, workers),
    [place, profile, model, defaults, workers],
  );

  const previousWorker = useRef(worker);
  const { provider } = worker;

  const { permission_mode: mode, sandbox } = providerOptionDefaults(
    worker,
    defaults,
  );

  useEffect(() => {
    // A blank worker is a placeholder until settings load, not a profile.
    const previous = previousWorker.current;

    const changedProvider =
      previous.provider !== "" && previous.provider !== provider;

    const switched =
      changedProvider ||
      (previous.provider !== "" && previous.profile !== profile);

    previousWorker.current = worker;
    if (!provider) return;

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

  return worker;
}
