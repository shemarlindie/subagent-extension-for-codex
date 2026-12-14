import { promptCacheLeft } from "../../../../../core/shared/providers/prompt-cache.ts";
import { formatCount, titleCase } from "../../../../../core/shared/text.ts";
import { contextUsage } from "../../../../../panel/features/tasks/chat/composer/context-usage.ts";
import {
  PROMPT_CACHE_HELP,
  promptCacheText,
} from "../../../../../panel/features/tasks/chat/composer/prompt-cache-text.ts";
import {
  effectiveRunSettings,
  latestSettingLimits,
  runSettings,
} from "../../../../../panel/features/tasks/chat/composer/run-settings.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Facts, type Fact } from "../../ui/facts.tsx";
import { redrawAt, view } from "../../ui/view.ts";
import { projectWorkers } from "../delegation/project-workers.ts";

/** The task's model, reasoning and permissions, with what each one means. */
export function RunSettings({ task }: { task: Task }) {
  const { state } = view();

  const limits = latestSettingLimits(
    state.chat?.task === task.id ? state.chat.items : undefined,
  );

  const { workers } = projectWorkers();
  const worker = workers.find(({ provider }) => provider === task.provider);

  const settings = runSettings(
    task,
    worker,
    effectiveRunSettings(task),
    limits,
  );

  const usage = contextUsage(task);
  const now = Date.now();
  const cache = promptCacheLeft(task, now);
  const cacheText = cache && promptCacheText(cache);

  const facts: Fact[] = [
    { label: "Profile", value: titleCase(task.worker_profile) },
    ...settings.map(({ name, label, requested, reason }) => ({
      label: name,
      value: `${label}${requested ? ` (requested ${requested})` : ""}`,
      note: reason,
    })),
  ];

  if (usage) {
    facts.push({
      label: "Context",
      value: usage.status,
      note: usage.note,
      warning: usage.warning,
    });

    for (const { name, tokens } of usage.categories) {
      facts.push({ label: name, value: formatCount(tokens) });
    }
  }

  // The label rounds down to whole minutes remaining until expiry.
  if (cache?.state === "warm") redrawAt(now + (cache.ms % 60_000) + 1);

  if (cacheText) {
    facts.push({
      label: "Cache",
      value: cacheText.status,
      note: `${cacheText.note} ${PROMPT_CACHE_HELP}`,
    });
  }

  return <Facts facts={facts} />;
}
