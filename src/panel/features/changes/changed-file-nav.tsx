import {
  useController,
  useSnapshot,
} from "../../app/state/controller-context.tsx";
import { StepNav } from "../../shared/components/step-nav/step-nav.tsx";
import type { Task } from "../tasks/types.ts";

type ChangedFileNavProps = {
  task: Task;
  path: string;
};

/**
 * Steps through the task's changed files from the preview's title row, in the
 * Changes list's order.
 */
export function ChangedFileNav({ task, path }: ChangedFileNavProps) {
  const controller = useController();
  const changes = useSnapshot((state) => state.changes);
  const files = (changes?.task === task.id && changes.data?.files) || [];

  return (
    <StepNav
      label="Changed files"
      noun="file"
      index={files.findIndex((file) => file.path === path)}
      items={files}
      onStep={(file) => controller.showChangedFile(file.path)}
    />
  );
}
