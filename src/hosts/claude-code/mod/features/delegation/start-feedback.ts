import type { TrustPrompt } from "../../../../../core/shared/projects/folder-trust.ts";
import type { LocalState } from "../../runtime/local-state.ts";

type Feedback = {
  request: number;
  repository: string;
  provider: string | undefined;
  result?: TrustPrompt | string;
};

/**
 * Keep feedback on the form and checkout that requested it. The entered path
 * can differ from the canonical one the service returns.
 */
export function startFeedback(
  local: LocalState,
  scope: "new-task" | "dialog",
  request: number,
  repository: string,
  provider: string | undefined,
) {
  const key = scope + ":feedback";
  let feedback = local.get<Feedback>(key);

  if (
    feedback?.request !== request ||
    feedback.repository !== repository ||
    feedback.provider !== provider
  ) {
    feedback = { request, repository, provider };
    local.hold(key, feedback);
  }

  const { result } = feedback;

  return {
    error: typeof result === "string" ? result : undefined,
    prompt: typeof result === "object" ? result : undefined,
    set: (result?: TrustPrompt | string) => {
      // Ignore a response after navigating away or changing checkouts.
      if (local.get(key) !== feedback) return;
      feedback.result = result;
      local.set(key, feedback);
    },
  };
}
