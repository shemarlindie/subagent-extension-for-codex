import { fieldLabel } from "../../../../core/shared/text.ts";

// Keep prose blocks and structured metadata within the same nesting budget.
export const MAX_VALUE_DEPTH = 6;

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

/** Fields whose text keeps its line breaks, as code or command output. */
const CODE_FIELDS = new Set([
  "command",
  "old_string",
  "new_string",
  "diff",
  "stdout",
  "stderr",
]);

/** Fields whose value is a key to spell out. */
const KEY_FIELDS = new Set([
  "status",
  "state",
  "outcome",
  "priority",
  "trigger",
  "rateLimitType",
  "overageStatus",
  "overageDisabledReason",
  "stop_reason",
]);

export const valueLabel = (key: string) => fieldLabels[key] ?? fieldLabel(key);
export const isCodeField = (name: string) => CODE_FIELDS.has(name);

/** Whether a field holds encoded data, which reads as noise. */
export const isEncodedField = (parent: object, key: string) => {
  const fields = parent as Record<string, unknown>;

  return (
    typeof fields[key] === "string" &&
    (["signature", "encrypted_content"].includes(key) ||
      (key === "data" && fields.type === "base64"))
  );
};

/** A number or key spelled out with its unit, for the fields that have one. */
export function fieldText(name: string, value: unknown) {
  if (typeof value === "string") {
    return KEY_FIELDS.has(name) ? fieldLabel(value) : undefined;
  }

  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;

  if (name.endsWith("_usd")) {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 4,
    }).format(value);
  }

  if (name.endsWith("_ms")) return `${(value / 1000).toLocaleString()} s`;
  if (name === "elapsed_time_seconds") return `${value.toLocaleString()} s`;
  if (name === "utilization") return `${(value * 100).toLocaleString()}%`;

  if (name === "resetsAt" || name === "overageResetsAt") {
    return new Date(value * 1000).toLocaleString();
  }

  return name.includes("tokens") ? value.toLocaleString() : undefined;
}
