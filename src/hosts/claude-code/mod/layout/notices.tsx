import type { RenderChildren } from "claude-code";

import { CONNECTION } from "../../../../panel/app/state/connection.ts";
import { canOpenTask } from "../features/inspector/navigation.ts";
import { Action, IconAction } from "../ui/action.tsx";
import { Card } from "../ui/card.tsx";
import { Box, Text } from "../ui/elements.ts";
import { Notice } from "../ui/notice.tsx";
import { view } from "../ui/view.ts";

type NoticeLineProps = {
  /** Identifies the notice's Dismiss button. */
  id: string;
  text: string;
  onDismiss: () => void;
  /** What the user can do about it. */
  children?: RenderChildren;
};

/** One thing that happened, until the user dismisses it. */
const NoticeLine = ({ id, text, onDismiss, children }: NoticeLineProps) => (
  <Box columnGap="xs" alignItems="center">
    <Box flexGrow={1} flexShrink={1}>
      <Text>{text}</Text>
    </Box>
    {children}
    <IconAction
      id={`${id}-dismiss`}
      icon="close"
      label="Dismiss"
      onPress={onDismiss}
    />
  </Box>
);

/** What is wrong with the panel itself, above every page while it lasts. */
export function PanelError() {
  const { error } = view().state;
  if (!error) return null;

  return <Notice tone="error" message={error} />;
}

/** Failed actions and incoming tasks, available on every page. */
export function Notices() {
  const { controller, state, local, showTask } = view();
  const { actionFailure, taskArrival } = state;
  const incoming = local.get<string>("incoming");
  const offline = state.connection === CONNECTION.failed;
  if (!actionFailure && !taskArrival && !incoming && !offline) return null;
  const clear = () => local.clear("incoming");

  return (
    <Box flexDirection="column" gap="xs">
      {actionFailure && (
        <Notice tone="error" message={actionFailure}>
          <IconAction
            id="failure-dismiss"
            label="Dismiss"
            icon="close"
            onPress={controller.dismissActionFailure}
          />
        </Notice>
      )}
      {offline && (
        <Action
          id="reconnect"
          label="Reconnect"
          onPress={controller.reconnect}
        />
      )}
      {incoming ? (
        <NoticeLine
          id="incoming"
          text={
            state.tasks.find((task) => task.id === incoming)?.title ??
            "Task requested"
          }
          onDismiss={clear}
        >
          <Action
            id="open-incoming"
            label="Open task"
            disabled={!canOpenTask(state, local)}
            onPress={async () => {
              if (local.get("incoming") !== incoming) return;
              if (await showTask(incoming, true)) clear();
            }}
          />
        </NoticeLine>
      ) : (
        taskArrival && (
          <Card>
            <NoticeLine
              id="arrival"
              text={`New task: ${taskArrival.title}`}
              onDismiss={controller.dismissTaskArrival}
            >
              <Action
                id="arrival-view"
                label="Open task"
                disabled={!canOpenTask(state, local)}
                onPress={() => controller.viewTaskArrival()}
              />
            </NoticeLine>
          </Card>
        )
      )}
    </Box>
  );
}
