/** Profile pickers and settings only show icons for known profiles. */
export function workerProfileIconName(profile: string) {
  if (profile === "researcher") return "glasses";
  if (profile === "reviewer") return "diff-search";
  if (profile === "implementer") return "code";

  return undefined;
}

/** Tasks use a generic worker icon for custom profiles. */
export const taskWorkerIconName = (profile: string) =>
  workerProfileIconName(profile) ?? "quiet-constellation";
