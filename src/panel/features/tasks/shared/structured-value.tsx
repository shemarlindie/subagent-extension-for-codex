import type { ReactNode } from "react";

import { fieldLabel, scalarText } from "../../../../core/shared/text.ts";

// Keep prose blocks and structured metadata within the same nesting budget.
export const MAX_VALUE_DEPTH = 6;

export function NestedContentOmitted() {
  return (
    <span className="muted">Nested content omitted · inspect raw response</span>
  );
}

const fieldLabels: Record<string, string> = {
  pre_tokens: "Tokens before compaction",
  post_tokens: "Summary tokens",
  context_tokens_after: "Tokens after compaction",
  total_cost_usd: "Total cost",
  cost_usd: "Cost",
  duration_ms: "Duration",
  duration_api_ms: "API duration",
  retry_delay_ms: "Retry delay",
  elapsed_time_seconds: "Elapsed time",
  resetsAt: "Resets at",
  overageResetsAt: "Overage resets at",
  num_turns: "Turns",
  max_retries: "Maximum retries",
  file_path: "File path",
};

interface FieldValueProps {
  name: string;
  value: unknown;
  depth: number;
}

function FieldValue({ name, value, depth }: FieldValueProps): ReactNode {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (name.endsWith("_usd")) {
      return (
        <span>
          {new Intl.NumberFormat(undefined, {
            style: "currency",
            currency: "USD",
            maximumFractionDigits: 4,
          }).format(value)}
        </span>
      );
    }

    if (name.endsWith("_ms")) {
      return <span>{(value / 1000).toLocaleString()} s</span>;
    }

    if (name === "elapsed_time_seconds") {
      return <span>{value.toLocaleString()} s</span>;
    }

    if (name === "utilization") {
      return <span>{(value * 100).toLocaleString()}%</span>;
    }

    if (name === "resetsAt" || name === "overageResetsAt") {
      return <span>{new Date(value * 1000).toLocaleString()}</span>;
    }

    if (name.includes("tokens")) return <span>{value.toLocaleString()}</span>;
  }

  if (
    typeof value === "string" &&
    [
      "command",
      "old_string",
      "new_string",
      "diff",
      "stdout",
      "stderr",
    ].includes(name)
  ) {
    return <pre>{value}</pre>;
  }

  if (
    typeof value === "string" &&
    [
      "status",
      "state",
      "outcome",
      "priority",
      "trigger",
      "rateLimitType",
      "overageStatus",
      "overageDisabledReason",
      "stop_reason",
    ].includes(name)
  ) {
    return <span>{fieldLabel(value)}</span>;
  }

  return <StructuredValue value={value} depth={depth} />;
}

interface StructuredValueProps {
  value: unknown;
  depth?: number;
}

/**
 * Shows provider data such as tool inputs and event fields as labelled values.
 * Activity and permission requests share it, so new SDK fields and nested tool
 * payloads render the same way in both.
 */
export function StructuredValue({
  value,
  depth = 0,
}: StructuredValueProps): ReactNode {
  if (value === undefined) return null;
  if (value === null) return <span className="muted">None</span>;
  if (typeof value === "boolean") return <span>{value ? "Yes" : "No"}</span>;

  if (typeof value !== "object") {
    return <span className="value-text">{scalarText(value)}</span>;
  }

  if (depth > MAX_VALUE_DEPTH) return <NestedContentOmitted />;

  if (Array.isArray(value)) {
    return value.length ? (
      <ul className="value-list">
        {value.map((item, index) => (
          <li key={index}>
            <StructuredValue value={item} depth={depth + 1} />
          </li>
        ))}
      </ul>
    ) : (
      <span className="muted">None</span>
    );
  }

  const fields = Object.entries(value).filter(([, item]) => item !== undefined);
  if (!fields.length) return null;

  return (
    <dl className="value-fields">
      {fields.map(([key, item]) => (
        <div key={key}>
          <dt>{fieldLabels[key] ?? fieldLabel(key)}</dt>
          <dd>
            {(["signature", "encrypted_content"].includes(key) ||
              (key === "data" && "type" in value && value.type === "base64")) &&
            typeof item === "string" ? (
              <span className="muted">
                Encoded content · inspect raw response
              </span>
            ) : (
              <FieldValue name={key} value={item} depth={depth + 1} />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
