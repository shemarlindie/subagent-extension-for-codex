import { Fragment, useMemo } from "react";

import { titleCase, withFinalPeriod } from "../../../../../core/shared/text.ts";
import { useSnapshot } from "../../../../app/state/controller-context.tsx";
import type { Task } from "../../../../app/state/types.ts";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { TooltipWrapper } from "../../../../shared/components/tooltip.tsx";
import { useProjectWorkers } from "../../../delegation/use-project-workers.ts";
import { taskWorkerIconName } from "../../list/worker-profile-icons.ts";
import { ContextUsageMeter } from "./context-usage-meter.tsx";
import { PromptCacheTimer } from "./prompt-cache-timer.tsx";
import {
  effectiveRunSettings,
  latestSettingLimits,
  runSettings,
} from "./run-settings.ts";

type TaskRunSettingsProps = { task: Task };

/** Show the task settings beside the composer and explain overrides in the tooltip. */
export function TaskRunSettings({ task }: TaskRunSettingsProps) {
  const workers = useSnapshot((state) => state.workers);

  const items = useSnapshot((state) =>
    state.chat?.task === task.id ? state.chat.items : undefined,
  );

  const limits = useMemo(() => latestSettingLimits(items), [items]);
  const effective = effectiveRunSettings(task);
  const namedModel = effective.model ?? task.model;

  // The chat needs a display name, shared across chats outside any project.
  const catalog = useProjectWorkers(undefined, workers, !!namedModel);

  const worker = catalog.workers.find(
    (item) => item.provider === task.provider,
  );

  const profile = titleCase(task.worker_profile);
  const settings = runSettings(task, worker, effective, limits);

  const rows = [{ name: "Worker profile", label: profile }, ...settings];

  const overrides = settings.flatMap(({ name, requested, reason }) =>
    requested ? [{ name, label: requested, reason }] : [],
  );

  const overrideIntro =
    overrides.length === 1
      ? "The task couldn’t use this requested setting."
      : "The task couldn’t use these requested settings.";

  const description = [
    ...rows.map(({ name, label }) => `${name}: ${label}`),
    ...(overrides.length ? [overrideIntro] : []),
    ...overrides.flatMap(({ name, label, reason }) =>
      reason ? [`${name}: ${label}`, reason] : [`${name}: ${label}`],
    ),
  ]
    .map(withFinalPeriod)
    .join(" ");

  return (
    <ul className="task-run-settings" aria-label="Task settings">
      <PromptCacheTimer task={task} />
      <ContextUsageMeter task={task} />
      {/* One item, so the whole summary opens its tooltip. */}
      <TooltipWrapper
        label={description}
        content={
          <span className="run-setting-tooltip-rows task-run-tooltip">
            {rows.map(({ name, label }) => (
              <span key={name}>
                <span>{name}</span>
                <span>{label}</span>
              </span>
            ))}
            {overrides.length > 0 && (
              <span className="task-run-override-intro">{overrideIntro}</span>
            )}
            {overrides.map(({ name, label, reason }) => (
              <Fragment key={name}>
                <span>
                  <span>{name}</span>
                  <span>{label}</span>
                </span>
                {reason && <small>{reason}</small>}
              </Fragment>
            ))}
          </span>
        }
      >
        <li className="task-run-summary run-setting-trigger" tabIndex={0}>
          <span className="task-run-profile">
            <Icon name={taskWorkerIconName(task.worker_profile)} size={10} />
            <span className="visually-hidden">{profile}</span>
          </span>
          {settings.map(({ name, label, compact }) => (
            <span
              key={name}
              className="task-run-setting"
              data-compact={compact ? undefined : "hidden"}
            >
              {compact === label ? (
                label
              ) : (
                <>
                  <span className="visually-hidden">{label}</span>
                  {compact && (
                    <span
                      className="task-run-setting-compact"
                      aria-hidden="true"
                    >
                      {compact}
                    </span>
                  )}
                </>
              )}
            </span>
          ))}
        </li>
      </TooltipWrapper>
    </ul>
  );
}
