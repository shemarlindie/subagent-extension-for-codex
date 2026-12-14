import type { TrustPrompt } from "../../../../../core/shared/projects/folder-trust.ts";
import { titleCase } from "../../../../../core/shared/text.ts";
import { workerProfiles } from "../../../../../panel/features/delegation/delegation.ts";
import {
  resolvedOptions,
  settingsSummary,
} from "../../../../../panel/features/delegation/new-task/options/resolved-options.ts";
import { Box, Select, Text } from "../../ui/elements.ts";
import { Field } from "../../ui/field.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { view } from "../../ui/view.ts";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import type { DelegateFieldProps } from "./delegate-form.tsx";
import { TrustNotice } from "./folder-trust-review.tsx";
import { limitsSummary, workspaceSummary } from "./task-summary.ts";

type ReviewStepProps = DelegateFieldProps & {
  /** The folder trust the last start asked for. */
  prompt: TrustPrompt | undefined;
  go: (step: "setup" | "permissions" | "limits" | "trust") => void;
};

/** The choices so far, each opening its step, then the task and its files. */
export function ReviewStep({ dialog, draft, prompt, go }: ReviewStepProps) {
  const { state } = view();
  const { filesId, values, worker, project, permission, update } = draft;
  const workspace = workspaceSummary(values);
  const profiles = workerProfiles(state.workers);

  const ready =
    dialog.statuses.workers === "ready" && dialog.statuses.settings === "ready";

  const settings = settingsSummary(
    resolvedOptions(dialog, project.workers, worker, values.model),
    project.workers,
    permission,
    [values.model, values.reasoning_effort, permission.value],
  );

  return (
    <Box flexDirection="column" gap="lg">
      <Box flexDirection="column" gap="xs">
        <NavRow
          id="delegate-review-workspace"
          icon="code"
          label={workspace.label}
          {...(workspace.subtitle ? { subtitle: workspace.subtitle } : {})}
          detail="Workspace"
          onPress={() => go("setup")}
        />
        <NavRow
          id="delegate-review-worker"
          icon="agent"
          label={ready ? settings.model : "Loading settings…"}
          {...(ready && settings.details ? { subtitle: settings.details } : {})}
          detail="Permissions"
          onPress={() => go("permissions")}
        />
        <NavRow
          id="delegate-review-limits"
          label="Limits"
          detail={limitsSummary(values)}
          onPress={() => go("limits")}
        />
      </Box>
      <Box flexDirection="column" gap="xs">
        <Text dimColor size="footnote">
          Task
        </Text>
        <Field
          id="delegate-description"
          placeholder="Review the authentication boundary. Cite findings with file paths and suggest next steps."
          rows={5}
          autoFocus
          value={values.description}
          onInput={(description) => update({ description })}
        />
        <DraftFiles scope="delegate" id={filesId} />
        <Box columnGap="xs" alignItems="center">
          <AttachButton scope="delegate" id={filesId} />
          {ready && profiles.length > 1 && (
            <Select
              key="delegate-review-profile"
              value={values.profile}
              options={profiles.map((profile) => ({
                value: profile,
                label: titleCase(profile),
              }))}
              onSelect={(profile) => update({ profile })}
            />
          )}
        </Box>
      </Box>
      {prompt && <TrustNotice prompt={prompt} onReview={() => go("trust")} />}
    </Box>
  );
}
