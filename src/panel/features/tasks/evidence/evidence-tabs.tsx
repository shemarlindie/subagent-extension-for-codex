import { Tabs } from "@base-ui/react/tabs";
import { useMemo } from "react";

import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import { useSessionState } from "../../../app/state/session/use-session-state.ts";
import type { Tab, Task } from "../../../app/state/types.ts";
import { LoadingSwap } from "../../../shared/components/loading-skeleton/loading-swap.tsx";
import { TabList } from "../../../shared/components/tabs/tab-list.tsx";
import { useActiveTabInView } from "../../../shared/components/tabs/use-active-tab-in-view.ts";
import { ChangesPanel } from "../../changes/changes-panel.tsx";
import {
  FileCitationContext,
  FileLinkContext,
} from "../../file-preview/markdown/file-link-context.ts";
import { ActivitySkeleton } from "../activity/activity-skeleton.tsx";
import { turnStart } from "../activity/event-history.ts";
import { EventList } from "../activity/event-list.tsx";
import { TurnActivityBanner } from "../activity/turn-activity-banner.tsx";
import { ChatPanel } from "../chat/chat-panel.tsx";
import { messageAttachments } from "../chat/chat-state.ts";
import { TaskDetails } from "../inspector/task-details.tsx";
import {
  useHostFileOpener,
  useTaskFileOpener,
} from "../shared/use-task-file-opener.ts";
import { TabLabel } from "./tab-label.tsx";

type EvidenceTabsProps = { task?: Task; taskId: string };

/** Keeps one tab shell mounted while only its header or content changes with data. */
export function EvidenceTabs({ task, taskId }: EvidenceTabsProps) {
  const controller = useController();
  // Worker messages link files in the task workspace. Codex file citations can
  // name any path, which the host's viewer opens or declines.
  const openFile = useTaskFileOpener(taskId);
  const openCitation = useHostFileOpener();

  const {
    tab,
    changeCounts,
    activityFocus,
    events,
    droppedEvents,
    loadingTaskHistory,
    chat,
    host,
  } = useSnapshot([
    "tab",
    "changeCounts",
    "activityFocus",
    "events",
    "droppedEvents",
    "loadingTaskHistory",
    "chat",
    "host",
  ]);

  // Chat reads messages with their attachments, which Activity lists too.
  const attachments = useMemo(
    () => messageAttachments(chat, taskId),
    [chat, taskId],
  );

  const [reading] = useSessionState(
    "task",
    taskId,
    (state) => state.reading.activity,
  );

  const listRef = useActiveTabInView(tab);

  const counts =
    task && changeCounts?.task === task.id ? changeCounts : undefined;

  const focus =
    task && activityFocus?.task === task.id ? activityFocus : undefined;

  const range = focus?.range;

  // A turn the latest activity holds scrolls into view there; a turn read on
  // its own opens at its first row. Stable objects keep the list memoized.
  let focusEventId: number | undefined;

  if (focus && range) {
    if (range !== "loading") focusEventId = range.events[0]?.id;
  } else if (focus) {
    focusEventId = turnStart({ events, dropped: droppedEvents }, focus.turn);
  }

  const request = focus?.request;

  const activityLoading =
    !task ||
    (loadingTaskHistory === task.id &&
      !events.some((event) => event.task_id === task.id));

  const activityBusy = activityLoading || range === "loading";

  const rowFocus = useMemo(
    () =>
      focusEventId === undefined || request === undefined
        ? undefined
        : { eventId: focusEventId, request },
    [focusEventId, request],
  );

  // The focused turn's events, or a loading placeholder for them; without focus, the whole activity log.
  const renderActivityEvents = () => {
    if (!task) return null;

    if (!focus || !range) {
      if (activityLoading) return null;

      return (
        <EventList
          task={task}
          reading={reading}
          events={events}
          runtimeMs={task.runtime_ms}
          dropped={droppedEvents}
          attachments={attachments}
          preferences={host}
          active={tab === "activity"}
          running={task.status === "running" && !task.pending_input}
          focus={rowFocus}
        />
      );
    }

    if (range === "loading") {
      return (
        <EventList
          task={task}
          reading={reading}
          events={events}
          runtimeMs={task.runtime_ms}
          dropped={droppedEvents}
          attachments={attachments}
          preferences={host}
          active={false}
        />
      );
    }

    return (
      <EventList
        task={task}
        key={focus.request}
        turn={focus.turn}
        events={range.events}
        dropped={range.dropped}
        attachments={attachments}
        runtimeMs={task.runtime_ms}
        preferences={host}
        active={tab === "activity"}
        focus={rowFocus}
      />
    );
  };

  return (
    <FileCitationContext value={openCitation}>
      <Tabs.Root
        className="evidence"
        value={tab}
        onValueChange={(tab) => controller.selection.setTab(tab as Tab)}
      >
        <TabList ref={listRef} label="Task views">
          <Tabs.Tab value="chat" id="tab-chat">
            Chat
          </Tabs.Tab>
          <Tabs.Tab value="activity" id="tab-activity">
            Activity
          </Tabs.Tab>
          <Tabs.Tab value="changes" id="tab-changes">
            <TabLabel count={counts?.data?.files ?? 0}>Changes</TabLabel>
          </Tabs.Tab>
          <Tabs.Tab value="details" id="tab-details">
            Details
          </Tabs.Tab>
        </TabList>
        {/* Stays mounted so the reading position and draft survive tab switches. */}
        <Tabs.Panel
          value="chat"
          className="chat-panel"
          keepMounted
          aria-busy={!task || loadingTaskHistory === task.id || undefined}
        >
          <FileLinkContext value={openFile}>
            <ChatPanel task={task} taskId={taskId} />
          </FileLinkContext>
        </Tabs.Panel>
        <Tabs.Panel value="changes">
          <ChangesPanel task={task} taskId={taskId} />
        </Tabs.Panel>
        {/* Stays mounted so the reading position survives tab switches. */}
        <Tabs.Panel
          value="activity"
          className="activity-panel"
          keepMounted
          aria-busy={activityBusy || undefined}
        >
          <FileLinkContext value={openFile}>
            <div className="activity-content">
              {task && focus && range && (
                <TurnActivityBanner
                  turn={focus.turn}
                  loading={range === "loading"}
                  onShowLatest={() => controller.taskDetails.showLatest()}
                />
              )}
              <LoadingSwap
                loading={activityBusy}
                busy={false}
                skeleton={
                  <ActivitySkeleton
                    announce={!(focus && range === "loading")}
                  />
                }
              >
                {renderActivityEvents()}
              </LoadingSwap>
            </div>
          </FileLinkContext>
        </Tabs.Panel>
        <Tabs.Panel
          value="details"
          aria-busy={
            (!task && tab === "details") ||
            (task && !counts?.data && !counts?.error) ||
            undefined
          }
        >
          <TaskDetails task={task} counts={counts} preferences={host} />
        </Tabs.Panel>
      </Tabs.Root>
    </FileCitationContext>
  );
}
