import { Icon } from "../../shared/components/icons/icons.tsx";
import type { Project } from "./types.ts";

type CheckoutDetailsProps = {
  checkout: Pick<Project, "repository" | "checkout_branch">;
};

/** The full branch and checkout path, including path-only history. */
export function CheckoutDetails({
  checkout: { checkout_branch: branch, repository },
}: CheckoutDetailsProps) {
  return (
    <span className="checkout-details">
      {branch && (
        <strong>
          <Icon name="git-merge" size={12} />
          <span>{branch}</span>
        </strong>
      )}
      <code>{repository}</code>
    </span>
  );
}
