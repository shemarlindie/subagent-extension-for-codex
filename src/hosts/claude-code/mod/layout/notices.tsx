import type { RenderChildren } from "claude-code";

import type { UndoNotice } from "../../../../panel/app/state/undo-history.ts";
import { Action, IconAction } from "../ui/action.tsx";
import { Card } from "../ui/card.tsx";
import { Box, Text } from "../ui/elements.ts";
import { Help } from "../ui/feedback.tsx";
import { Notice } from "../ui/notice.tsx";
import { view } from "../ui/view.ts";

type NoticeLineProps = {
  /** Identifies the notice's Dismiss button. */
  id: string;
  text: string;
  failed?: boolean;
  onDismiss: () => void;
  /** What the user can do about it. */
  children?: RenderChildren;
};

/** One thing that happened, until the user dismisses it. */
const NoticeLine = ({
  id,
  text,
  failed = false,
  onDismiss,
  children,
}: NoticeLineProps) => (
  <Box columnGap="xs" alignItems="center">
    <Box flexGrow={1} flexShrink={1}>
      <Text {...(failed ? { color: "error" } : {})}>{text}</Text>
    </Box>
    {children}
    <IconAction
      id={`${id}-dismiss`}
      icon="close"
      iconSize={9}
      label="Dismiss"
      onPress={onDismiss}
    />
  </Box>
);

/** Says what the last change did, with a way to reverse it. */
function UndoLine({ notice }: { notice: UndoNotice }) {
  const { controller, state } = view();
  const { offer, steps } = notice;

  const items = [...(notice.items ?? []), notice.rest].filter(
    (item) => item !== undefined,
  );

  return (
    <Card>
      <NoticeLine
        id="undo"
        text={notice.text}
        failed={Boolean(notice.failed)}
        onDismiss={() => controller.undo.dismiss(notice.id)}
      >
        {offer && (
          <Action
            id="undo-step"
            label={offer === "redo" ? "Redo" : "Undo"}
            disabled={state.busy || state.undoPending}
            onPress={() => controller.undo[offer](steps)}
          />
        )}
      </NoticeLine>
      {items.map((item) => (
        <Help>{item}</Help>
      ))}
    </Card>
  );
}

/** What is wrong with the panel itself, above every page while it lasts. */
export function PanelError() {
  const { error } = view().state;
  if (!error) return null;

  return <Notice tone="error" message={error} />;
}

/** Whether something happened that the user hasn't dismissed. */
export function hasNotices() {
  const { actionFailure, taskArrival, undoNotice } = view().state;

  return Boolean(actionFailure || taskArrival || undoNotice);
}

/** Failed actions, new tasks and undo, at the end of every page. */
export function Notices() {
  const { controller, state } = view();
  const { actionFailure, taskArrival, undoNotice } = state;

  return (
    <Box flexDirection="column" gap="xs">
      {actionFailure && (
        <Notice tone="error" message={actionFailure}>
          <IconAction
            id="failure-dismiss"
            label="Dismiss"
            icon="close"
            iconSize={9}
            onPress={controller.dismissActionFailure}
          />
        </Notice>
      )}
      {taskArrival && (
        <Card>
          <NoticeLine
            id="arrival"
            text={`New task: ${taskArrival.title}`}
            onDismiss={controller.dismissTaskArrival}
          >
            <Action
              id="arrival-view"
              label="View"
              onPress={() => controller.viewTaskArrival()}
            />
          </NoticeLine>
        </Card>
      )}
      {undoNotice && <UndoLine notice={undoNotice} />}
    </Box>
  );
}
