import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import type { Delivery } from "../../../../../core/shared/tasks/model.ts";
import {
  useController,
  useSnapshot,
} from "../../../../app/state/controller-context.tsx";
import { useSessionState } from "../../../../app/state/session/use-session-state.ts";
import type { Task } from "../../../../app/state/types.ts";
import { Button } from "../../../../shared/components/button/button.tsx";
import { IconButton } from "../../../../shared/components/button/icon-button.tsx";
import { Icon } from "../../../../shared/components/icons/icons.tsx";
import { LoadingSpinner } from "../../../../shared/components/loading-spinner/loading-spinner.tsx";
import { MOTION } from "../../../../shared/components/motion/motion-utils.ts";
import { useAnimatedHeight } from "../../../../shared/components/motion/use-animated-height.ts";
import { useListMotion } from "../../../../shared/components/motion/use-list-motion.ts";
import { TooltipWrapper } from "../../../../shared/components/tooltip.tsx";
import { FormFieldError } from "../../../../shared/forms/form-field-error.tsx";
import { FormFieldHint } from "../../../../shared/forms/form-field-hint.tsx";
import { descriptionIds } from "../../../../shared/utils/description-ids.ts";
import { AttachFilesButton } from "../../../attachments/attach-files-button.tsx";
import { DraftAttachments } from "../../../attachments/draft-attachments.tsx";
import { useDraftFiles } from "../../../attachments/use-draft-files.ts";
import { providerName } from "../../../providers/provider-name.ts";
import { composerMode, spentBudget } from "../chat-model.ts";
import { CommandMenu } from "./command-menu.tsx";
import { composerLabels, expandLabel } from "./composer-labels.ts";
import { sendDraft, stopTurn } from "./send-draft.ts";
import { TaskRunSettings } from "./task-run-settings.tsx";
import { useTaskCommands } from "./use-task-commands.ts";

type ComposerProps = {
  task?: Task;
  taskId?: string;
  budgetApplyVersion: number;
  disabled?: boolean;
  onSend?: () => void;
  onCollapse?: () => void;
};

/**
 * Sends the user's messages: Enter sends, or steers while a turn runs.
 * Cmd/Ctrl+Enter queues a later turn. While the worker waits for input,
 * messages can only be queued. Apply a spent budget increase before sending
 * the next message.
 */
