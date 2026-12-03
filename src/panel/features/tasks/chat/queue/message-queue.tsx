import { memo, useState, type DragEvent } from "react";

import { failureMessage } from "../../../../../core/shared/tasks/failure.ts";
import {
  useController,
  useSnapshot,
} from "../../../../app/state/controller-context.tsx";
import { findTask } from "../../../../app/state/selectors.ts";
import type { Task } from "../../../../app/state/types.ts";
import { Button } from "../../../../shared/components/button/button.tsx";
import { useAutoList } from "../../../../shared/components/motion/auto-list.ts";
import { Presence } from "../../../../shared/components/motion/presence.tsx";
import { QueuedMessageRow, type QueueAction } from "./queued-message-row.tsx";
import { UncertainMessageRow } from "./uncertain-message-row.tsx";
import { useQueueScroll } from "./use-queue-scroll.ts";

type MessageQueueProps = {
  taskId: string;
  pending: Task["pending_steers"];
  queue: Task["queue"];
  paused: boolean;
  retryTurn?: number;
  recovery?: string;
  /** Whether the task is running a turn that queued messages can steer. */
  steerable: boolean;
};

/** The queued message being dragged and the insertion point it's over. */
type QueueDrag = { id: string; over?: number };

/** Where a dragged message would land relative to the row at `index`. */
function dropEdge(
  over: number | undefined,
  index: number,
  count: number,
): "before" | "after" | undefined {
  if (over === index) return "before";
  if (over === index + 1 && index === count - 1) return "after";

  return undefined;
}

/**
 * Messages not sent yet, above the composer: steers the running turn takes
 * after its next tool call, then queued messages that each start a turn.
 * Queued messages can be reordered by dragging or with Alt+Up/Down.
 * Memoized and given only the queue, so the task's other changes, such as its
 * runtime, render nothing here.
 */
