import { visibleTaskList } from "../../../../../panel/features/tasks/list/selectors.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Page } from "../../layout/page.tsx";
import { Action } from "../../ui/action.tsx";
import { Box } from "../../ui/elements.ts";
import { Empty } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { scopeSubtitle } from "./list-controls.tsx";
import { leaveListPage } from "./list-view.ts";
import { TaskTitle } from "./task-dot.tsx";

type PinnedTaskProps = { task: Task; index: number; pinned: Task[] };

/** A pinned task with the moves its place allows. */
function PinnedTask({ task, index, pinned }: PinnedTaskProps) {
  const { controller, state } = view();
  const { pins } = controller.taskActions;
  const blocked = state.busy || state.undoPending;

  // Move before the previous task or past the next one, including to the end.
  const move = (before?: Task) => pins.move(task, before?.id);

  return (
    <Box key={task.id} flexDirection="column" gap="xs" paddingX="xs">
      <TaskTitle task={task} />
      <Box columnGap="xs" rowGap="xs" alignItems="center" flexWrap="wrap">
        {index > 0 && (
          <Action
            id={`pin-up-${task.id}`}
            label="Move up"
            disabled={blocked}
            onPress={() => move(pinned[index - 1])}
          />
        )}
        {index < pinned.length - 1 && (
          <Action
            id={`pin-down-${task.id}`}
            label="Move down"
            disabled={blocked}
            onPress={() => move(pinned[index + 2])}
          />
        )}
        <Action
          id={`pin-remove-${task.id}`}
          label="Unpin"
          icon="unpin"
          quiet
          disabled={blocked}
          onPress={() => pins.setPinned([task], false)}
        />
      </Box>
    </Box>
  );
}

/** Orders the pinned tasks, which lead the list in this order. */
export function PinnedPage() {
  const { pinned } = visibleTaskList(view().state);

  return (
    <Page
      title="Pinned tasks"
      subtitle={scopeSubtitle()}
      backLabel="Tasks"
      onBack={leaveListPage}
    >
      {pinned.length ? (
        pinned.map((task, index) => (
          <PinnedTask task={task} index={index} pinned={pinned} />
        ))
      ) : (
        <Empty>No pinned tasks.</Empty>
      )}
    </Page>
  );
}
