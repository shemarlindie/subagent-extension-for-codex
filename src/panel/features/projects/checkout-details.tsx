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
        <span>
          <Icon name="git-merge" size={10} />
          <span>{branch}</span>
        </span>
      )}
      <code>{repository}</code>
    </span>
  );
}
