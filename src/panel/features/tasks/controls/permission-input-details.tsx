import type { Task } from "../../../app/state/types.ts";
import { StructuredValue } from "../shared/structured-value.tsx";

/**
 * Shows a permission request's input, or the provider's display input, in the
 * same layout as Activity. A `description` field reads as prose above it.
 */
export function PermissionInputDetails({
  request: { input, presentation },
}: {
  request: NonNullable<Task["pending_input"]>;
}) {
  const { description, ...fields } = presentation?.input ?? input;
  const hasFields = Object.keys(fields).length > 0;

  if (!hasFields && typeof description !== "string") {
    return <p className="permission-empty">No additional details provided.</p>;
  }

  return (
    <div className="permission-details">
      {typeof description === "string" && (
        <p className="permission-request-description">{description}</p>
      )}
      {hasFields && <StructuredValue value={fields} />}
    </div>
  );
}
