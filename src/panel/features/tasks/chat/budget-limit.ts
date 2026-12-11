import type { SpentBudget } from "./chat-model.ts";

/** Names the limits a task reached. */
export function limitTitle(spent: SpentBudget) {
  if (spent.cost && spent.runtime) return "Budget limits reached";
  if (spent.cost) return "Cost limit reached";

  return "Runtime limit reached";
}

/** What the user needs to raise. */
export function limitDetail(spent: SpentBudget) {
  if (spent.cost && spent.runtime) {
    return "Apply higher cost and runtime limits to continue.";
  }

  if (spent.cost) return "Apply a higher cost limit to continue.";
  if (spent.runtime) return "Apply a higher runtime limit to continue.";

  return null;
}
