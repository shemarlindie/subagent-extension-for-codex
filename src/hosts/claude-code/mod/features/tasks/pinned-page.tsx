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

type PinnedTaskProps = {
  task: Task;
  /** Moves the task one place, where its place allows. */
  up?: () => unknown;
  down?: () => unknown;
};

/** A pinned task with the moves its place allows. */
function PinnedTask({ task, up, down }: PinnedTaskProps) {
  const { controller, state } = view();
  const blocked = state.busy || state.undoPending;

  return (
    <Box key={task.id} flexDirection="column" gap="xs" paddingX="xs">
      <TaskTitle task={task} />
      <Box columnGap="xs" rowGap="xs" alignItems="center" flexWrap="wrap">
        {up && (
          <Action
            id={`pin-up-${task.id}`}
            label="Move up"
            disabled={blocked}
            onPress={up}
          />
        )}
        {down && (
          <Action
            id={`pin-down-${task.id}`}
            label="Move down"
            disabled={blocked}
            onPress={down}
          />
        )}
        <Action
          id={`pin-remove-${task.id}`}
          label="Unpin"
          icon="unpin"
          quiet
          disabled={blocked}
          onPress={() => controller.taskActions.pins.setPinned([task], false)}
        />
      </Box>
    </Box>
  );
}

/** Orders the pinned tasks, which lead the list in this order. */
export function PinnedPage() {
  const { controller, state } = view();
  const { pinned } = visibleTaskList(state);

  // A task moves before the one it should precede, or to the end.
  const move = (task: Task, before?: Task) => () =>
    controller.taskActions.pins.move(task, before?.id);

  return (
    <Page
      title="Pinned tasks"
      subtitle={scopeSubtitle()}
      backLabel="Tasks"
      onBack={leaveListPage}
    >
      {pinned.length ? (
        pinned.map((task, index) => (
          <PinnedTask
            task={task}
            up={index > 0 ? move(task, pinned[index - 1]) : undefined}
            down={
              index < pinned.length - 1
                ? move(task, pinned[index + 2])
                : undefined
            }
          />
        ))
      ) : (
        <Empty>No pinned tasks.</Empty>
      )}
    </Page>
  );
}
