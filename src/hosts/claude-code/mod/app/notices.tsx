import type { UndoNotice } from "../../../../panel/app/state/undo-history.ts";
import { Action } from "../ui/action.tsx";
import { Box, Text } from "../ui/elements.ts";
import { view } from "../ui/view.ts";

/** Says what the last change did, with a way to reverse it. */
function UndoLine({ notice }: { notice: UndoNotice }) {
  const { controller, state } = view();
  const { offer, steps } = notice;

  return (
    <Box flexDirection="column">
      <Box columnGap={2}>
        <Text
          {...(notice.failed ? { color: "error" } : {})}
          wrap="truncate-end"
        >
          {notice.text}
        </Text>
        {offer && (
          <Action
            id="undo-step"
            label={offer === "redo" ? "Redo" : "Undo"}
            disabled={state.busy || state.undoPending}
            onPress={() => controller.undo[offer](steps)}
          />
        )}
        <Action
          id="undo-dismiss"
          label="Dismiss"
          quiet
          onPress={() => controller.undo.dismiss(notice.id)}
        />
      </Box>
      {[...(notice.items ?? []), notice.rest].map(
        (item) =>
          item && (
            <Text dimColor wrap="truncate-end">
              {"  "}
              {item}
            </Text>
          ),
      )}
    </Box>
  );
}

/** Errors, failed actions, new tasks and undo, above every page. */
export function Notices() {
  const { controller, state } = view();
  const { error, actionFailure, taskArrival, undoNotice } = state;

  return (
    <Box flexDirection="column">
      {error && <Text color="error">{error}</Text>}
      {actionFailure && (
        <Box columnGap={2}>
          <Text color="error">{actionFailure}</Text>
          <Action
            id="failure-dismiss"
            label="Dismiss"
            quiet
            onPress={controller.dismissActionFailure}
          />
        </Box>
      )}
      {taskArrival && (
        <Box columnGap={2}>
          <Text wrap="truncate-end">New task: {taskArrival.title}</Text>
          <Action
            id="arrival-view"
            label="View"
            onPress={() => controller.viewTaskArrival()}
          />
          <Action
            id="arrival-dismiss"
            label="Dismiss"
            quiet
            onPress={controller.dismissTaskArrival}
          />
        </Box>
      )}
      {undoNotice && <UndoLine notice={undoNotice} />}
    </Box>
  );
}
