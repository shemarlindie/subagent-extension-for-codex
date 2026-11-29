import type { Task } from "../../../src/core/shared/tasks/model.ts";
import {
  at,
  settingOptions,
  taskBase,
  timestamps,
} from "./scenario-context.ts";
import { begin, Timeline } from "./timeline.ts";

// Records are set relative to when the fixtures load, so each reload restarts them.
const loaded = Date.now();
const ago = (ms: number) => new Date(loaded - ms).toISOString();

const countdownReply = "Listed the three retry paths in the upload client.";

// Counts down from 2m 30s, through the warning under 2 minutes, to expired.
const countdownTask = new Timeline("preview-cache-countdown", at(150), 2600);
begin(countdownTask, ["Grep", "Read"]);
countdownTask.say(countdownReply);

countdownTask.finish(countdownReply, 1, {
  duration_ms: 18000,
  total_cost_usd: 0.04,
});

export const promptCacheTimelines = [countdownTask];

export const promptCacheTasks: Task[] = [
  {
    ...taskBase,
    id: "preview-cache-countdown",
    title: "Map the upload retry paths",
    description: "Find every place the upload client retries a request.",
    status: "completed",
    provider_options: {
      claude: {
        ...settingOptions().claude,
        prompt_cache: { requested_at: ago(150_000), ttl: "5m" },
        context_usage: {
          total_tokens: 101_400,
          window_tokens: 400_000,
          auto_compact_tokens: 367_000,
          categories: [
            { name: "System prompt", tokens: 11_900 },
            { name: "System tools", tokens: 14_000 },
            { name: "Skills", tokens: 6_200 },
            { name: "Memory files", tokens: 500 },
            { name: "Messages", tokens: 68_800 },
          ],
        },
      },
    },
    runtime_ms: 18000,
    cost_usd: 0.04,
    ...timestamps(150, 2),
  },
];
