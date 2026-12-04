import { memo } from "react";
import { useController, type UseFormReturn } from "react-hook-form";

import { titleCase } from "../../../../core/shared/text.ts";
import type { Worker } from "../../../app/state/types.ts";
import { SelectField } from "../../../shared/components/select/select-field.tsx";
import { Field } from "../../../shared/forms/fields.tsx";
import { FormFieldError } from "../../../shared/forms/form-field-error.tsx";
import { workerProfileIconName } from "../../tasks/list/worker-profile-icon.tsx";
import { pendingPlaceholder, type DelegateValues } from "../delegate-values.ts";
import { workerChoice, workerProfiles } from "../delegation.ts";

interface ProfileFieldProps {
  form: UseFormReturn<DelegateValues>;
  /** The `provider:profile` worker the form places the task on. */
  worker: string;
  workers: Worker[];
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
  worker,
  workers,
  loading = false,
  error,
  disabled = false,
}: ProfileFieldProps) {
  const { field } = useController({ control, name: "profile" });
  const { provider } = workerChoice(worker);

  const readiness = workers.find(
    (item) => item.provider === provider,
  )?.readiness;

  const profiles = workerProfiles(workers);

  return (
    <Field id="profile" label="Profile">
      <SelectField
        id="profile"
        label="Profile"
        name={field.name}
        triggerRef={field.ref}
        onBlur={field.onBlur}
        value={field.value}
        onValueChange={field.onChange}
        disabled={disabled || loading || !profiles.length}
        loading={loading}
        loadingLabel="Loading available profiles"
        placeholder={!field.value ? pendingPlaceholder(loading) : undefined}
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
        id="profile-error"
        message={readiness?.ready === false ? readiness.message : undefined}
      />
    </Field>
  );
});
