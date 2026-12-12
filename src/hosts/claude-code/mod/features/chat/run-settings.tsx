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
import { Facts } from "../../ui/facts.tsx";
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

  const facts = [
    { label: "Profile", value: titleCase(task.worker_profile) },
    ...settings.map(({ name, label, requested, reason }) => ({
      label: name,
      value: `${label}${requested ? ` (requested ${requested})` : ""}`,
      note: reason,
    })),
    ...(usage
      ? [
          {
            label: "Context",
            value: usage.status,
            note: usage.note,
            warning: usage.warning,
          },
        ]
      : []),
    ...(usage?.categories ?? []).map(({ name, tokens }) => ({
      label: name,
      value: formatCount(tokens),
    })),
    ...(cacheText
      ? [
          {
            label: "Cache",
            value: cacheText.status,
            note: `${cacheText.note} ${PROMPT_CACHE_HELP}`,
          },
        ]
      : []),
  ];

  return (
    <Disclosure
      id={`run:${task.id}`}
      title={summary.join(" · ")}
      quiet
      content={() => <Facts facts={facts} />}
    />
  );
}
