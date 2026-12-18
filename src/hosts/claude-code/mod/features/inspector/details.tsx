import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import {
  ESTIMATED_COST_LABEL,
  taskFacts,
  taskMeta,
} from "../../../../../panel/features/tasks/inspector/task-facts.ts";
import { runtimeLive } from "../../../../../panel/features/tasks/list/duration.ts";
import { estimatedCostNote } from "../../../../../panel/features/tasks/shared/estimated-cost.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Facts } from "../../ui/facts.tsx";
import { Help } from "../../ui/feedback.tsx";
import { liveTime, view } from "../../ui/view.ts";
import { taskHeading } from "./navigation.ts";

/** The Details tab: what the task is, where it runs and what it used, with session information. */
export function Details({ task }: { task: Task }) {
  const { state } = view();

  const { Changes: _, ...facts } = taskFacts(
    task,
    runtimeLive(task) ? liveTime() : Date.now(),
    state.host,
  );

  facts.Worker = providerName(task.provider, state.workers);

  const main = new Set([
    "Workspace",
    "Launch branch",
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
    note:
      label === ESTIMATED_COST_LABEL ? estimatedCostNote("task") : undefined,
  }));

  return (
    <Page title="Details" {...taskHeading(task)}>
      <Help>{Object.values(taskMeta(task)).join(" · ")}</Help>
      <Facts facts={rows.filter((row) => main.has(row.label))} />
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
