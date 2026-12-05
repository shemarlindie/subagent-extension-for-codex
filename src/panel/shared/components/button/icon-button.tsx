import type { IconName } from "../icons/icons.tsx";
import { Icon } from "../icons/icons.tsx";
import { TooltipWrapper } from "../tooltip.tsx";
import { Button, type ButtonProps } from "./button.tsx";

type IconButtonProps = ButtonProps & {
  label: string;
  icon: IconName;
  size: number;
};

/** Name an icon-only button and show the same action in its tooltip. */
export function IconButton({ label, icon, size, ...props }: IconButtonProps) {
  return (
    <TooltipWrapper label={label} triggerLabel={props["aria-label"]}>
      <Button variant="ghost" {...props}>
        <Icon name={icon} size={size} />
      </Button>
    </TooltipWrapper>
  );
}
