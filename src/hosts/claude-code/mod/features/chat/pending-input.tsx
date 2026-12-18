import type { RenderChildren } from "claude-code";

import { inputPresentation } from "../../../../../core/shared/providers/input-presentation.ts";
import { pendingQuestions } from "../../../../../panel/app/state/selectors.ts";
import { providerName } from "../../../../../panel/features/providers/provider-name.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page, PageLinks } from "../../layout/page.tsx";
import type { Loaded } from "../../runtime/local-state.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Card } from "../../ui/card.tsx";
import { Dot } from "../../ui/dot.tsx";
import { Box, Markdown, Text } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Notice } from "../../ui/notice.tsx";
import { clip } from "../../ui/text.ts";
import { completeForm, view } from "../../ui/view.ts";
import { ValueView } from "../files/value-view.tsx";
import { fileUrl } from "../files/worker-markdown.tsx";
import {
  showConversation,
  showDesk,
  showPage,
} from "../inspector/navigation.ts";
import { currentTarget } from "./chat-timeline.ts";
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
  const { controller, host, local, state } = view();
  const presentation = inputPresentation(request);
  const { description, ...fields } = presentation.input ?? request.input;
  const key = `permission:${request.id}`;
  const error = local.get<string>(`${key}:error`);
  const hasFields = Object.keys(fields).length > 0;

  /** Decides the request. `saved` is the file of a request too large to display. */
  const decide = async (approved: boolean, saved?: string) => {
    const current = currentTarget(task);
    if (!current) return;

    const failure = await controller.taskActions.decidePermission(
      current,
      approved,
      local.get(`${key}:message`, ""),
    );

    if (failure) {
      local.set(`${key}:error`, failure);
    } else {
      local.clear(`${key}:`);
      if (saved) host.removeFile(saved).catch(() => undefined);
    }
  };

  const message = [
    <Field
      id={key}
      placeholder="Message to worker (optional)"
      value={local.get(`${key}:message`, "")}
      rows={2}
      onInput={(value) => local.hold(`${key}:message`, value)}
    />,
    error && <Failure>{error}</Failure>,
  ];

  // A user can decline a request even when its file could not be saved.
  const deny = (file?: Loaded<string>) => (
    <Action
      id={`${key}-deny`}
      label="Deny"
      disabled={state.busy || !state.connected}
      onPress={() => decide(false, file?.value)}
    />
  );

  const allow = (file?: Loaded<string>) => (
    <Action
      id={`${key}-allow`}
      label={presentation.approveLabel}
      primary
      disabled={state.busy || !state.connected || (file && !file.value)}
      onPress={() => decide(true, file?.value)}
    />
  );

  const form = completeForm(() => (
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
        {deny()}
        {allow()}
      </Actions>
    </Notice>
  ));

  if (form !== undefined) return form;

  // Approval waits until the full request is in a file the user can open.
  const file = local.load(`request-file:${request.id}`, () =>
    host.writeDataFile(
      `requests/${request.id.replace(/[^\w.-]/g, "_")}.json`,
      JSON.stringify({ tool: request.tool, input: request.input }, null, 2),
    ),
  );

  return (
    <Notice tone="warning" heading={TOO_LARGE.heading} metadata={request.tool}>
      {file.loading && <Loading />}
      {file.value && (
        <Markdown
          text={`Review the [full request](${fileUrl(file.value)}) before you choose.`}
        />
      )}
      {file.error && <Failure>{file.error}</Failure>}
      {message}
      <Actions>
        {deny(file)}
        {allow(file)}
      </Actions>
    </Notice>
  );
}

/** Never offer approval or submission with an incomplete drawing. */
function PendingInput({ task, request }: RequestProps) {
  if (request.kind === "question" && !pendingQuestions(task).length) {
    return (
      <Notice
        tone="warning"
        message="This request has no answer choices. Review it in the standalone console or stop the turn from the task."
      />
    );
  }

  const Form = request.kind === "question" ? QuestionForm : PermissionRequest;

  const form = completeForm(() => <Form task={task} request={request} />);
  if (form !== undefined) return form;

  return <Notice {...TOO_LARGE} />;
}

type DecisionCardProps = {
  question: string;
  detail?: string;
  optional?: boolean;
  children?: RenderChildren;
};

/** Lead the desk with a decision. Only blocking requests get the attention dot. */
export function DecisionCard({
  question,
  detail,
  optional,
  children,
}: DecisionCardProps) {
  return (
    <Card appearance="outline">
      <Box alignItems="center" columnGap={1}>
        {!optional && <Dot tone="attention" />}
        <Text weight="semibold">{optional ? "Follow-up" : "Input needed"}</Text>
        <Box flexGrow={1} />
        {detail && <Help>{detail}</Help>}
      </Box>
      <Text>{question}</Text>
      {children && <Actions>{children}</Actions>}
    </Card>
  );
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

  const detail = first
    ? `${questions.length} question${questions.length === 1 ? "" : "s"}`
    : request.tool;

  return (
    <DecisionCard question={clip(text, 140)} detail={detail}>
      <Action
        id="review-request"
        primary
        label={first ? "Answer questions" : "Review permission"}
        onPress={() => showPage("request")}
      />
    </DecisionCard>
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
  view().form = "request";

  return (
    <Page
      title={task.title}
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
        <PageLinks>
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
        </PageLinks>
      }
    >
      <Box flexDirection="column" gap="xs">
        <Text weight="medium">
          {providerName(task.provider, view().state.workers)}
        </Text>
        <Help>{task.repository}</Help>
        {task.workspace && task.workspace !== task.repository && (
          <Help>{task.workspace}</Help>
        )}
        {(task.branch || task.checkout_branch) && (
          <Help>{task.branch ?? task.checkout_branch}</Help>
        )}
      </Box>
      <PendingInput task={task} request={request} />
    </Page>
  );
}
