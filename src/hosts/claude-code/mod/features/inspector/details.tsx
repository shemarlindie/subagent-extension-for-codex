import { changesSummary } from "../../../../../panel/features/changes/read-changes.ts";
import {
  ESTIMATED_COST_LABEL,
  taskFacts,
  taskMeta,
} from "../../../../../panel/features/tasks/inspector/task-facts.ts";
import { estimatedCostNote } from "../../../../../panel/features/tasks/shared/estimated-cost.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Box, Text } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";
import { WorktreeActions } from "../changes/worktree-actions.tsx";

/** The columns the facts' labels take. */
const LABEL_COLUMNS = 24;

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
    <Box flexDirection="column" gap={1}>
      <Text dimColor>{Object.values(taskMeta(task)).join(" · ")}</Text>
      <Box flexDirection="column">
        {Object.entries(facts).map(([label, value]) => (
          <Box key={label} columnGap={1}>
            <Box width={LABEL_COLUMNS} flexShrink={0}>
              <Text dimColor>{label}</Text>
            </Box>
            <Box flexDirection="column" flexShrink={1}>
              <Text>{String(value)}</Text>
              {label === ESTIMATED_COST_LABEL && (
                <Text dimColor>{estimatedCostNote("task")}</Text>
              )}
            </Box>
          </Box>
        ))}
      </Box>
      <WorktreeActions task={task} changes={counts} />
    </Box>
  );
}
