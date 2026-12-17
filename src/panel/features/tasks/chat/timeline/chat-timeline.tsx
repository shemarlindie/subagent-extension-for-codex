import {
  Fragment,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import type { BudgetRaise } from "../../../../../core/shared/tasks/model.ts";
import { useSnapshot } from "../../../../app/state/controller-context.tsx";
import type { Task } from "../../../../app/state/types.ts";
import { LoadingSwap } from "../../../../shared/components/loading-skeleton/loading-swap.tsx";
import { providerName } from "../../../providers/provider-name.ts";
import { PlanHistoryRow } from "../../plan/plan-history-row.tsx";
import { NewMessagesDivider } from "../../unread/new-messages-divider.tsx";
import { newMessagesIndex } from "../../unread/new-messages.ts";
import { useLeavingDivider } from "../../unread/use-leaving-divider.ts";
import type { NewMessages } from "../../unread/use-new-messages-from.ts";
import {
  composerMode,
  draftRow,
  groupImages,
  responseOutcome,
  spentBudget,
} from "../chat-model.ts";
import { PendingInput } from "../composer/pending-input.tsx";
import { ViewedImagesRow } from "../images/viewed-images-row.tsx";
import { ChatVisualRow } from "../visual/chat-visual-row.tsx";
import { BudgetLimitNotice } from "./budget-limit-notice.tsx";
import { ChatMessageView } from "./chat-message-view.tsx";
import { ChatNoteRow } from "./chat-note-row.tsx";
import { ChatPageLoader } from "./chat-page-loader.tsx";
import { ChatSkeleton } from "./chat-skeleton.tsx";
import { ChildStartLine } from "./child-start-line.tsx";
import { childTurns } from "./child-turns.ts";
import { QuestionAnswersRow } from "./question-answers-row.tsx";
import { TurnOutcomeRow } from "./turn-outcome-row.tsx";
import { useChildCards } from "./use-child-cards.tsx";
import { useHistoryMotion } from "./use-history-motion.ts";
import { WorkspaceFallbackNotice } from "./workspace-fallback-notice.tsx";

type ChatTimelineProps = {
  task?: Task;
  agentFooter: HTMLElement | null;
  viewportRef: RefObject<HTMLDivElement | null>;
  positionRestored: boolean;
  onContentChange: () => void;
  /** Runs after each render, to follow, restore and fade in rows. */
  onRendered: () => void;
  budgetRaise: BudgetRaise;
  onBudgetRaiseChange: (value: BudgetRaise) => void;
  onBudgetApply: (value: BudgetRaise) => Promise<string | undefined>;
  /** Where the "New" divider sits; it follows the newest read event. */
  newMessages?: NewMessages;
};

/**
 * The conversation: messages, answers to questions, turn outcomes and notes,
 * then any input the worker is waiting for. It follows new messages while the
 * reader is at the end.
 */
export function ChatTimeline({
  task,
  agentFooter,
  viewportRef,
  positionRestored,
  onContentChange,
  onRendered,
  budgetRaise,
  onBudgetRaiseChange,
  onBudgetApply,
  newMessages,
}: ChatTimelineProps) {
  const { chat, workers, draft } = useSnapshot(["chat", "workers", "draft"]);

  const taskChat = task && chat?.task === task.id ? chat : undefined;
  const worker = task ? providerName(task.provider, workers) : "";

  // Pending steers and queued messages show above the composer until sent.
  const waiting = new Set(
    task ? [...task.pending_steers, ...task.queue].map((m) => m.id) : [],
  );

  const activeTurn =
    task?.status === "running" || task?.status === "waiting"
      ? task.turn
      : undefined;

  const children = useMemo(() => {
    if (!taskChat) return undefined;

    const { timeline, pinned } = childTurns(
      taskChat.items,
      task?.turn,
      activeTurn,
    );

    return { timeline: groupImages(timeline), pinned };
  }, [taskChat, task?.turn, activeTurn]);

  const items = children?.timeline.filter(
    (item) => !(item.kind === "message" && waiting.has(item.id)),
  );

  // The same row while the shown draft is unchanged, so the streaming message
  // renders only when a paragraph finishes. It belongs after the latest item,
  // so it waits while newer items remain to load.
  const stored = taskChat?.items;
  const newer = Boolean(taskChat?.newer);

  const draftItem = useMemo(
    () => (task && !newer ? draftRow(task, draft, stored) : undefined),
    [task, newer, draft, stored],
  );

  const visibleItems = items && (draftItem ? [...items, draftItem] : items);

  const latestImages = newer
    ? undefined
    : items?.findLast((item) => item.kind === "images");

  const newFrom = newMessages?.from;

  const newIndex =
    items && newFrom !== undefined
      ? newMessagesIndex(items, newFrom)
      : undefined;

  const newId = newIndex === undefined ? undefined : items?.[newIndex]?.id;
  const { leaving, left } = useLeavingDivider(newId);

  const spent = task ? spentBudget(task) : undefined;

  // The latest turn's wrap-up takes answers until the next message is sent,
  // and not while a spent budget needs raising first.
  const answerableTurn =
    task && composerMode(task) === "idle" && !task.queue.length && !spent
      ? task.turn
      : undefined;

  const loading = !task || !items || !positionRestored;

  const { historyRef, animateArrivals } = useHistoryMotion(
    task?.id,
    loading,
    onContentChange,
  );

  const { live, historyCard } = useChildCards(children?.pinned ?? []);

  // Rows an earlier page adds above the first row shown before don't arrive.
  const firstShown = useRef<string>(undefined);
  const first = visibleItems?.[0]?.id;

  const shownFrom = firstShown.current
    ? Math.max(
        0,
        visibleItems?.findIndex((item) => item.id === firstShown.current) ?? 0,
      )
    : 0;

  useLayoutEffect(() => {
    firstShown.current = first;
  }, [first]);

  useLayoutEffect(onRendered);

  const loadingSwapClass = visibleItems?.length
    ? "chat-loading-swap chat-loading-swap-has-history"
    : "chat-loading-swap";

  return (
    <div
      ref={viewportRef}
      className="chat-timeline"
      tabIndex={0}
      role="region"
      aria-label="Chat history"
      aria-busy={loading || undefined}
    >
      <LoadingSwap
        className={loadingSwapClass}
        loading={loading}
        busy={false}
        skeleton={<ChatSkeleton />}
        onSettled={onContentChange}
      >
        {task && (
          <div className="chat-history" ref={historyRef}>
            {agentFooter && live && createPortal(live, agentFooter)}
            {taskChat?.older && (
              <ChatPageLoader
                edge="older"
                viewportRef={viewportRef}
                edgeItem={first}
              />
            )}
            <WorkspaceFallbackNotice task={task} />
            {visibleItems?.length
              ? visibleItems.map((item, index) => {
                  const arriving = animateArrivals && index >= shownFrom;
                  let row: ReactNode;

                  if (item.kind === "message") {
                    row = (
                      <ChatMessageView
                        taskId={task.id}
                        message={item.message}
                        worker={worker}
                        outcome={responseOutcome(item, visibleItems[index + 1])}
                        streaming={item.id === draftItem?.id}
                        arriving={arriving}
                        answerable={
                          Boolean(item.message.wrap_up) &&
                          item.message.turn === answerableTurn
                        }
                      />
                    );
                  } else if (item.kind === "outcome") {
                    row = responseOutcome(
                      visibleItems[index - 1],
                      item,
                    ) ? null : (
                      <TurnOutcomeRow outcome={item} />
                    );
                  } else if (item.kind === "answers") {
                    row = (
                      <QuestionAnswersRow item={item} arriving={arriving} />
                    );
                  } else if (item.kind === "plan") {
                    row = <PlanHistoryRow item={item} arriving={arriving} />;
                  } else if (item.kind === "visual") {
                    row = (
                      <ChatVisualRow
                        taskId={task.id}
                        item={item}
                        arriving={arriving}
                      />
                    );
                  } else if (item.kind === "images") {
                    row = (
                      <ViewedImagesRow
                        taskId={task.id}
                        group={item}
                        latest={item === latestImages}
                        arriving={arriving}
                      />
                    );
                  } else if (item.kind === "child") {
                    row = historyCard(item, arriving);
                  } else if (item.kind === "child-start") {
                    row = <ChildStartLine item={item} />;
                  } else {
                    row = <ChatNoteRow note={item} />;
                  }

                  return (
                    <Fragment key={item.id}>
                      {item.id === newId && (
                        <NewMessagesDivider
                          key="new"
                          animate={newMessages?.reveal}
                        />
                      )}
                      {item.id === leaving && (
                        <NewMessagesDivider
                          key="leaving"
                          leaving
                          onLeft={left}
                        />
                      )}
                      {row}
                    </Fragment>
                  );
                })
              : items && <p className="help chat-empty">No messages yet.</p>}
            {newer && (
              <ChatPageLoader
                edge="newer"
                viewportRef={viewportRef}
                edgeItem={visibleItems?.at(-1)?.id}
              />
            )}
          </div>
        )}
      </LoadingSwap>
      {!items && draftItem && (
        <ChatMessageView
          key={draftItem.id}
          message={draftItem.message}
          worker={worker}
          streaming
        />
      )}
      {task && spent && (
        <BudgetLimitNotice
          taskId={task.id}
          spent={spent}
          value={budgetRaise}
          onChange={onBudgetRaiseChange}
          onApply={onBudgetApply}
        />
      )}
      {task && <PendingInput task={task} />}
    </div>
  );
}
