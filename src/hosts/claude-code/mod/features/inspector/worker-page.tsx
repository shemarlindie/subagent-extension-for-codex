import { promptCacheLeft } from "../../../../../core/shared/providers/prompt-cache.ts";
import { slashCommand } from "../../../../../core/shared/tasks/conversation/commands.ts";
import { formatCount } from "../../../../../core/shared/text.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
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
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Card } from "../../ui/card.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Facts, type Fact } from "../../ui/facts.tsx";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Level } from "../../ui/level.tsx";
import { redrawAt, view } from "../../ui/view.ts";
import { chatTimeline } from "../chat/chat-timeline.ts";
import { compactState } from "./compact-state.ts";
import { taskHeading } from "./navigation.ts";

const COMPACT = "/compact";

/**
 * The task's model, reasoning and permissions, as the worker reports them.
 * Listed workers leave out their model catalogs, so a task that names a model
 * reads the catalog outside any project for its display name, as the Codex
 * panel's chat does.
 */
function taskSettings(task: Task) {
  const { controller, local, state } = view();
  const effective = effectiveRunSettings(task);

  const limits = latestSettingLimits(
    state.chat?.task === task.id ? state.chat.items : undefined,
  );

  if (effective.model ?? task.model) {
    local.load(`worker-catalog:${state.workersLoaded}`, () =>
      controller.projectWorkerReads.load(""),
    );
  }

  const worker = (state.projectWorkers[""] ?? state.workers).find(
    ({ provider }) => provider === task.provider,
  );

  return runSettings(task, worker, effective, limits);
}

/** How full the context window is, as a whole percentage. */
const contextPercent = (share: number) => `${Math.round(share * 100)}%`;

/** The desk's one-line worker summary, such as "Codex · GPT-5.5 · 62% context". */
export function workerSummary(task: Task) {
  const model = taskSettings(task).find(({ name }) => name === "Model");
  const usage = contextUsage(task);

  return [
    providerName(task.provider, view().state.workers),
    model?.compact,
    usage && `${contextPercent(usage.share)} context`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The worker, its settings and the prompt cache, with what each one means. */
function WorkerFacts({ task }: { task: Task }) {
  const now = Date.now();
  const cache = promptCacheLeft(task, now);
  const cacheText = cache && promptCacheText(cache);

  const facts: Fact[] = [
    {
      label: "Worker",
      value: providerName(task.provider, view().state.workers),
    },
    ...taskSettings(task).map(({ name, label, requested, reason }) => ({
      label: name,
      value: `${label}${requested ? ` (requested ${requested})` : ""}`,
      note: reason,
    })),
  ];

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

/** Where the latest `/compact` stands, once Chat reaches the latest turn. */
function compactTurn(task: Task) {
  const timeline = chatTimeline(task);
  if (!timeline || timeline.chat.newer) return undefined;

  return compactState(task, timeline.items);
}

type CompactActionProps = {
  task: Task;
  compact: ReturnType<typeof compactTurn>;
};

/**
 * Sends `/compact` as a steer, which waits for the current turn to end. It
 * reads Queued until its turn runs, then Compacting and Compacted until a
 * later message adds context to compact.
 */
function CompactAction({ task, compact }: CompactActionProps) {
  const { controller, local, state } = view();

  const queued = [...task.pending_steers, ...task.queue].some(
    ({ message }) => slashCommand(message) === "compact",
  );

  let label = compact?.label ?? "Compact";
  if (queued) label = "Queued";

  return (
    <Action
      id="worker-compact"
      label={label}
      disabled={queued || Boolean(compact) || state.busy || !state.connected}
      onPress={async () => {
        const failure = await controller.taskActions.sendMessage(
          task,
          COMPACT,
          "steer",
        );

        local.hold("preview:compact-error", failure);
      }}
    />
  );
}

/** How full the context window is, by category, with Compact. */
function ContextCard({ task }: { task: Task }) {
  const usage = contextUsage(task);
  const failure = view().local.get<string>("preview:compact-error");
  const compact = compactTurn(task);

  return (
    <Card appearance="outline">
      <Box flexDirection="column" gap="sm">
        {usage && (
          <Box flexDirection="column" gap="sm">
            <Level
              label="Context"
              value={usage.share}
              valueText={`${contextPercent(usage.share)} used`}
              warning={usage.warning}
            />
            <Box flexDirection="column">
              {usage.categories.map(({ name, tokens }) => (
                <Box justifyContent="space-between" columnGap="sm">
                  <Help>{name}</Help>
                  <Text size="footnote" dimColor tabular>
                    {formatCount(tokens)}
                  </Text>
                </Box>
              ))}
            </Box>
          </Box>
        )}
        <Box columnGap="sm" alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            <Help>
              {compact?.text ??
                usage?.note ??
                "Context use appears after the worker’s first response."}
            </Help>
          </Box>
          <CompactAction task={task} compact={compact} />
        </Box>
        {failure && <Failure>{failure}</Failure>}
      </Box>
    </Card>
  );
}

/** The worker running the task, its settings and its context window. */
export function WorkerPage({ task }: { task: Task }) {
  return (
    <Page title="Worker" {...taskHeading(task)}>
      <WorkerFacts task={task} />
      <ContextCard task={task} />
    </Page>
  );
}
