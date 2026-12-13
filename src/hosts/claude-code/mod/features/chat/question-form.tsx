import { pendingQuestions } from "../../../../../panel/app/state/selectors.ts";
import type {
  Question,
  QuestionDraft,
  Task,
} from "../../../../../panel/app/state/types.ts";
import { questionAnswers } from "../../../../../panel/features/tasks/controls/question-answers.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field } from "../../ui/field.tsx";
import { Notice } from "../../ui/notice.tsx";
import { Option } from "../../ui/option.tsx";
import { Tabs } from "../../ui/tabs.tsx";
import {
  isTallTerminal,
  isTerminal,
  updateSession,
  view,
} from "../../ui/view.ts";

/** A change to one question's answer. It also takes back a skip. */
type Change = { preset?: string | string[]; custom?: string };

const emptyDraft = (questions: Question[]): QuestionDraft => ({
  values: {
    answers: Object.fromEntries(
      questions.map((question, index) => [
        index,
        question.multiSelect ? [] : "",
      ]),
    ),
    custom: {},
  },
  skipped: [],
  active: 0,
});

type ChoicesProps = {
  id: string;
  question: Question;
  preset: string | string[] | undefined;
  custom: string;
  onChange: (change: Change) => void;
  onSubmit: () => unknown;
};

/** A question's options, then a field for an answer of the user's own. */
function Choices({
  id,
  question,
  preset,
  custom,
  onChange,
  onSubmit,
}: ChoicesProps) {
  const options = question.options ?? [];
  const multiple = Boolean(question.multiSelect);
  const chosen = [preset ?? []].flat().filter(Boolean);

  const choose = (label: string) => {
    if (!multiple) return onChange({ preset: label, custom: "" });

    onChange({
      preset: chosen.includes(label)
        ? chosen.filter((item) => item !== label)
        : [...chosen, label],
    });
  };

  return (
    <Box flexDirection="column" gap={isTallTerminal() ? "md" : 0.4}>
      {options.map(({ label, description }, index) => (
        <Option
          id={`${id}-option-${index}`}
          label={label}
          help={description}
          checked={chosen.includes(label)}
          radio={!multiple}
          onPress={() => choose(label)}
        />
      ))}
      <Field
        id={`${id}-custom`}
        placeholder="Write your own answer"
        value={custom}
        rows={2}
        onInput={(value) =>
          onChange({
            custom: value,
            ...(value.trim() && !multiple ? { preset: "" } : {}),
          })
        }
        onSubmit={onSubmit}
      />
    </Box>
  );
}

type QuestionFormProps = {
  task: Task;
  request: NonNullable<Task["pending_input"]>;
};

/** The worker's questions, one at a time, with their answers kept until sent. */
export function QuestionForm({ task, request }: QuestionFormProps) {
  const { controller, local, state } = view();
  const { session } = controller;
  const questions = pendingQuestions(task);
  const errorKey = `question:${request.id}:error`;
  const error = local.get<string | undefined>(errorKey, undefined);

  // Read again in each handler, so quick presses build on one another.
  const current = () =>
    session.get("question", request.id).draft ?? emptyDraft(questions);

  const draft = current();
  const { active } = draft;
  const question = questions[active];
  if (!question) return null;
  const skipped = new Set(draft.skipped);
  const answers = questionAnswers(questions, skipped, draft.values);
  const unanswered = answers.findIndex(([, answer]) => !answer);
  const sending = active === questions.length - 1 || unanswered < 0;

  const save = (patch: Partial<QuestionDraft>) => {
    updateSession("question", request.id, {
      draft: { ...current(), ...patch },
    });
  };

  const show = (index: number) => {
    local.set(errorKey, undefined);
    save({ active: index });
  };

  const change = ({ preset, custom }: Change) => {
    const { values, skipped } = current();

    save({
      values: {
        answers:
          preset === undefined
            ? values.answers
            : { ...values.answers, [active]: preset },
        custom:
          custom === undefined
            ? values.custom
            : { ...values.custom, [active]: custom },
      },
      skipped: skipped.filter((index) => index !== active),
    });
  };

  const skip = () => {
    change({ preset: question.multiSelect ? [] : "", custom: "" });
    save({ skipped: [...current().skipped, active] });
    if (active < questions.length - 1) show(active + 1);
  };

  const advance = async () => {
    if (controller.getSnapshot().busy) return;
    const now = current();

    const entries = questionAnswers(
      questions,
      new Set(now.skipped),
      now.values,
    );

    const missing = entries.findIndex(([, answer]) => !answer);

    if (missing >= 0) {
      const next = active < questions.length - 1;
      show(next ? active + 1 : missing);

      if (!next) {
        local.set(
          errorKey,
          questions.length > 1
            ? "Answer each question before sending."
            : "Answer the question before sending.",
        );
      }

      return;
    }

    local.set(
      errorKey,
      await controller.taskActions.answer(task, Object.fromEntries(entries)),
    );
  };

  const status = (index: number) => {
    if (skipped.has(index)) return "–";

    return answers[index]?.[1] ? "✓" : "";
  };

  return (
    <Notice tone="info" heading="Input needed">
      {questions.length > 1 && (
        <Tabs
          id="question-step"
          tabs={questions.map(({ header }, index) => ({
            id: String(index),
            label: header || `Question ${index + 1}`,
            detail: status(index),
          }))}
          current={String(active)}
          onSelect={(index) => show(Number(index))}
        />
      )}
      <Box
        flexDirection="column"
        marginTop={isTerminal() ? "md" : 0}
        marginBottom={isTallTerminal() ? "md" : 0}
      >
        <Text weight="semibold">{question.question}</Text>
        {question.options?.length ? (
          <Help>{question.multiSelect ? "Choose any" : "Choose one"}</Help>
        ) : null}
      </Box>
      <Choices
        id={`question-${request.id}-${active}`}
        question={question}
        preset={draft.values.answers[active]}
        custom={draft.values.custom[active] ?? ""}
        onChange={change}
        onSubmit={advance}
      />
      {error && <Failure>{error}</Failure>}
      <Actions>
        <Action
          id="question-skip"
          label={skipped.has(active) ? "Undo skip" : "Skip"}
          quiet
          onPress={() => (skipped.has(active) ? change({}) : skip())}
        />
        {active > 0 && (
          <Action
            id="question-back"
            label="Back"
            onPress={() => show(active - 1)}
          />
        )}
        <Action
          id="question-next"
          label={sending ? "Respond" : "Next"}
          primary
          disabled={state.busy}
          onPress={advance}
        />
      </Actions>
    </Notice>
  );
}
