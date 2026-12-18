import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { Activity } from "../activity/activity.tsx";
import { Changes } from "../changes/changes.tsx";
import { Commands } from "../chat/commands.tsx";
import { Conversation } from "../chat/conversation.tsx";
import { RequestPage } from "../chat/pending-input.tsx";
import { FullPlan } from "../chat/plan.tsx";
import { MessageQueue } from "../chat/queue.tsx";
import { RunSettings } from "../chat/run-settings.tsx";
import { PlanUsagePage } from "../providers/plan-usage-meter.tsx";
import { Desk } from "./desk.tsx";
import { Details } from "./details.tsx";
import { showPage, taskHeading, taskLinks, taskPage } from "./navigation.ts";
import { PreviewPage } from "./preview-page.tsx";
import type { Preview } from "./preview.ts";
import { TaskActions } from "./task-actions.tsx";

/** The task's short overview and the pages it opens. */
export function TaskPage({ task }: { task: Task }) {
  const { local, state } = view();
  const item = local.get<Preview>("preview:inspect");
  if (item) return <PreviewPage task={task} item={item} />;

  switch (taskPage(state, local)) {
    case "activity":
      return <Activity task={task} />;
    case "changes":
      return <Changes task={task} />;
    case "commands":
      return <Commands task={task} />;
    case "usage":
      return <PlanUsagePage onBack={() => showPage("actions")} />;
    case "details":
      return <Details task={task} />;
    case "conversation":
      return <Conversation task={task} />;
    case "actions":
      return <TaskActions task={task} />;
    case "plan":
      return <FullPlan task={task} />;
    case "request":
      return <RequestPage task={task} />;
    case "queue":
      return (
        <Page
          title="Queued messages"
          {...taskHeading(task)}
          footer={<NavRow id="queue-history" {...taskLinks.conversation} />}
        >
          <MessageQueue task={task} />
        </Page>
      );
    case "worker":
      return (
        <Page
          title="Worker"
          {...taskHeading(task)}
          footer={
            <NavRow
              id="worker-details"
              {...taskLinks.details}
              label="Task details"
            />
          }
        >
          <RunSettings task={task} />
        </Page>
      );
    case "desk":
      return <Desk task={task} />;
  }
}
