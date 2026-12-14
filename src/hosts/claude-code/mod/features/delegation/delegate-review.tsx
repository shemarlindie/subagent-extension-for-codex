import type { TrustPrompt } from "../../../../../core/shared/projects/folder-trust.ts";
import { resolvedOptions } from "../../../../../panel/features/delegation/new-task/options/resolved-options.ts";
import { Box, Select } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { NavRow } from "../../ui/nav-row.tsx";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import type { DelegateFieldProps } from "./delegate-form.tsx";
import { TrustNotice } from "./folder-trust-review.tsx";
import {
  limitsSummary,
  workerSummary,
  workspaceSummary,
} from "./task-summary.ts";

type ReviewStepProps = DelegateFieldProps & {
  /** The folder trust the last start asked for. */
  prompt: TrustPrompt | undefined;
  go: (step: "setup" | "permissions" | "limits" | "trust") => void;
};

/** The choices so far, each opening its step, then the task and its files. */
export function ReviewStep({ dialog, draft, prompt, go }: ReviewStepProps) {
  const { filesId, values, worker, project, profiles, update } = draft;

  const options = profiles.ready
    ? resolvedOptions(dialog, project.workers, worker, values.model)
    : undefined;

  return (
    <Box flexDirection="column" gap="md">
      <Box flexDirection="column">
        <NavRow
          id="delegate-review-workspace"
          icon="code"
          {...workspaceSummary(values)}
          detail="Workspace"
          onPress={() => go("setup")}
        />
        <NavRow
          id="delegate-review-worker"
          icon="agent"
          {...workerSummary(draft, options)}
          detail="Permissions"
          onPress={() => go("permissions")}
        />
        <NavRow
          id="delegate-review-limits"
          icon="timer"
          label="Limits"
          detail={limitsSummary(values)}
          onPress={() => go("limits")}
        />
      </Box>
      <Box flexDirection="column" gap="xs">
        <Help>Task</Help>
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
          {profiles.ready && profiles.options.length > 1 && (
            <Select
              key="delegate-review-profile"
              value={values.profile}
              options={profiles.options}
              onSelect={(profile) => update({ profile })}
            />
          )}
        </Box>
      </Box>
      {prompt && <TrustNotice prompt={prompt} onReview={() => go("trust")} />}
    </Box>
  );
}
