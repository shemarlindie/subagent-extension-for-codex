import { useState } from "react";

import { projectKey } from "../../../../core/shared/projects/project-key.ts";
import type { SelectOption } from "../../../shared/components/select/select-field.tsx";
import {
  checkoutLabel,
  checkoutName,
  projectPathLabel,
  worktreeCount,
} from "../../projects/selectors.ts";
import type { Project } from "../../projects/types.ts";

type CheckoutOption = SelectOption & { project: Project };

/** Keep the main checkout selectable and show standalone checkouts when no main is available. */
export function useCheckoutOptions(projects: Project[], selected: string) {
  // Reveal the selected checkout until the user toggles a group.
  const [manual, setManual] = useState<{ selected: string; open?: string }>();

  const open =
    manual && manual.selected === selected
      ? manual.open
      : projects.find((row) => row.repository === selected)?.project;

  const options: CheckoutOption[] = [];

  for (const [key, group] of Map.groupBy(projects, projectKey)) {
    const main = group.find((row) => row.repository === key);
    const expanded = open === key;
    const projectName = main?.name ?? key;

    if (main) options.push(checkoutOption(main));

    if (main && group.length > 1) {
      options.push({
        project: main,
        value: "\0worktrees:" + key,
        label: worktreeCount(group.length - 1),
        disclosure: {
          expanded,
          toggle: () =>
            setManual({ selected, open: expanded ? undefined : key }),
        },
      });
    }

    for (const row of group) {
      if (row === main) continue;
      const option = checkoutOption(row);

      if (main) {
        option.nested = expanded ? "expanded" : "collapsed";
        option.label = checkoutLabel(row) ?? option.label;
        option.searchValue = projectName + " " + checkoutName(row);
      }

      options.push(option);
    }
  }

  return options;
}

function checkoutOption(project: Project): CheckoutOption {
  return {
    project,
    value: project.repository,
    label: checkoutName(project),
    description: project.pending
      ? projectPathLabel(project) +
        " · Chat project, added when the task starts"
      : projectPathLabel(project),
    showDescriptionInValue: true,
  };
}
