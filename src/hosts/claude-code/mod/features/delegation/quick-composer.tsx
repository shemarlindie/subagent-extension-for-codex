import { titleCase } from "../../../../../core/shared/text.ts";
import type { NewTaskState } from "../../../../../panel/app/state/types.ts";
import { readFailure } from "../../../../../panel/features/delegation/delegate-reads.ts";
import {
  taskWorkerStatus,
  workerProfiles,
} from "../../../../../panel/features/delegation/delegation.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Select, Text } from "../../ui/elements.ts";
import { Failure } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { view } from "../../ui/view.ts";
import { AttachButton, DraftFiles } from "../attachments/draft-files.tsx";
import type { NewTaskDraft } from "./new-task-draft.ts";

type QuickComposerProps = {
  /** Starts the IDs of the field and its buttons. */
  id: string;
  newTask: NewTaskState;
  draft: NewTaskDraft;
  placeholder: string;
  rows: number;
  autoFocus?: true;
  /** Reads the failed options again. */
  onRetry: () => unknown;
};

/** The worker profile, as a compact menu once the options have loaded. */
function ProfileSelect({ id, newTask, draft }: QuickComposerProps) {
  const { state } = view();
  const { profile } = draft.values;
  const profiles = workerProfiles(state.workers);
  const { settings, workers } = newTask.statuses;
  const ready = settings === "ready" && workers === "ready";

  if (!ready || state.busy || profiles.length < 2) {
    return profile ? <Text dimColor>{titleCase(profile)}</Text> : null;
  }

  return (
    <Select
      key={`${id}-profile`}
      value={profile}
      options={profiles.map((value) => ({ value, label: titleCase(value) }))}
      onSelect={draft.chooseProfile}
    />
  );
}

/**
 * The first message with its files, profile and Start, sent with Enter. The
 * New task page and the task list's quick start share it and its draft.
 */
export function QuickComposer(props: QuickComposerProps) {
  const { state } = view();
  const { id, newTask, draft, placeholder, rows, autoFocus, onRetry } = props;
  const { values, worker, feedback } = draft;
  const { info } = taskWorkerStatus(state.workers, worker);
  const { statuses, errors } = newTask;

  return (
    <Box flexDirection="column" gap="xs">
      <Field
        id={`${id}-message`}
        placeholder={placeholder}
        rows={rows}
        value={values.description}
        {...(autoFocus ? { autoFocus } : {})}
        onInput={(description) => draft.update({ description })}
        onSubmit={() => draft.start()}
      />
      <DraftFiles scope="newTask" id={draft.id} />
      <Box columnGap="xs" alignItems="center">
        <AttachButton scope="newTask" id={draft.id} />
        <Box flexGrow={1} flexShrink={1}>
          <ProfileSelect {...props} />
        </Box>
        <Action
          id={`${id}-start`}
          label={state.busy ? "Starting…" : "Start task"}
          primary
          disabled={!draft.canStart || !values.description.trim()}
          onPress={() => draft.start()}
        />
      </Box>
      {info?.readiness?.ready === false ? (
        <Failure>{info.readiness.message}</Failure>
      ) : (
        feedback.error && <Failure>{feedback.error}</Failure>
      )}
      {Object.values(statuses).includes("error") && (
        <Box columnGap="sm" alignItems="center">
          <Failure>{readFailure(errors)}</Failure>
          <Action id={`${id}-retry`} label="Retry loading" onPress={onRetry} />
        </Box>
      )}
    </Box>
  );
}
