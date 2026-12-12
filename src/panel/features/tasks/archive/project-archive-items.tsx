import { Menu } from "@base-ui/react/menu";

import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import { projectArchive } from "./project-archive.ts";

type ProjectArchiveItemsProps = { project: string };

/** A project's archive actions, in its header menu in the task list. */
export function ProjectArchiveItems({ project }: ProjectArchiveItemsProps) {
  const controller = useController();
  const { tasks, readCompleted } = useSnapshot(["tasks", "readCompleted"]);

  return projectArchive(controller, { tasks, readCompleted }, project).map(
    ({ id, label, disabled, run }) => (
      <Menu.Item
        key={id}
        data-action={id}
        disabled={disabled}
        onClick={() => controller.run(run)}
      >
        {label}
      </Menu.Item>
    ),
  );
}
