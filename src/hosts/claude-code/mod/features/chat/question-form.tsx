import { pendingQuestions } from "../../../../../panel/app/state/selectors.ts";
import type {
  Question,
  QuestionDraft,
  Task,
} from "../../../../../panel/app/state/types.ts";
import {
  emptyAnswers,
  questionAnswers,
} from "../../../../../panel/features/tasks/controls/question-answers.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Field, hasText } from "../../ui/field.tsx";
import { Option } from "../../ui/option.tsx";
import {
  isShort,
  isTallTerminal,
  isTerminal,
  updateSession,
  view,
} from "../../ui/view.ts";
import { currentTarget } from "./chat-timeline.ts";
import { QuestionSteps } from "./question-steps.tsx";

/** Editing an answer clears the skip. Skipping clears the answer. */
type Change = { preset?: string; custom?: string; skip?: boolean };

const emptyDraft = (questions: Question[]): QuestionDraft => ({
  values: emptyAnswers(questions),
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

  return (
    <Box flexDirection="column" gap={isTallTerminal() ? "md" : 0}>
      {options.map(({ label, description }, index) => (
        <Option
          id={`${id}-option-${index}`}
          label={label}
          help={description}
          checked={chosen.includes(label)}
          radio={!multiple}
          onPress={() => onChange({ preset: label })}
        />
      ))}
      <Field
        id={`${id}-custom`}
        placeholder="Write your own answer"
        value={custom}
        rows={2}
        onInput={(custom) => onChange({ custom })}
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
  const error = local.get<string>(errorKey);

  // Read again in each handler, so quick presses build on one another.
  const current = () =>
    session.get("question", request.id).draft ?? emptyDraft(questions);

  const draft = current();
  const { active } = draft;
  const question = questions[active];
  if (!question) return null;
  const skipped = draft.skipped.includes(active);
  const sending = active === questions.length - 1;

  const save = (patch: Partial<QuestionDraft>, failure?: string) => {
    local.hold(errorKey, failure);

    updateSession("question", request.id, {
      draft: { ...current(), ...patch },
    });
  };

  const show = (index: number) => save({ active: index });

  const change = ({ preset, custom, skip }: Change) => {
    const { values, skipped, active: step } = current();
    const answers = { ...values.answers };
    const typed = { ...values.custom };
    const next = new Set(skipped);

    if (skip) {
      next.add(active);
      answers[active] = question.multiSelect ? [] : "";
      typed[active] = "";
    } else {
      next.delete(active);

      if (preset !== undefined) {
        const selected = answers[active];

        if (Array.isArray(selected)) {
          answers[active] = selected.includes(preset)
            ? selected.filter((item) => item !== preset)
            : [...selected, preset];
        } else {
          answers[active] = preset;
          typed[active] = "";
        }
      }

      if (custom !== undefined) {
        typed[active] = custom;
        if (custom.trim() && !question.multiSelect) answers[active] = "";
      }
    }

    const updated = {
      values: { answers, custom: typed },
      skipped: [...next],
      active: skip ? Math.min(active + 1, questions.length - 1) : step,
    };

    // Continuing a custom answer leaves the selection and step mark unchanged.
    if (
      !error &&
      custom &&
      hasText(custom) &&
      hasText(values.custom[active] ?? "")
    ) {
      session.update("question", request.id, { draft: updated });
    } else {
      save(updated);
    }
  };

  const advance = async () => {
    if (controller.getSnapshot().busy) return;
    const now = current();

    const entries = questionAnswers(
      questions,
      new Set(now.skipped),
      now.values,
    );

    if (!sending) return show(active + 1);
    const missing = entries.findIndex(([, answer]) => !answer);

    if (missing >= 0) {
      return save(
        { active: missing },
        questions.length > 1
          ? "Answer each question before sending."
          : "Answer the question before sending.",
      );
    }

    const target = currentTarget(task);
    if (!target) return;

    const failure = await controller.taskActions.answer(
      target,
      Object.fromEntries(entries),
    );

    if (!failure && controller.getSnapshot().selected === task.id) {
      local.hold("preview:answered", request.id);
    }

    if (failure) local.set(errorKey, failure);
    else local.clear(errorKey);
  };

  return (
    <Box flexDirection="column" gap={isShort() ? "xs" : "sm"}>
      {questions.length > 1 && (
        <QuestionSteps questions={questions} draft={draft} onSelect={show} />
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
          label={skipped ? "Undo skip" : "Skip"}
          quiet
          onPress={() => change({ skip: !skipped })}
        />
        {active > 0 && (
          <Action
            id="question-back"
            label="Previous"
            onPress={() => show(active - 1)}
          />
        )}
        <Action
          id="question-next"
          label={sending ? "Send answers" : "Next"}
          primary
          disabled={state.busy || (sending && !state.connected)}
          onPress={advance}
        />
      </Actions>
    </Box>
  );
}
