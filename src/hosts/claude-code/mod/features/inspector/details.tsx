import { changesSummary } from "../../../../../panel/features/changes/read-changes.ts";
import {
  ESTIMATED_COST_LABEL,
  taskFacts,
  taskMeta,
} from "../../../../../panel/features/tasks/inspector/task-facts.ts";
import { estimatedCostNote } from "../../../../../panel/features/tasks/shared/estimated-cost.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Box } from "../../ui/elements.ts";
import { Facts } from "../../ui/facts.tsx";
import { Help } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { WorktreeActions } from "../changes/worktree-actions.tsx";

/** The Details tab: what the task is, where it runs and what it used. */
export function Details({ task }: { task: Task }) {
  const { state } = view();

  const counts =
    state.changeCounts?.task === task.id ? state.changeCounts : undefined;

  const changes =
    counts?.error ?? (counts?.data ? changesSummary(counts.data) : "Reading…");

  const facts = {
    ...taskFacts(task, Date.now(), state.host),
    Changes: changes,
  };

  return (
    <Box flexDirection="column" gap="md" paddingTop="xs">
      <Help>{Object.values(taskMeta(task)).join(" · ")}</Help>
      <Facts
        facts={Object.entries(facts).map(([label, value]) => ({
          label,
          value: String(value),
          ...(label === ESTIMATED_COST_LABEL
            ? { note: estimatedCostNote("task") }
            : {}),
        }))}
      />
      <WorktreeActions task={task} changes={counts} />
    </Box>
  );
}
