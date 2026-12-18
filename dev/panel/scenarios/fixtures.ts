// Public registry for synthetic and recorded panel preview scenarios.
import { decodedEvent } from "../../../src/core/shared/events/decode.ts";
import type { Event } from "../../../src/core/shared/events/types.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import recordedCodexShell from "../recorded/codex-shell.json";
import recordedCompact from "../recorded/compact.json";
import recordedDevPlugin from "../recorded/dev-plugin.json";
import recordedMcp from "../recorded/mcp.json";
import recordedResume from "../recorded/resume.json";
import recordedSteer from "../recorded/steer.json";
import recordedStream from "../recorded/stream.json";
import type { RecordedFixture } from "../recording/recording.ts";
import { activityTasks, activityTimelines } from "./activity-scenarios.ts";
import { attachmentTask, attachmentTimeline } from "./attachment-scenarios.ts";
import { claudeChildren, claudeChildrenTask } from "./claude-children.ts";
import { childPlan, childPlanTask } from "./codex-child-plan.ts";
import { codexReporting, codexReportingTask } from "./codex-reporting.ts";
import {
  contextUsageTasks,
  contextUsageTimelines,
} from "./context-usage-scenarios.ts";
import {
  conversationTasks,
  conversationTimelines,
} from "./conversation-scenarios.ts";
import { editLogTask, editLogTimeline } from "./edit-log-scenarios.ts";
import { inputTasks, inputTimelines } from "./input-scenarios.ts";
import { lifecycleTasks, lifecycleTimelines } from "./lifecycle-scenarios.ts";
import {
  liveConversationEvents,
  liveConversationTask,
} from "./live-conversation.ts";
import {
  liveTasks,
  liveTimelines,
  statusTasks,
  statusTimelines,
} from "./live-scenarios.ts";
import {
  managedPolicyTasks,
  managedPolicyTimelines,
} from "./managed-policy-scenarios.ts";
import { planTasks, planTimelines } from "./plan-scenarios.ts";
import { projectTasks } from "./project-scenarios.ts";
import {
  promptCacheTasks,
  promptCacheTimelines,
} from "./prompt-cache-scenarios.ts";
import {
  crashedWorktree,
  crashedWorktreeTask,
  uncertainDeliveryTask,
} from "./recovery-scenarios.ts";
import {
  viewedImageTasks,
  viewedImageTimelines,
} from "./viewed-image-scenarios.ts";
import { visualTasks, visualTimelines } from "./visual-scenarios.ts";
import { wrapUpTasks, wrapUpTimelines } from "./wrap-up-scenarios.ts";

export { previewStreamingDrafts } from "./live-scenarios.ts";
export { PREVIEW_THREAD } from "./scenario-context.ts";

/** Runs exported with fixture:record. */
const recordedFixtures = [
  recordedCodexShell,
  recordedSteer,
  recordedStream,
  recordedResume,
  recordedMcp,
  recordedDevPlugin,
  recordedCompact,
] as unknown as RecordedFixture[];

/** The fixture an id names. A missing one is a typo in the lists below. */
function byId<T>(map: Map<string, T>, id: string) {
  const fixture = map.get(id);
  if (!fixture) throw new Error(`No preview fixture has the id ${id}.`);

  return fixture;
}

const tasksById = new Map(
  [
    ...activityTasks,
    ...lifecycleTasks,
    ...inputTasks,
    ...conversationTasks,
    ...liveTasks,
  ].map((task) => [task.id, task]),
);

export const previewTasks: Task[] = [
  "preview-audit",
  "preview-failed",
  "preview-question",
  "preview-stacked-questions",
  "preview-refactor",
  "preview-release",
  "preview-queued",
  "preview-starting",
  "preview-blocks",
  "preview-input",
  "preview-mcp-tool",
  "preview-claude-mcp-tool",
  "preview-edit-permission",
  "preview-oversized-permission",
  "preview-folder-trust",
  "preview-interrupted",
  "preview-signals",
  "preview-long",
  "preview-many-turns",
  "preview-build",
  "preview-profile",
  "preview-resumed",
  "preview-steering",
  "preview-paused",
  "preview-conversation",
  "preview-budget",
  "preview-runtime-budget",
  "preview-long-chat",
  "preview-live-streaming",
  "preview-live-fast-streaming",
]
  .map((id) => byId(tasksById, id))
  .concat(
    claudeChildrenTask,
    codexReportingTask,
    childPlanTask,
    uncertainDeliveryTask,
    crashedWorktreeTask,
    attachmentTask,
    editLogTask,
    liveConversationTask,
    statusTasks,
    recordedFixtures.map((recorded) => recorded.task),
    projectTasks,
    managedPolicyTasks,
    promptCacheTasks,
    contextUsageTasks,
    planTasks,
    visualTasks,
    viewedImageTasks,
    wrapUpTasks,
  );

const timelinesById = new Map(
  [
    ...activityTimelines,
    ...lifecycleTimelines,
    ...inputTimelines,
    ...conversationTimelines,
    ...liveTimelines,
    ...managedPolicyTimelines,
    ...promptCacheTimelines,
    ...contextUsageTimelines,
  ].map((timeline) => [timeline.taskId, timeline]),
);

export const previewEvents: Event[] = [
  ...claudeChildren.events,
  ...codexReporting.events,
  ...childPlan.events,
  ...attachmentTimeline.events,
  ...editLogTimeline.events,
  ...crashedWorktree.events,
  ...liveConversationEvents,
  ...[
    "preview-audit",
    "preview-failed",
    "preview-question",
    "preview-stacked-questions",
    "preview-refactor",
    "preview-release",
    "preview-blocks",
    "preview-signals",
    "preview-long",
    "preview-many-turns",
    "preview-interrupted",
    "preview-input",
    "preview-mcp-tool",
    "preview-claude-mcp-tool",
    "preview-build",
    "preview-profile",
    "preview-resumed",
    "preview-steering",
    "preview-paused",
    "preview-conversation",
    "preview-budget",
    "preview-runtime-budget",
    "preview-long-chat",
    "preview-live-streaming",
    "preview-live-fast-streaming",
    "preview-codex-limited-ask",
    "preview-policy-limited",
    "preview-policy-lowered",
    "preview-cache-countdown",
    "preview-context-full",
  ].flatMap((id) => byId(timelinesById, id).events),
  ...statusTimelines.flatMap((timeline) => timeline.events),
  ...planTimelines.flatMap((timeline) => timeline.events),
  ...visualTimelines.flatMap((timeline) => timeline.events),
  ...viewedImageTimelines.flatMap((timeline) => timeline.events),
  ...wrapUpTimelines.flatMap((timeline) => timeline.events),
  ...recordedFixtures.flatMap((recorded) => recorded.events),
].map(decodedEvent);
