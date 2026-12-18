import { inputPresentation } from "../../../../../core/shared/providers/input-presentation.ts";
import { pendingQuestions } from "../../../../../panel/app/state/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import type { Loaded } from "../../runtime/local-state.ts";
import { ActionCard } from "../../ui/action-card.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Markdown, Text } from "../../ui/elements.ts";
import { Failure, Help, Loading } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Notice } from "../../ui/notice.tsx";
import { completeForm, view } from "../../ui/view.ts";
import { ValueView } from "../files/value-view.tsx";
import { fileUrl } from "../files/worker-markdown.tsx";
import { holdAnswer } from "./answered.ts";
import { currentTarget } from "./chat-timeline.ts";
import { QuestionForm } from "./question-form.tsx";

const TOO_LARGE = {
  tone: "warning",
  heading: "This request is too large to display.",
  message: "Review it in the standalone console.",
} as const;

type Request = NonNullable<Task["pending_input"]>;

type RequestProps = {
  task: Task;
  request: Request;
  /** Shows the card's own heading. Under a tab, the tab names the card. */
  titled: boolean;
};

/** What the worker wants to run, with the choice to allow it. */
function PermissionRequest({ task, request, titled }: RequestProps) {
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
      holdAnswer(request, approved ? "Approved" : "Denied");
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

  // Under a tab, the worker's own description leads the card.
  const lead =
    !titled && typeof description === "string" ? description : undefined;

  const form = completeForm(() => (
    <ActionCard
      blocking
      title={titled ? "Permission request" : undefined}
      lead={lead}
      detail={request.tool}
    >
      {request.presentation?.description &&
        request.presentation.description !== request.input.description && (
          <Text>{presentation.description}</Text>
        )}
      {presentation.formMessage && <Text>{presentation.formMessage}</Text>}
      {typeof description === "string" && !lead && <Text>{description}</Text>}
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
    </ActionCard>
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
    <ActionCard
      blocking
      warning
      {...(titled ? { title: TOO_LARGE.heading } : { lead: TOO_LARGE.heading })}
      detail={request.tool}
    >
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
    </ActionCard>
  );
}

/** The questions the worker asked, in a card. */
function QuestionCard({ task, request, titled }: RequestProps) {
  const count = pendingQuestions(task).length;

  return (
    <ActionCard
      blocking
      {...(titled && {
        title: "Input needed",
        detail: `${count} question${count === 1 ? "" : "s"}`,
      })}
    >
      <QuestionForm task={task} request={request} />
    </ActionCard>
  );
}

type RequestCardProps = { task: Task; titled: boolean };

/**
 * The pending request in full, so the user decides without leaving the desk.
 * Never offer approval or submission with an incomplete drawing.
 */
export function RequestCard({ task, titled }: RequestCardProps) {
  const request = task.pending_input;
  if (!request) return null;
  // Updates to other tasks leave the card and its drafts alone.
  view().form = "request";

  if (request.kind === "question" && !pendingQuestions(task).length) {
    return (
      <Notice
        tone="warning"
        message="This request has no answer choices. Review it in the standalone console or stop the turn from the task."
      />
    );
  }

  const Form = request.kind === "question" ? QuestionCard : PermissionRequest;

  const form = completeForm(() => (
    <Form task={task} request={request} titled={titled} />
  ));

  if (form !== undefined) return form;

  return <Notice {...TOO_LARGE} />;
}
