import { inputPresentation } from "../../../../../core/shared/providers/input-presentation.ts";
import { pendingQuestions } from "../../../../../panel/app/state/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Card } from "../../ui/card.tsx";
import { Dot } from "../../ui/dot.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Notice } from "../../ui/notice.tsx";
import { clip } from "../../ui/text.ts";
import { completeForm, isShort, view } from "../../ui/view.ts";
import { ValueView } from "../files/value-view.tsx";
import {
  showConversation,
  showDesk,
  showPage,
} from "../inspector/navigation.ts";
import { chatTimeline } from "./chat-timeline.ts";
import { LatestUpdate } from "./latest-update.tsx";
import { QuestionForm } from "./question-form.tsx";

const TOO_LARGE = {
  tone: "warning",
  heading: "This request is too large to display.",
  message: "Review it in the standalone console.",
} as const;

type Request = NonNullable<Task["pending_input"]>;

type RequestProps = { task: Task; request: Request };

/** What the worker wants to run, with the choice to allow it. */
function PermissionRequest({ task, request }: RequestProps) {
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

/** Never offer approval or submission with an incomplete drawing. */
function PendingInput({ task, request }: RequestProps) {
  const Form =
    request.kind === "question" && pendingQuestions(task).length
      ? QuestionForm
      : PermissionRequest;

  const form = completeForm(() => <Form task={task} request={request} />);
  if (form !== undefined) return form;

  return <Notice {...TOO_LARGE} />;
}

/** Show enough context to choose a request without accepting it here. */
export function RequestCard({ task }: { task: Task }) {
  const request = task.pending_input;
  if (!request) return null;
  const questions = pendingQuestions(task);
  const first = questions[0];

  const text =
    first?.question ??
    (typeof request.input.description === "string"
      ? request.input.description
      : inputPresentation(request).description);

  return (
    <Card appearance="outline">
      <Box alignItems="center" columnGap={1}>
        <Dot tone="attention" still />
        <Text weight="semibold">Input needed</Text>
        <Box flexGrow={1} />
        <Help>
          {first
            ? `${questions.length} question${questions.length === 1 ? "" : "s"}`
            : request.tool}
        </Help>
      </Box>
      <Text>{clip(text, 140)}</Text>
      <Actions>
        <Action
          id="review-request"
          primary
          label={first ? "Answer questions" : "Review permission"}
          onPress={() => showPage("request")}
        />
      </Actions>
    </Card>
  );
}

/** Keep the next decision nearby while the worker continues. */
export function RequestResult({ task }: { task: Task }) {
  const { controller, state, local } = view();
  const request = local.get<string>("preview:request");
  if (!request) return null;

  const next = state.tasks.find(
    (other) => other.id !== task.id && other.pending_input,
  );

  return (
    <Box alignItems="center" justifyContent="space-between" flexWrap="wrap">
      <Text weight="medium">
        {request === local.get("preview:answered")
          ? "Answers sent"
          : "This request is no longer pending."}
      </Text>
      {next && (
        <Action
          id="next-request"
          label="Next request"
          onPress={() => {
            const selected = controller.selection.select(next.id);
            showPage("request");

            return selected;
          }}
        />
      )}
    </Box>
  );
}

/** Keep a decision on a page of its own, with the conversation a step away. */
export function RequestPage({ task }: { task: Task }) {
  const { controller } = view();
  const request = task.pending_input;
  if (!request) return null;

  return (
    <Page
      title={request.kind === "question" ? "Input needed" : task.title}
      backLabel="Task"
      onBack={showDesk}
      actions={
        <Action
          id="input-context"
          label="Context"
          quiet
          onPress={showConversation}
        />
      }
      footer={
        <Box justifyContent="space-between">
          <Action
            id="input-task"
            label="Back to task"
            icon="back"
            quiet
            onPress={showDesk}
          />
          <Action
            id="input-later"
            label="Tasks"
            quiet
            onPress={() => controller.selection.showList()}
          />
        </Box>
      }
    >
      <Box flexDirection="column" gap="md">
        {request.kind === "question" && !isShort() && (
          <LatestUpdate
            task={task}
            timeline={chatTimeline(task)}
            short={false}
          />
        )}
        <PendingInput task={task} request={request} />
      </Box>
    </Page>
  );
}
