import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { Activity } from "../activity/activity.tsx";
import { Changes } from "../changes/changes.tsx";
import { Worktree } from "../changes/worktree-actions.tsx";
import { ChildrenPage } from "../chat/child-agents.tsx";
import { Conversation } from "../chat/conversation.tsx";
import { RequestPage } from "../chat/pending-input.tsx";
import { FullPlan } from "../chat/plan.tsx";
import { MessageQueue } from "../chat/queue.tsx";
import { RunSettings } from "../chat/run-settings.tsx";
import { Desk } from "./desk.tsx";
import { Details } from "./details.tsx";
import {
  showConversation,
  showDesk,
  showPage,
  taskPage,
} from "./navigation.ts";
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
    case "workspace":
      return <Worktree task={task} />;
    case "details":
      return <Details task={task} />;
    case "conversation":
      return <Conversation task={task} />;
    case "actions":
      return <TaskActions task={task} />;
    case "plan":
      return <FullPlan task={task} />;
    case "children":
      return <ChildrenPage task={task} />;
    case "request":
      return <RequestPage task={task} />;
    case "queue":
      return (
        <Page
          title="Queued messages"
          subtitle={task.title}
          backLabel="Task"
          onBack={showDesk}
          footer={
            <NavRow
              id="queue-history"
              icon="agent"
              label="Conversation"
              onPress={showConversation}
            />
          }
        >
          <MessageQueue task={task} />
        </Page>
      );
    case "worker":
      return (
        <Page
          title="Worker"
          subtitle={task.title}
          backLabel="Task"
          onBack={showDesk}
          footer={
            <NavRow
              id="worker-details"
              icon="info"
              label="Task details"
              onPress={() => showPage("details")}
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
