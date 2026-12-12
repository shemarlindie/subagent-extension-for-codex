import { Icon } from "../../shared/components/icons/icons.tsx";
import type { Project } from "./types.ts";

type CheckoutDetailsProps = {
  checkout: Pick<Project, "repository" | "checkout_branch">;
  label?: string;
};

/** The full branch and checkout path, including path-only history. */
export function CheckoutDetails({
  checkout: { checkout_branch, repository },
  label = checkout_branch,
}: CheckoutDetailsProps) {
  return (
    <span className="checkout-details">
      {label && (
        <span>
          <Icon name="git-merge" size={10} />
          <span>{label}</span>
        </span>
      )}
      <code>{repository}</code>
    </span>
  );
}
