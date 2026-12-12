/** Maximum registrations reviewed in one cleanup. */
export const MAX_MISSING_CHECKOUTS = 1000;

/** A list key that cannot be an absolute checkout path. Never a task target. */
export const MISSING_CHECKOUTS = "missing";

/** Group by the saved main checkout, keeping unidentifiable history together. */
export function projectKey(item: {
  repository: string;
  project?: string | null;
}) {
  return item.project === null
    ? MISSING_CHECKOUTS
    : (item.project ?? item.repository);
}
