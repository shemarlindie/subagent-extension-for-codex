import { Icon } from "../../shared/components/icons/icons.tsx";
import { MiddleEllipsis } from "../../shared/components/middle-ellipsis.tsx";
import { TooltipWrapper } from "../../shared/components/tooltip.tsx";
import { CheckoutDetails } from "./checkout-details.tsx";
import type { Project } from "./types.ts";

type CheckoutLabelProps = {
  checkout: Pick<Project, "repository" | "checkout_branch">;
  label: string;
  className: string;
  sideOffset?: number;
};

/** Keep the unsplit checkout name in the containing row's accessible name. */
export function CheckoutLabel({
  checkout,
  label,
  className,
  sideOffset,
}: CheckoutLabelProps) {
  return (
    <TooltipWrapper
      label={label}
      triggerLabel={null}
      sideOffset={sideOffset}
      content={<CheckoutDetails checkout={checkout} />}
    >
      <span className={"checkout-label " + className}>
        <span className="visually-hidden">Checkout {label}</span>
        <Icon name="git-merge" size={10} />
        <span className="checkout-label-text" aria-hidden="true">
          <MiddleEllipsis text={label} />
        </span>
      </span>
    </TooltipWrapper>
  );
}
