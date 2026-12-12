import type { Task } from "../../../app/state/types.ts";
import { StructuredValue } from "../shared/structured-value.tsx";

/** Keep the provider's display input together, with its description above the fields. */
export function permissionInputDetails({
  input,
  presentation,
}: NonNullable<Task["pending_input"]>) {
  const { description, ...fields } = presentation?.input ?? input;
  const text = typeof description === "string" ? description : undefined;
  let details;

  if (Object.keys(fields).length > 0) {
    details = (
      <div className="permission-details">
        <StructuredValue value={fields} />
      </div>
    );
  } else if (!text) {
    details = (
      <p className="permission-empty">No additional details provided.</p>
    );
  }

  return { description: text, details };
}