export const MessageQueue = memo(function MessageQueue({
  taskId,
  pending,
  queue,
  paused,
  retryTurn,
  recovery,
  steerable,
}: MessageQueueProps) {
  const retiring = recovery === "turn_abandonment_pending";
  const held = recovery === "turn_reconciliation_held";
  const controller = useController();
  const busy = useSnapshot((state) => state.busy);
  const [error, setError] = useState<string>();
  const [drag, setDrag] = useState<QueueDrag>();
  // Steers the worker already has lead the queue and stay there.
  const first = queue.filter((message) => message.recorded).length;
  const uncertain = queue.find((message) => message.submission === "uncertain");
  const reorderable = queue.length - first > 1;
  const positions = new Map(queue.map((message, index) => [message.id, index]));
  // Rows fade in when added, out when sent or removed, and slide when reordered.
  const [pendingList] = useAutoList<HTMLUListElement>();
  const { ref: queueList, arrival } = useQueueScroll(queue);

  /** Runs `action` on the task as it is now, and resolves whether it worked. */
  const act = async (action: QueueAction) => {
    const task = findTask(controller.getSnapshot(), taskId);
    const error = task && (await action(task));

    setError(error);

    return Boolean(task) && !error;
  };

  const move = (messageId: string, index: number) =>
    act((task) => controller.taskActions.moveQueued(task, messageId, index));

  const interrupt = () =>
    act((task) => controller.taskActions.interruptTask(task, true));

  const resume = () =>
    act((task) => controller.taskActions.resumeQueue(task, retryTurn));

  const clear = () => act((task) => controller.taskActions.clearQueue(task));

  const drop = () => {
    if (!drag || drag.over === undefined) return setDrag(undefined);

    const from = queue.findIndex((message) => message.id === drag.id);
    // The insertion point counts the dragged row, which leaves its place.
    const to = Math.max(drag.over > from ? drag.over - 1 : drag.over, first);

    setDrag(undefined);
    if (from >= 0 && to !== from) controller.run(() => move(drag.id, to));
  };

  const moveRow = (messageId: string, index: number, offset: number) => {
    const to = index + offset;

    return to >= first && to < queue.length
      ? move(messageId, to)
      : Promise.resolve(false);
  };

  const dragOverRow = (index: number, after: boolean) => {
    const over = Math.max(index + (after ? 1 : 0), first);

    if (drag && drag.over !== over) setDrag({ ...drag, over });
  };

  const dragOverQueue = (event: DragEvent<HTMLUListElement>) => {
    if (drag) event.preventDefault();
  };

  const dropOnQueue = (event: DragEvent<HTMLUListElement>) => {
    event.preventDefault();
    drop();
  };

  return (
    <Presence
      show={pending.length > 0 || queue.length > 0 || Boolean(retryTurn)}
    >
      <section className="chat-queue" aria-label="Messages not sent yet">
        {retryTurn !== undefined && !uncertain && (
          <div className="chat-queue-controls">
            {retiring && (
              <span role="status">
                {failureMessage({ error_code: recovery })}
              </span>
            )}
            {!retiring && (
              <Button
                variant="text"
                underline
                disabled={busy}
                onClick={() => controller.run(resume)}
              >
                Retry turn
              </Button>
            )}
            {(held || retiring) && (
              <Button
                variant="text"
                underline
                title={
                  retiring
                    ? "Check whether the task server has stopped"
                    : "Stop the task server and keep queued messages paused"
                }
                disabled={busy}
                onClick={() =>
                  controller.run(() =>
                    act(() =>
                      controller.taskActions.abandonTurn(taskId, retryTurn),
                    ),
                  )
                }
              >
                {retiring ? "Check shutdown" : "Abandon turn"}
              </Button>
            )}
          </div>
        )}
        <Presence show={pending.length > 0}>
          <div className="chat-queue-group" data-group="steers">
            <div className="chat-queue-header">
              <span>Steer</span>
              <Button
                variant="text"
                underline
                disabled={busy}
                onClick={() => controller.run(interrupt)}
              >
                Interrupt and send now
              </Button>
            </div>
            <ul ref={pendingList}>
              {pending.map((item) => (
                <li key={item.id}>
                  <div className="chat-queue-item" data-message={item.id}>
                    <p className="chat-queue-text">{item.message}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Presence>
        <Presence show={queue.length > 0}>
          <div
            className="chat-queue-group"
            data-group="queue"
            data-paused={paused || undefined}
          >
            <div className="chat-queue-header">
              <span>
                {paused ? "Queue paused" : "Queued"} · {queue.length}
              </span>
              {paused && !uncertain && !retryTurn && (
                <span className="chat-queue-controls">
                  <Button
                    variant="text"
                    underline
                    disabled={busy}
                    onClick={() => controller.run(resume)}
                  >
                    Resume
                  </Button>
                  <Button
                    variant="text"
                    underline
                    disabled={busy}
                    onClick={() => controller.run(clear)}
                  >
                    Clear
                  </Button>
                </span>
              )}
            </div>
            <div className="chat-queue-scroll">
              <ul
                className="scroll-fade"
                ref={queueList}
                onDragOver={dragOverQueue}
                onDrop={dropOnQueue}
              >
                {queue.map((message) => {
                  const key = message.id;
                  const index = positions.get(key) ?? -1;

                  return (
                    <li key={key}>
                      {message.submission === "uncertain" ? (
                        <UncertainMessageRow
                          text={message.message}
                          busy={busy}
                          resolve={
                            message.id === uncertain?.id
                              ? (resend) =>
                                  controller.run(() =>
                                    act((task) =>
                                      controller.taskActions.resolveDelivery(
                                        task,
                                        key,
                                        resend,
                                      ),
                                    ),
                                  )
                              : undefined
                          }
                        />
                      ) : (
                        <QueuedMessageRow
                          message={message}
                          front={index === 0}
                          steerable={steerable && !uncertain}
                          act={act}
                          reorderable={reorderable}
                          movable={reorderable && !message.recorded}
                          dragging={drag?.id === key}
                          dropAt={dropEdge(drag?.over, index, queue.length)}
                          onMove={(offset) => moveRow(key, index, offset)}
                          onDragStart={() => setDrag({ id: key })}
                          onDragOver={(after) => dragOverRow(index, after)}
                          onDragEnd={() => setDrag(undefined)}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
              {/* Keyed so each message queued out of view replays it. */}
              {arrival && (
                <span className="chat-queue-arrival" key={arrival.id} />
              )}
              <span
                className="visually-hidden"
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {arrival &&
                  `New message queued below. ${arrival.queued} queued.`}
              </span>
            </div>
          </div>
        </Presence>
        {error && (
          <p className="chat-error error" role="alert">
            {error}
          </p>
        )}
      </section>
    </Presence>
  );
});
