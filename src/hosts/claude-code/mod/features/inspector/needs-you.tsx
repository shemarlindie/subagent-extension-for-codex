import type { RenderChildren } from "claude-code";

import { spentBudget } from "../../../../../panel/features/tasks/chat/chat-model.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Box, Text } from "../../ui/elements.ts";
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

/** The actions the open desk last showed, to notice one arriving. */
const SHOWN = "preview:needs-you:shown";
/** The request the desk last showed, to confirm it once it clears. */
const REQUEST = "preview:request";

type DeskAction = { id: "request" | "limit" | "trust"; card: RenderChildren };

/**
 * What only the user can do, blocking actions first. A request exists only
 * during a turn and a limit only after one, so a task has at most two.
 */
function deskActions(task: Task): DeskAction[] {
  const spent = spentBudget(task);
  const actions: DeskAction[] = [];

  if (task.pending_input && !answeredRequest(task)) {
    actions.push({ id: "request", card: <RequestCard task={task} /> });
  }

  if (spent) {
    actions.push({
      id: "limit",
      card: <LimitCard task={task} spent={spent} />,
    });
  }

  if (needsFolderTrust(task)) {
    actions.push({ id: "trust", card: <FolderTrustCard task={task} /> });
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

/**
 * The desk's last section, shown only while something needs the user. Each
 * action has its own card. A new one scrolls into view, without moving focus.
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
  if (!actions.length && !result) return null;

  return (
    <Box key={NEEDS_YOU} flexDirection="column" gap="sm">
      {result && (
        <Box alignItems="center" columnGap={1} paddingX={rowInset()}>
          <Icon name="done" dim />
          <Text weight="medium">{result}</Text>
        </Box>
      )}
      {actions.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box paddingX={rowInset()}>
            <Help>Needs you</Help>
          </Box>
          {actions.map((action) => (
            <Box key={`needs-you-${action.id}`} flexDirection="column">
              {action.card}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
