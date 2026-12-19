import { useCallback, useEffect, useState } from "react";

import { MISSING_CHECKOUTS } from "../../../../core/shared/projects/project-key.ts";
import {
  saveStrings,
  storedStrings,
} from "../../../shared/utils/stored-strings.ts";
import { COLLAPSED_PROJECTS_KEY } from "./paged-groups.ts";

/** Store deviations from the default. Only Missing checkouts starts closed. */
export function useCollapsedProjects() {
  const [overrides, setOverrides] = useState(() =>
    storedStrings(COLLAPSED_PROJECTS_KEY),
  );

  useEffect(() => saveStrings(COLLAPSED_PROJECTS_KEY, overrides), [overrides]);

  const setGroupOpen = useCallback(
    (project: string, open: boolean) =>
      setOverrides((current) => {
        const override = open === (project === MISSING_CHECKOUTS);
        if (current.has(project) === override) return current;

        const next = new Set(current);

        if (override) next.add(project);
        else next.delete(project);

        return next;
      }),
    [],
  );

  return [overrides, setGroupOpen] as const;
}
