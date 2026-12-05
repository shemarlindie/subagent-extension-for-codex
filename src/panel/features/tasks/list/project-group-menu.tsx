import { Menu } from "@base-ui/react/menu";

import { useController } from "../../../app/state/controller-context.tsx";
import { buttonClass } from "../../../shared/components/button/button.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { MenuPopup } from "../../../shared/components/menu-popup.tsx";
import { ProjectArchiveItems } from "../archive/project-archive-items.tsx";

type ProjectGroupMenuProps = {
  repository: string;
  name: string;
};

/** A project group's header menu: narrow the list to the project, or archive its tasks. */
export function ProjectGroupMenu({ repository, name }: ProjectGroupMenuProps) {
  const controller = useController();

  return (
    <Menu.Root>
      <Menu.Trigger
        className={buttonClass("ghost", {
          className: "task-group-menu",
        })}
        aria-label={`Actions for ${name}`}
      >
        <Icon name="more-horizontal" size={12} />
      </Menu.Trigger>
      <MenuPopup sideOffset={2}>
        <Menu.Item
          data-action="show-project"
          onClick={() =>
            controller.run(() => controller.changeProject(repository))
          }
        >
          Show only this project
        </Menu.Item>
        <Menu.Separator />
        <ProjectArchiveItems repository={repository} />
      </MenuPopup>
    </Menu.Root>
  );
}
