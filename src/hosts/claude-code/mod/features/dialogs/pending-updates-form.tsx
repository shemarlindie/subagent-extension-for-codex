import { pendingUpdates } from "../../../../../panel/features/tasks/pending-updates/pending-update-tracker.ts";
import {
  pendingUpdatesMessage,
  selectedUpdates,
  UPDATE_LABELS,
} from "../../../../../panel/features/tasks/pending-updates/pending-updates-message.ts";
import { Action } from "../../ui/action.tsx";
import { Box, Text } from "../../ui/elements.ts";
import { Empty } from "../../ui/feedback.tsx";
import { FormFooter } from "../../ui/form.tsx";
import { MARK_COLUMNS } from "../../ui/marked.tsx";
import { Checkbox } from "../../ui/option.tsx";
import { clip } from "../../ui/text.ts";
import { view } from "../../ui/view.ts";
import { messageTime } from "../chat/chat-timeline.ts";
import { ParentMessage } from "./parent-message.tsx";

/** How much of an update's text its row shows. */
const SUMMARY_CHARS = 160;

const UNCHECKED = "dialog:pending-updates";

/**
 * Lists worker updates this session hasn't read, all checked at first. Sending
 * asks Claude Code to read the checked ones. Mark seen stops counting them.
 */
export function PendingUpdatesForm() {
  const { controller, state, local } = view();
  const key = "dialog:review-updates";
  const text = local.get<string>(key);

  if (text !== undefined) {
    return (
      <ParentMessage
        message={{
          get value() {
            return local.get(key, text);
          },
          save: (value) => local.hold(key, value),
        }}
      />
    );
  }

  // Tracks unchecked updates, so updates arriving while open start checked.
  const unchecked = new Set(local.get<number[]>(UNCHECKED, []));
  const tasks = pendingUpdates(state);

  const { selected, ids } = selectedUpdates(tasks, unchecked);

  const check = (eventIds: number[]) => (checked: boolean) => {
    for (const id of eventIds) {
      if (checked) unchecked.delete(id);
      else unchecked.add(id);
    }

    local.set(UNCHECKED, [...unchecked]);
  };

  return (
    <Box flexDirection="column" gap="md">
      <Text>
        Review a message for Claude Code or mark the selected updates seen.
        Sending alone does not clear them.
      </Text>
      {tasks.map((task) => {
        const taskIds = task.updates.map((u) => u.event_id);

        const rows = task.updates.map(({ kind, text, timestamp, ...row }) => ({
          ...row,
          title: UPDATE_LABELS[kind],
          help: `${messageTime(timestamp)} · ${clip(text, SUMMARY_CHARS)}`,
        }));

        // The task's box alone selects its only update.
        const only = rows.length === 1 ? rows[0] : undefined;

        return (
          <Box flexDirection="column">
            <Checkbox
              id={`updates-${task.task_id}`}
              label={task.title}
              help={
                only ? `${only.title} · ${only.help}` : `${rows.length} updates`
              }
              checked={taskIds.every((id) => !unchecked.has(id))}
              disabled={state.busy}
              onChange={check(taskIds)}
            />
            {!only && (
              <Box flexDirection="column" paddingLeft={MARK_COLUMNS}>
                {rows.map(({ event_id: id, title, help }) => (
                  <Checkbox
                    id={`update-${id}`}
                    label={title}
                    help={help}
                    checked={!unchecked.has(id)}
                    disabled={state.busy}
                    onChange={check([id])}
                  />
                ))}
              </Box>
            )}
          </Box>
        );
      })}
      {!tasks.length && <Empty>Claude Code has seen every update.</Empty>}
      <FormFooter
        label="Review message"
        dismissLabel="Close"
        disabled={!ids.length}
        onSubmit={() => local.navigate(key, pendingUpdatesMessage(selected))}
      >
        <Action
          id="mark-seen"
          label="Mark seen"
          disabled={state.busy || !ids.length}
          onPress={() =>
            controller.submit(() => controller.pendingUpdates.markSeen(ids))
          }
        />
      </FormFooter>
    </Box>
  );
}
