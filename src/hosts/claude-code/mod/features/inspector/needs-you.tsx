import type { RenderChildren } from "claude-code";

import { spentBudget } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Dot } from "../../ui/dot.tsx";
import { Box, Button, Text } from "../../ui/elements.ts";
import { Help } from "../../ui/feedback.tsx";
import { Icon } from "../../ui/icon.tsx";
import { rowInset } from "../../ui/row-button.tsx";
import { view } from "../../ui/view.ts";
import { answeredRequest, answeredText } from "../chat/answered.ts";
import {
  FolderTrustCard,
  needsFolderTrust,
} from "../chat/folder-trust-card.tsx";
import { LimitCard } from "../chat/limit-card.tsx";
import { RequestCard } from "../chat/pending-input.tsx";

/** Scrolls the pane to the section when an action arrives. */
const NEEDS_YOU = "needs-you";

const TAB = "preview:needs-you";
/** The actions the open desk last showed, to notice one arriving. */
const SHOWN = "preview:needs-you:shown";
/** The request the desk last showed, to confirm it once it clears. */
const REQUEST = "preview:request";

type DeskAction = {
  id: "request" | "limit" | "trust";
  label: string;
  /** The worker can't go on until the user acts. */
  blocking: boolean;
  card: (titled: boolean) => RenderChildren;
};

/**
 * What only the user can do, blocking actions first. A request exists only
 * during a turn and a limit only after one, so a task has at most two.
 */
function deskActions(task: Task): DeskAction[] {
  const request = task.pending_input;
  const spent = spentBudget(task);
  const actions: DeskAction[] = [];

  if (request && !answeredRequest(task)) {
    actions.push({
      id: "request",
      label: request.kind === "question" ? "Questions" : "Permission",
      blocking: true,
      card: (titled) => <RequestCard task={task} titled={titled} />,
    });
  }

  if (spent) {
    actions.push({
      id: "limit",
      label: "Limit",
      blocking: true,
      card: (titled) => <LimitCard task={task} spent={spent} titled={titled} />,
    });
  }

  if (needsFolderTrust(task)) {
    actions.push({
      id: "trust",
      label: "Folder trust",
      blocking: false,
      card: (titled) => <FolderTrustCard task={task} titled={titled} />,
    });
  }

  return actions;
}

/**
 * Confirms the request the desk last showed: the user's answer, or that
 * Claude Code answered first. It stays until another request arrives.
 */
function resultText(task: Task, shown?: string) {
  if (!shown || (task.pending_input && !answeredRequest(task))) return;
  const answered = answeredText();

  return answered?.id === shown
    ? answered.text
    : "This request is no longer pending.";
}

type TabsProps = { actions: DeskAction[]; chosen: DeskAction };

/** Picks the card to show, with a dot on actions that block the worker. */
function Tabs({ actions, chosen }: TabsProps) {
  const { local } = view();

  return (
    <Box columnGap="xs" rowGap={0.4} flexWrap="wrap" alignItems="center">
      {actions.map((action) => {
        const selected = action === chosen;

        return (
          <Button
            key={`needs-you-${action.id}`}
            label={[
              `Needs you, ${actions.length} actions: ${action.label}`,
              action.blocking && "blocks the worker",
              selected && "selected",
            ]
              .filter(Boolean)
              .join(", ")}
            {...(selected ? {} : { plain: true })}
            onPress={() => local.set(TAB, action.id)}
          >
            {action.blocking && <Dot tone="attention" inline />}
            {action.blocking && " "}
            <Text weight="medium" dimColor={!selected}>
              {action.label}
            </Text>
          </Button>
        );
      })}
    </Box>
  );
}

/**
 * The desk's last section, shown only while something needs the user. A new
 * action scrolls into view, without moving focus.
 */
export function NeedsYou({ task }: { task: Task }) {
  const { local } = view();
  const actions = deskActions(task);
  const ids = actions.map((action) => action.id);
  const shown = local.get<string[]>(SHOWN);
  if (shown && ids.some((id) => !shown.includes(id))) local.reveal(NEEDS_YOU);
  local.hold(SHOWN, ids);

  const request = task.pending_input?.id;
  if (request && ids.includes("request")) local.hold(REQUEST, request);

  const result = resultText(task, local.get<string>(REQUEST));

  const chosen =
    actions.find((action) => action.id === local.get(TAB)) ?? actions[0];

  if (!chosen && !result) return null;

  return (
    <Box key={NEEDS_YOU} flexDirection="column" gap="sm">
      {result && (
        <Box alignItems="center" columnGap={1} paddingX={rowInset()}>
          <Icon name="done" dim />
          <Text weight="medium">{result}</Text>
        </Box>
      )}
      {chosen && (
        <Box flexDirection="column" gap="xs">
          <Box paddingX={rowInset()}>
            <Help>Needs you</Help>
          </Box>
          {actions.length > 1 && <Tabs actions={actions} chosen={chosen} />}
          {chosen.card(actions.length === 1)}
        </Box>
      )}
    </Box>
  );
}
