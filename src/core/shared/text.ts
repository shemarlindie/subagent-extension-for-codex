/**
 * Text for an untyped value, such as a provider event field: a string, number
 * or boolean as `String` writes it, otherwise `fallback`. Objects never render
 * as `[object Object]`.
 */
export function scalarText(value: unknown, fallback = ""): string {
  return typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
    ? String(value)
    : fallback;
}

export const labelFromKey = (key: string) => key.replaceAll("_", " ");

export const withFinalPeriod = (text: string) =>
  text.endsWith(".") ? text : `${text}.`;

/** A setting key or scope as a label: `worker_profile` reads "Worker profile". */
export const titleCase = (value: string) =>
  value.charAt(0).toUpperCase() + labelFromKey(value.slice(1));

/** A field or event name as a label: `resetsAt` and `agent.input` read "Resets at" and "Agent input". */
export const fieldLabel = (key: string) => {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_.]/g, " ");

  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** Quote a path for a copyable POSIX shell command. */
export const shellQuote = (value: string) =>
  `'${value.replaceAll("'", "'\\''")}'`;

const compactCount = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Shows counts below 1,000 as digits and larger counts as 1.1K or 2M. */
export function formatCount(count: number) {
  return compactCount.format(count);
}
