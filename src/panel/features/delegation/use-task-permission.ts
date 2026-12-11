import { useEffect } from "react";
import type { UseFormSetValue } from "react-hook-form";

import type { DelegateValues } from "./delegate-values.ts";
import type { TaskWorker } from "./delegation.ts";
import { permissionField } from "./task-permission.ts";

/** Keep both forms and restored drafts aligned with the mode the worker runs. */
export function useTaskPermission(
  worker: TaskWorker,
  selected: string,
  setValue: UseFormSetValue<DelegateValues>,
  defaults: unknown,
) {
  const field = permissionField(worker, selected, defaults);
  const { value } = field;

  useEffect(() => {
    if (value !== selected) setValue("permission_mode", value);
  }, [value, selected, setValue]);

  return field;
}
