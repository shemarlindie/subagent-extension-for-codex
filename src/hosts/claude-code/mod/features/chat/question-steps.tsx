import type {
  Question,
  QuestionDraft,
} from "../../../../../panel/app/state/types.ts";
import { questionAnswers } from "../../../../../panel/features/tasks/controls/question-answers.ts";
import { Box, Button, Text } from "../../ui/elements.ts";
import { isTerminal, view } from "../../ui/view.ts";

/**
 * A hair space after the mark. Desktop clips a button's label at its last
 * character, and "○" fills its whole width.
 */
const MARK_ROOM = "\u200a";

type QuestionStepsProps = {
  questions: Question[];
  draft: QuestionDraft;
  onSelect: (index: number) => void;
};

/** One button per question, marked answered, skipped or unanswered. */
export function QuestionSteps({
  questions,
  draft,
  onSelect,
}: QuestionStepsProps) {
  const skipped = new Set(draft.skipped);
  const answers = questionAnswers(questions, skipped, draft.values);

  const mark = (index: number) => {
    if (skipped.has(index)) return { symbol: "–", status: "skipped" };

    return answers[index]?.[1]
      ? { symbol: "✓", status: "answered" }
      : { symbol: "○", status: "unanswered" };
  };

  return (
    <Box
      columnGap={isTerminal() ? 2 : 0}
      rowGap={0.4}
      flexWrap="wrap"
      alignItems="center"
    >
      {questions.map(({ header }, index) => {
        const chosen = index === draft.active;
        const title = header || `Question ${index + 1}`;

        const { symbol, status } = mark(index);

        const label = (
          <Text size="footnote" weight="medium" dimColor={!chosen} tabular>
            {title}{" "}
            <Text mono dimColor>
              {symbol}
            </Text>
            {!isTerminal() && MARK_ROOM}
          </Text>
        );

        return (
          <Button
            key={`question-step-${index}`}
            label={`${title}, ${status}${chosen ? ", selected" : ""}`}
            {...(chosen ? {} : { plain: true })}
            onPress={() => onSelect(index)}
          >
            {chosen || view().surface !== "desktop" ? (
              label
            ) : (
              <Box paddingX="md" minHeight={1.4} alignItems="center">
                {label}
              </Box>
            )}
          </Button>
        );
      })}
    </Box>
  );
}
