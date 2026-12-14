import { changesSummary } from "../../../../../panel/features/changes/read-changes.ts";
import {
  ESTIMATED_COST_LABEL,
  taskFacts,
  taskMeta,
} from "../../../../../panel/features/tasks/inspector/task-facts.ts";
import { estimatedCostNote } from "../../../../../panel/features/tasks/shared/estimated-cost.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box } from "../../ui/elements.ts";
import { Facts } from "../../ui/facts.tsx";
import { Help } from "../../ui/feedback.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { Handoff } from "./handoff.tsx";
import { showDesk, showPage } from "./navigation.ts";

/** The Details tab: what the task is, where it runs and what it used. */
export function Details({ task }: { task: Task }) {
  const { state } = view();

  const counts =
    state.changeCounts?.task === task.id ? state.changeCounts : undefined;

  const changes =
    counts?.error ?? (counts?.data ? changesSummary(counts.data) : "Reading…");

  const { Changes: _, ...facts } = taskFacts(task, Date.now(), state.host);

  const main = new Set([
    "Repository",
    "Branch",
    "Worker",
    "Model",
    "Runtime used",
    ESTIMATED_COST_LABEL,
  ]);

  const rows = Object.entries(facts).map(([label, value]) => ({
    label,
    value: String(value),
    ...(label === ESTIMATED_COST_LABEL
      ? { note: estimatedCostNote("task") }
      : {}),
  }));

  return (
    <Page
      title="Details"
      subtitle={task.title}
      backLabel="Task"
      onBack={showDesk}
      footer={<Handoff task={task} />}
    >
      <Help>{Object.values(taskMeta(task)).join(" · ")}</Help>
      <Facts facts={rows.filter((row) => main.has(row.label))} />
      <Box flexDirection="column" gap="xs">
        <NavRow
          id="details-changes"
          icon="diff-search"
          label="Changes"
          subtitle={changes}
          onPress={() => showPage("changes")}
        />
        <NavRow
          id="details-worker"
          icon="agent"
          label="Worker settings"
          onPress={() => showPage("worker")}
        />
        {task.workspace_strategy === "worktree" && (
          <NavRow
            id="details-worktree"
            icon="code"
            label="Manage worktree"
            onPress={() => showPage("workspace")}
          />
        )}
      </Box>
      <Disclosure
        id="task-more"
        title="Task and session information"
        content={() => (
          <Facts facts={rows.filter((row) => !main.has(row.label))} />
        )}
      />
    </Page>
  );
}
