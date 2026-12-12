import { useCallback, useEffect, useState } from "react";

import { MISSING_CHECKOUTS } from "../../../../core/shared/projects/project-key.ts";
import {
  saveStrings,
  storedStrings,
} from "../../../shared/utils/stored-strings.ts";

const STORAGE_KEY = "dw_collapsed_projects";

/** Store deviations from the default. Only Missing checkouts starts closed. */
export function useCollapsedProjects() {
  const [overrides, setOverrides] = useState(() => storedStrings(STORAGE_KEY));
  useEffect(() => saveStrings(STORAGE_KEY, overrides), [overrides]);

  const isOpen = (key: string) =>
    overrides.has(key) === (key === MISSING_CHECKOUTS);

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

  return [isOpen, setGroupOpen] as const;
}
