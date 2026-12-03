import { memo } from "react";
import { useController, useWatch, type UseFormReturn } from "react-hook-form";

import { titleCase } from "../../../../core/shared/text.ts";
import type { Defaults, Worker } from "../../../app/state/types.ts";
import { SelectField } from "../../../shared/components/select/select-field.tsx";
import { Field } from "../../../shared/forms/fields.tsx";
import { FormFieldError } from "../../../shared/forms/form-field-error.tsx";
import { workerProfileIconName } from "../../tasks/list/worker-profile-icon.tsx";
import { pendingPlaceholder, type DelegateValues } from "../delegate-values.ts";
import { profileWorker, workerChoice } from "../delegation.ts";

interface ProfileFieldProps {
  form: UseFormReturn<DelegateValues>;
  workers: Worker[];
  defaults: Defaults;
  loading?: boolean;
  error?: string;
  disabled?: boolean;
}

/**
 * Chooses the worker profile. The task runs on the provider of the model
 * field's model, and while that is blank, on the provider the profile's
 * saved model belongs to.
 */
export const ProfileField = memo(function ProfileField({
  form: { control },
  workers,
  defaults,
  loading = false,
  error,
  disabled = false,
}: ProfileFieldProps) {
  const { field } = useController({ control, name: "worker" });
  const model = useWatch({ control, name: "model" });
  const { provider, profile = "" } = workerChoice(field.value);

  const readiness = workers.find(
    (worker) => worker.provider === provider,
  )?.readiness;

  const profiles = [...new Set(workers.flatMap((worker) => worker.profiles))];

  const choose = (next: string) =>
    field.onChange(
      model.trim()
        ? `${provider}:${next}`
        : profileWorker(next, defaults, workers),
    );

  return (
    <Field id="worker" label="Profile">
      <SelectField
        id="worker"
        label="Profile"
        name={field.name}
        triggerRef={field.ref}
        onBlur={field.onBlur}
        value={profile}
        onValueChange={choose}
        disabled={disabled || loading || !profiles.length}
        loading={loading}
        loadingLabel="Loading available profiles"
        placeholder={!profile ? pendingPlaceholder(loading) : undefined}
        options={profiles.map((item) => ({
          value: item,
          label: titleCase(item),
          icon: workerProfileIconName(item),
        }))}
      />
      <FormFieldError message={error} />
      <FormFieldError
        message={
          !loading && !error && !profiles.length
            ? "No workers are available. Check service configuration in Codex."
            : undefined
        }
      />
      <FormFieldError
        id="worker-error"
        message={readiness?.ready === false ? readiness.message : undefined}
      />
    </Field>
  );
});
