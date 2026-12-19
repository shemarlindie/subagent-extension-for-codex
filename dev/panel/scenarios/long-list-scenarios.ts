import type { Task } from "../../../src/core/shared/tasks/model.ts";
import { previewTasks } from "./fixtures.ts";
import { livePreview } from "./live-preview.ts";
import { PREVIEW_THREAD, taskBase, timestamps } from "./scenario-context.ts";
import type { PreviewOptions } from "./tools.ts";

const HISTORY_PROJECT = "/demo/history";

// Failed tasks always list, unlike read completed ones.
const historyTasks: Task[] = Array.from(
  { length: 3000 },
  (_, index) =>
    ({
      ...taskBase,
      id: `preview-history-${index + 1}`,
      title: `Retry the nightly import ${index + 1}`,
      description: `Retry the nightly import ${index + 1}`,
      repository: HISTORY_PROJECT,
      conversation_id: PREVIEW_THREAD,
      status: "failed",
      error: "The import timed out.",
      runtime_ms: 60000,
      ...timestamps(-index, 1),
    }) satisfies Task,
);

const withHistory = [...previewTasks, ...historyTasks];

/**
 * Adds 3,000 failed tasks in a `/demo/history` project, which the dev host
 * does with `tasks=long`, so the task list renders only the rows near view.
 */
export const withLongList = (options: PreviewOptions): PreviewOptions => ({
  ...options,
  data: { ...(options.data ?? livePreview()), tasks: withHistory },
  addedProjects: [
    ...(options.addedProjects ?? []),
    HISTORY_PROJECT,
    ...Array.from({ length: 12 }, (_, i) => `/demo/retired/project-${i + 1}`),
  ],
});
