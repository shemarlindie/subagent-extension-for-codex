import type { ComponentPropsWithRef } from "react";

import { Icon } from "../../shared/components/icons/icons.tsx";
import { MiddleEllipsis } from "../../shared/components/middle-ellipsis.tsx";

type CheckoutBadgeProps = ComponentPropsWithRef<"span"> & {
  label: string;
  className: string;
};

/** Keep the unsplit checkout name in the containing row's accessible name. */
export function CheckoutBadge({
  label,
  className,
  ...props
}: CheckoutBadgeProps) {
  return (
    <span {...props} className={"checkout-label " + className}>
      <span className="visually-hidden">Checkout {label}</span>
      <Icon name="git-merge" size={10} />
      <span className="checkout-label-text" aria-hidden="true">
        <MiddleEllipsis text={label} />
      </span>
    </span>
  );
}