export function Composer({
  task,
  taskId,
  budgetApplyVersion,
  disabled = false,
  onSend,
  onCollapse,
}: ComposerProps) {
  const controller = useController();

  const { busy, workers, conversation } = useSnapshot([
    "busy",
    "workers",
    "conversation",
  ]);

  const missing = useSnapshot(
    (state) => state.chat?.task === task?.id && state.chat?.missing,
  );

  const provider = task ? providerName(task.provider, workers) : "agent";
  const sessionTaskId = task?.id ?? taskId ?? "loading";
  const mode = task ? composerMode(task) : "idle";

  const { hint, sendTooltip, continueLabel } = composerLabels(mode, task);
  const inputRequest = task?.pending_input?.id;
  const [expandedRequest, setExpandedRequest] = useState<string>();

  const [manuallyCollapsed, updateComposerSession] = useSessionState(
    "task",
    sessionTaskId,
    (state) => state.composerCollapsed,
  );

  const spent = task ? spentBudget(task) : undefined;

  const collapsed = inputRequest
    ? expandedRequest !== inputRequest
    : (manuallyCollapsed ?? Boolean(conversation));

  const container = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const showComposer = useRef<HTMLButtonElement>(null);
  const focusAfterToggle = useRef<"input" | "toggle" | undefined>(undefined);

  // Only facts about the draft, so typing renders `CommandMenu` alone.
  const [hasMessage, updateSession] = useSessionState(
    "task",
    sessionTaskId,
    (state) => Boolean(state.composerDraft.trim()),
  );

  const attachments = useDraftFiles("task", sessionTaskId, disabled);
  const commands = useTaskCommands(task, sessionTaskId);

  const [error] = useSessionState(
    "task",
    sessionTaskId,
    (state) => state.composerError,
  );

  const [sending] = useSessionState(
    "task",
    sessionTaskId,
    (state) => state.composerSending,
  );

  const [stopping] = useSessionState(
    "task",
    sessionTaskId,
    (state) => state.composerStopping,
  );

  const sendingFeedback = sending ? "Sending…" : undefined;

  const pendingFeedback = stopping
    ? "Stopping the current turn…"
    : sendingFeedback;

  const [showContinuePrompt, setShowContinuePrompt] = useState(false);
  const previousBudgetApply = useRef(budgetApplyVersion);
  const feedback = spent ? undefined : hint;

  // Animate one footprint so switching layouts never reserves both heights.
  useAnimatedHeight(container, collapsed);
  // Keep Stop at its previous visual position as it changes layout slots.
  useListMotion(container, "data-action", collapsed, MOTION.base);

  const wasCollapsed = useRef(collapsed);

  useLayoutEffect(() => {
    // Measuring the shorter layout can clamp Chat before the animation starts.
    if (collapsed && !wasCollapsed.current) onCollapse?.();
    wasCollapsed.current = collapsed;
  }, [collapsed, onCollapse]);

  useEffect(() => {
    if (!collapsed && focusAfterToggle.current === "input") {
      focusAfterToggle.current = undefined;
      input.current?.focus({ preventScroll: true });
    } else if (collapsed && focusAfterToggle.current === "toggle") {
      focusAfterToggle.current = undefined;
      showComposer.current?.focus({ preventScroll: true });
    }
  }, [collapsed]);

  // A task started from the new-task composer keeps typing focus here once
  // its events load and the composer is enabled, unless the person has moved
  // focus elsewhere since, such as into a menu that focus would close.
  useEffect(() => {
    const { session } = controller;

    if (disabled || collapsed) return;
    if (!session.get("task", sessionTaskId).composerFocus) return;

    session.update("task", sessionTaskId, { composerFocus: undefined });
    const focused = document.activeElement;
    if (focused && focused !== document.body) return;
    input.current?.focus({ preventScroll: true });
  }, [controller, collapsed, disabled, sessionTaskId]);

  const toggle = (hide: boolean) => {
    if (disabled) return;

    focusAfterToggle.current = hide ? "toggle" : "input";
    // Reopening applies only to this request, preserving the ordinary preference.
    if (inputRequest) setExpandedRequest(hide ? undefined : inputRequest);
    else updateComposerSession({ composerCollapsed: hide });
  };

  useEffect(() => {
    if (disabled) {
      previousBudgetApply.current = budgetApplyVersion;

      return;
    }

    if (previousBudgetApply.current === budgetApplyVersion || spent) {
      return;
    }

    previousBudgetApply.current = budgetApplyVersion;
    if (!hasMessage) updateSession({ composerDraft: "Continue" });
    setShowContinuePrompt(true);

    if (collapsed) {
      focusAfterToggle.current = "input";
      if (inputRequest) setExpandedRequest(inputRequest);
      else updateComposerSession({ composerCollapsed: false });
    } else {
      input.current?.focus({ preventScroll: true });
    }
  }, [
    budgetApplyVersion,
    collapsed,
    disabled,
    hasMessage,
    inputRequest,
    spent,
    updateComposerSession,
    updateSession,
  ]);

  const send = async (delivery: Delivery) => {
    if (disabled || !task || spent || missing) return;

    await sendDraft(controller, task, delivery, () => {
      // Resume following at the gesture, so a later acknowledgement cannot
      // override a reader who scrolls away while delivery is pending.
      onSend?.();
      setShowContinuePrompt(false);
    });
  };

  const stop = async () => {
    if (disabled || !task) return;
    await stopTurn(controller, task);
  };

  const keys = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();

      const queue = event.metaKey || event.ctrlKey;

      // A worker waiting for input can't be steered, so every Enter queues.
      const delivery =
        mode === "idle" || (mode === "busy" && !queue) ? "steer" : "queue";

      controller.run(() => send(delivery));
    }
  };

  const stopButton = (
    <IconButton
      label="Stop the turn"
      icon="stop-solid"
      size={9}
      className="chat-icon-button"
      data-action="stop"
      disabled={disabled || busy}
      onClick={() => controller.run(stop)}
    />
  );

  return (
    <div
      ref={container}
      id="chat-composer-body"
      className="chat-composer"
      data-mode={mode}
      data-loading={disabled || undefined}
      aria-busy={disabled || sending || undefined}
    >
      {collapsed ? (
        <div className="chat-composer-toggle-row motion-swap">
          <Button
            ref={showComposer}
            variant="text"
            className="chat-composer-expand"
            aria-expanded={false}
            aria-controls="chat-composer-body"
            disabled={disabled}
            onClick={() => toggle(false)}
          >
            <Icon name="chevron-down" size={11} />
            <span>
              {missing
                ? "Show composer (checkout missing)"
                : expandLabel(
                    spent,
                    hasMessage || attachments.files.length > 0,
                  )}
            </span>
          </Button>
          {task && <TaskRunSettings task={task} />}
          {mode !== "idle" && stopButton}
          {pendingFeedback && <span role="status">{pendingFeedback}</span>}
        </div>
      ) : (
        <div className="chat-composer-body motion-swap">
          <DraftAttachments attachments={attachments} disabled={disabled} />
          <div className="chat-composer-input-row">
            <IconButton
              label="Hide composer"
              icon="chevron-down"
              size={11}
              className="chat-icon-button chat-composer-collapse"
              aria-expanded={true}
              aria-controls="chat-composer-body"
              disabled={disabled}
              onClick={() => toggle(true)}
            />
            <div
              className="chat-composer-box"
              ref={box}
              {...attachments.dropTarget}
            >
              <CommandMenu
                anchor={box}
                commands={commands}
                sessionId={sessionTaskId}
                onKeyDown={keys}
                textarea={{
                  ref: input,
                  id: "chat-composer",
                  "aria-label": "Message",
                  disabled,
                  "aria-describedby": descriptionIds(
                    spent && !missing ? undefined : "chat-composer-hint",
                    error ? "chat-composer-error" : undefined,
                  ),
                  rows: 1,
                  maxLength: 20000,
                  placeholder: `Work with ${provider}`,
                }}
              />
              <div className="chat-composer-actions">
                <AttachFilesButton
                  disabled={disabled}
                  onFiles={attachments.add}
                />
                {/* While a turn runs, an empty composer's button stops it. */}
                {sending ||
                mode === "idle" ||
                (mode === "busy" && hasMessage && !missing) ? (
                  <TooltipWrapper
                    label={
                      showContinuePrompt
                        ? "Press ENTER to continue"
                        : sendTooltip
                    }
                    triggerLabel={
                      showContinuePrompt ? continueLabel : undefined
                    }
                    open={showContinuePrompt ? true : undefined}
                    onOpenChange={
                      showContinuePrompt ? setShowContinuePrompt : undefined
                    }
                    popupClassName={
                      showContinuePrompt ? "chat-continue-tooltip" : undefined
                    }
                    arrow={showContinuePrompt}
                    sideOffset={showContinuePrompt ? 14 : undefined}
                  >
                    <Button
                      variant="primary"
                      className="chat-icon-button"
                      data-action="send"
                      aria-label={sending ? "Sending…" : continueLabel}
                      disabled={
                        disabled ||
                        busy ||
                        sending ||
                        !hasMessage ||
                        missing ||
                        Boolean(spent)
                      }
                      onClick={() => controller.run(() => send("steer"))}
                    >
                      {sending ? (
                        <LoadingSpinner />
                      ) : (
                        <Icon name="enter" size={12} />
                      )}
                    </Button>
                  </TooltipWrapper>
                ) : (
                  stopButton
                )}
              </div>
            </div>
          </div>
          <div className="chat-composer-meta chat-composer-field-feedback">
            <div role="status">
              <FormFieldHint
                id="chat-composer-hint"
                message={
                  missing
                    ? "Restore the missing checkout to send messages."
                    : (pendingFeedback ?? feedback)
                }
              />
            </div>
            {task && <TaskRunSettings task={task} />}
          </div>
        </div>
      )}
      <FormFieldError
        id="chat-composer-error"
        className="chat-error chat-composer-field-feedback"
        message={error}
      />
    </div>
  );
}
