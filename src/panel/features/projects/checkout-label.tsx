import { TooltipWrapper } from "../../shared/components/tooltip.tsx";
import { CheckoutBadge } from "./checkout-badge.tsx";
import { CheckoutDetails } from "./checkout-details.tsx";
import type { Project } from "./types.ts";

type CheckoutLabelProps = {
  checkout: Pick<Project, "repository" | "checkout_branch">;
  label: string;
  className: string;
  sideOffset?: number;
};

/** A compact checkout badge with its full branch and path on hover. */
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
      <CheckoutBadge label={label} className={className} />
    </TooltipWrapper>
  );
}
