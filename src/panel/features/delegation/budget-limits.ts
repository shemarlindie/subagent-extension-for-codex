import { providerMetadata } from "../../../core/shared/providers/metadata.ts";
import type { Worker } from "../../app/state/types.ts";

/** Explains the cost limit for the selected worker, when there is something to explain. */
export function costNote(
  provider: Worker | undefined,
  workersReady: boolean,
  mode: string,
) {
  if (!provider) {
    return workersReady
      ? "Choose a worker to see budget support."
      : "Loading budget options.";
  }

  if (mode === "none") return undefined;

  const costBudgetHelp = providerMetadata(
    provider.provider,
    provider.metadata,
  )?.costBudgetHelp;

  if (costBudgetHelp) return costBudgetHelp;

  return provider.capabilities.cost_budget
    ? undefined
    : "This provider requires No cost limit.";
}

/** Why a limit's amount can't be used, or true when it can. */
export const validateAmount = (title: string, mode: string, value: unknown) =>
  mode === "none" ||
  (typeof value === "number" && Number.isFinite(value) && value > 0) ||
  `${title} must be greater than zero.`;

/** Why a worker can't take a cost limit, or true when it can. */
export const validateCostMode = (mode: string, provider?: Worker) =>
  mode === "none" ||
  Boolean(provider?.capabilities.cost_budget) ||
  "This worker cannot enforce a cost budget. Choose No cost limit.";
