import { inputPresentation } from "../../../../../core/shared/providers/input-presentation.ts";
import { pendingQuestions } from "../../../../../panel/app/state/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Notice } from "../../ui/notice.tsx";
import { completeForm, view } from "../../ui/view.ts";
import { ValueView } from "../files/value-view.tsx";
import { QuestionForm } from "./question-form.tsx";

const TOO_LARGE = {
  tone: "warning",
  heading: "This request is too large to display.",
  message: "Review it in the standalone console.",
} as const;

type Request = NonNullable<Task["pending_input"]>;

type PermissionRequestProps = { task: Task; request: Request };

/** What the worker wants to run, with the choice to allow it. */
function PermissionRequest({ task, request }: PermissionRequestProps) {
  const { controller, local, state } = view();
  const presentation = inputPresentation(request);
  const { description, ...fields } = presentation.input ?? request.input;
  const key = `permission:${request.id}`;
  const error = local.get<string>(`${key}:error`);
  const hasFields = Object.keys(fields).length > 0;

  const decide = async (approved: boolean) => {
    const failure = await controller.taskActions.decidePermission(
      task,
      approved,
      local.get(key, ""),
    );

    local.set(`${key}:error`, failure);
  };

  const message = [
    <Field
      id={key}
      placeholder="Message to worker (optional)"
      value={local.get(key, "")}
      rows={2}
      onInput={(value) => local.set(key, value)}
    />,
    error && <Failure>{error}</Failure>,
  ];

  const deny = (
    <Action
      id={`${key}-deny`}
      label="Deny"
      disabled={state.busy}
      onPress={() => decide(false)}
    />
  );

  // A user can decline a request even when the details do not fit.
  return (
    completeForm(() => (
      <Notice tone="plain" heading="Permission request" metadata={request.tool}>
        {request.presentation?.description &&
          request.presentation.description !== request.input.description && (
            <Text>{presentation.description}</Text>
          )}
        {presentation.formMessage && <Text>{presentation.formMessage}</Text>}
        {typeof description === "string" && <Text>{description}</Text>}
        {hasFields ? (
          <ValueView value={fields} />
        ) : (
          typeof description !== "string" && (
            <Help>No additional details provided.</Help>
          )
        )}
        {message}
        <Actions>
          {deny}
          <Action
            id={`${key}-allow`}
            label={presentation.approveLabel}
            primary
            disabled={state.busy}
            onPress={() => decide(true)}
          />
        </Actions>
      </Notice>
    )) ?? (
      <Notice {...TOO_LARGE} metadata={request.tool}>
        {message}
        <Actions>{deny}</Actions>
      </Notice>
    )
  );
}

/** The question or permission the worker waits on, at the end of Chat. */
export function PendingInput({ task }: { task: Task }) {
  const request = task.pending_input;
  if (!request) return null;

  const Form =
    request.kind === "question" && pendingQuestions(task).length
      ? QuestionForm
      : PermissionRequest;

  const form = completeForm(() => <Form task={task} request={request} />);
  if (form !== undefined) return form;

  return <Notice {...TOO_LARGE} />;
}
