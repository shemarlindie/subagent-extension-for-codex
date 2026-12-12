import { memo } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";

import type { Project } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import type { SelectOption } from "../../../shared/components/select/select-field.tsx";
import { Field } from "../../../shared/forms/fields.tsx";
import { FormFieldError } from "../../../shared/forms/form-field-error.tsx";
import { FormFieldHint } from "../../../shared/forms/form-field-hint.tsx";
import { FormSelect } from "../../../shared/forms/form-select.tsx";
import { CheckoutLabel } from "../../projects/checkout-label.tsx";
import type { DelegateValues } from "../delegate-values.ts";
import { useCheckoutOptions } from "./use-checkout-options.ts";

interface ProjectFieldProps {
  form: UseFormReturn<DelegateValues>;
  projects: Project[];
  allowParent: boolean;
  loading?: boolean;
  contextLoading?: boolean;
  error?: string;
  contextError?: string;
  disabled?: boolean;
  browseDisabled?: boolean;
  onBrowse?: () => void;
}

// The service checks the canonical path against approved folders at task start.
const projectPath = {
  placeholder: "Search or enter a path…",
  label: (query: string) =>
    query.startsWith("/") ? `Use “${query}”` : undefined,
};

export const ProjectField = memo(function ProjectField({
  form: { control },
  projects,
  allowParent,
  loading = false,
  contextLoading = false,
  error,
  contextError,
  disabled = false,
  browseDisabled = disabled,
  onBrowse,
}: ProjectFieldProps) {
  const value = useWatch({ control, name: "repository" });

  const options: SelectOption[] = useCheckoutOptions(
    projects.filter((project) => project.kind === "repository"),
    value,
  ).map((option) =>
    option.project.project && !option.disclosure
      ? {
          ...option,
          valueContent: (
            <CheckoutLabel
              checkout={option.project}
              label={option.label}
              className="selected-checkout"
            />
          ),
        }
      : option,
  );

  // A draft or the current chat can point to an unlisted repository.
  if (
    allowParent &&
    value &&
    !options.some((option) => option.value === value)
  ) {
    options.push({ value, label: value });
  }

  const pending = loading || contextLoading;

  const emptyHint =
    !pending && !error && !options.length
      ? "Add a project before starting a task."
      : undefined;

  return (
    <Field id="repository" label="Project">
      <div className="project-selection">
        <div className="project-selection-control">
          <FormSelect
            searchable
            customValue={allowParent ? projectPath : undefined}
            control={control}
            name="repository"
            id="repository"
            label="Project"
            itemsLabel="projects"
            required
            disabled={disabled || pending}
            loading={pending}
            loadingLabel={
              loading
                ? "Loading approved projects"
                : "Resolving project context"
            }
            placeholder="Choose a project"
            rules={{
              required: "Choose a project before starting a task.",
            }}
            options={options}
          />
        </div>
        {onBrowse && (
          <Button
            disabled={browseDisabled}
            onClick={onBrowse}
            title="Choose and add a repository on the service host"
          >
            Browse…
          </Button>
        )}
      </div>
      <FormFieldError message={error} />
      <FormFieldError
        message={
          contextError
            ? `Project context could not be resolved: ${contextError}`
            : undefined
        }
      />
      <FormFieldHint
        message={
          allowParent
            ? "Choose a saved project or enter a path inside an approved parent folder."
            : emptyHint
        }
      />
    </Field>
  );
});
