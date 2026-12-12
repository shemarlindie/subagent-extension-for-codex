import { useEffect, useRef } from "react";
import { useController as useFieldController } from "react-hook-form";

import { useController } from "../../../../app/state/controller-context.tsx";
import type { Project } from "../../../../app/state/types.ts";
import { MiddleEllipsis } from "../../../../shared/components/middle-ellipsis.tsx";
import { ChipSelect } from "../../../../shared/components/select/chip-select.tsx";
import { CheckoutDetails } from "../../../projects/checkout-details.tsx";
import { checkoutName, projectPathLabel } from "../../../projects/selectors.ts";
import type { DelegateValues } from "../../delegate-values.ts";

type ProjectChipProps = {
  projects: Project[];
  scoped: boolean;
  /** The project last added from this chip's menu. */
  added?: string;
  loading: boolean;
  disabled: boolean;
};

/**
 * Chooses an exact checkout within the current scope. **Add project…**
 * opens the Add project dialog, and the project it adds becomes the choice.
 */
export function ProjectChip({
  projects,
  scoped,
  added,
  loading,
  disabled,
}: ProjectChipProps) {
  const controller = useController();

  const { field } = useFieldController<DelegateValues, "repository">({
    name: "repository",
  });

  // Starts at the current addition, so a remount keeps the restored choice.
  const applied = useRef(added);
  const { onChange } = field;

  useEffect(() => {
    if (!added || added === applied.current) return;

    applied.current = added;
    onChange(added);
  }, [added, onChange]);

  return (
    <ChipSelect
      id="new-task-project"
      label={scoped ? "Checkout" : "Project"}
      placeholder={scoped ? "Choose checkout" : "Choose project"}
      value={field.value}
      onValueChange={field.onChange}
      loading={loading}
      disabled={disabled}
      options={projects.map((project) => {
        const label = checkoutName(project);
        const { checkout_branch, repository } = project;
        const chipLabel = scoped && checkout_branch ? checkout_branch : label;

        return {
          value: repository,
          label,
          description: projectPathLabel(project),
          chipLabel,
          ...(project.project && {
            chipContent: <MiddleEllipsis text={chipLabel} />,
            tooltipContent: <CheckoutDetails checkout={project} />,
          }),
        };
      })}
      action={
        scoped
          ? undefined
          : {
              label: "Add project…",
              icon: "plus",
              onSelect: () => controller.projects.add(true),
            }
      }
    />
  );
}
