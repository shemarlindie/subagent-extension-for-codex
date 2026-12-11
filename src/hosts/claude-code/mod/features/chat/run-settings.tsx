import { promptCacheLeft } from "../../../../../core/shared/providers/prompt-cache.ts";
import { formatCount, titleCase } from "../../../../../core/shared/text.ts";
import { contextUsage } from "../../../../../panel/features/tasks/chat/composer/context-usage.ts";
import {
  cacheTimeLeft,
  PROMPT_CACHE_HELP,
  promptCacheText,
} from "../../../../../panel/features/tasks/chat/composer/prompt-cache-text.ts";
import {
  effectiveRunSettings,
  latestSettingLimits,
  runSettings,
} from "../../../../../panel/features/tasks/chat/composer/run-settings.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Disclosure } from "../../ui/disclosure.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { view } from "../../ui/view.ts";
import { projectWorkers } from "../delegation/project-workers.ts";

/** The task's model, reasoning and permissions, with what each one means. */
export function RunSettings({ task }: { task: Task }) {
  const { state } = view();

  const limits = latestSettingLimits(
    state.chat?.task === task.id ? state.chat.items : undefined,
  );

  const { workers } = projectWorkers(undefined, state.workers);
  const worker = workers.find(({ provider }) => provider === task.provider);

  const settings = runSettings(
    task,
    worker,
    effectiveRunSettings(task),
    limits,
  );

  const usage = contextUsage(task);
  const cache = promptCacheLeft(task, Date.now());
  const cacheText = cache && promptCacheText(cache);

  const summary = [
    titleCase(task.worker_profile),
    ...settings.map(({ compact, label }) => compact ?? label),
    ...(usage ? [`${Math.round(usage.share * 100)}% context`] : []),
    ...(cache?.state === "warm" ? [`cache ${cacheTimeLeft(cache.ms)}`] : []),
  ];

  return (
    <Disclosure
      id={`run:${task.id}`}
      title={summary.join(" · ")}
      content={() => (
        <Box flexDirection="column">
          <Text dimColor>Worker profile: {titleCase(task.worker_profile)}</Text>
          {settings.map(({ name, label, requested, reason }) => (
            <Text dimColor>
              {name}: {label}
              {requested ? ` (requested ${requested})` : ""}
              {reason ? `. ${reason}` : ""}
            </Text>
          ))}
          {usage && (
            <Text
              {...(usage.warning ? { color: "warning" } : { dimColor: true })}
            >
              {usage.status}. {usage.note}
            </Text>
          )}
          {usage?.categories.map(({ name, tokens }) => (
            <Text dimColor>
              {"  "}
              {name}: {formatCount(tokens)}
            </Text>
          ))}
          {cacheText && (
            <Text dimColor>
              {cacheText.status}. {cacheText.note} {PROMPT_CACHE_HELP}
            </Text>
          )}
        </Box>
      )}
    />
  );
}
