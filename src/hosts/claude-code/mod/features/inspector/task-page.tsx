import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { view } from "../../ui/view.ts";
import { Changes } from "../changes/changes.tsx";
import { Conversation } from "../chat/conversation.tsx";
import { FullPlan } from "../chat/plan.tsx";
import { PlanUsagePage } from "../providers/plan-usage-meter.tsx";
import { Desk } from "./desk.tsx";
import { Details } from "./details.tsx";
import { showDesk, taskPage } from "./navigation.ts";
import { PreviewPage } from "./preview-page.tsx";
import type { Preview } from "./preview.ts";
import { TaskActions } from "./task-actions.tsx";
import { WorkerPage } from "./worker-page.tsx";

/** The task's short overview and the pages it opens. */
export function TaskPage({ task }: { task: Task }) {
  const { local, state } = view();
  const item = local.get<Preview>("preview:inspect");
  if (item) return <PreviewPage task={task} item={item} />;

  switch (taskPage(state, local)) {
    case "changes":
      return <Changes task={task} />;
    case "usage":
      return <PlanUsagePage onBack={showDesk} />;
    case "details":
      return <Details task={task} />;
    case "conversation":
      return <Conversation task={task} />;
    case "actions":
      return <TaskActions task={task} />;
    case "plan":
      return <FullPlan task={task} />;
    case "worker":
      return <WorkerPage task={task} />;
    case "desk":
      return <Desk task={task} />;
  }
}
