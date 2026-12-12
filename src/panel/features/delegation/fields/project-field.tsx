import { memo } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";

import type { Project } from "../../../app/state/types.ts";
import { Button } from "../../../shared/components/button/button.tsx";
import { AsyncControl } from "../../../shared/forms/async-control.tsx";
import { Field } from "../../../shared/forms/fields.tsx";
import { FormFieldError } from "../../../shared/forms/form-field-error.tsx";
import { FormFieldHint } from "../../../shared/forms/form-field-hint.tsx";
import { FormSelect } from "../../../shared/forms/form-select.tsx";
import { CheckoutLabel } from "../../projects/checkout-label.tsx";
import type { DelegateValues } from "../delegate-values.ts";
import { ProjectAutocomplete } from "./project-autocomplete.tsx";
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
  const options = useCheckoutOptions(
    projects.filter((project) => project.kind === "repository"),
    useWatch({ control, name: "repository" }),
  );

  return (
    <Field id="repository" label="Project">
      <div className="project-selection">
        <div className="project-selection-control">
          {allowParent ? (
            <AsyncControl
              loading={loading || contextLoading}
              label={
                loading
                  ? "Loading approved projects"
                  : "Resolving project context"
              }
            >
              <ProjectAutocomplete
                control={control}
                disabled={disabled || loading || contextLoading}
                options={options}
              />
            </AsyncControl>
          ) : (
            <FormSelect
              searchable
              control={control}
              name="repository"
              id="repository"
              label="Project"
              itemsLabel="projects"
              required
              disabled={disabled || loading || contextLoading}
              loading={loading || contextLoading}
              loadingLabel={
                loading
                  ? "Loading approved projects"
                  : "Resolving project context"
              }
              placeholder="Choose a project"
              rules={{
                required: "Choose a project before starting a task.",
              }}
              options={options.map((option) =>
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
              )}
            />
          )}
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
          !loading &&
          !contextLoading &&
          !error &&
          !options.length &&
          !allowParent
            ? "Add a project before starting a task."
            : undefined
        }
      />
      {allowParent && (
        <p className="help">
          Choose a saved project or enter a repository inside an approved parent
          folder.
        </p>
      )}
    </Field>
  );
});
