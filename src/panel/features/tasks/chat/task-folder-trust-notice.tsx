import { useLayoutEffect, useRef, useState } from "react";

import {
  folderTrustHelp,
  type TrustPrompt,
} from "../../../../core/shared/projects/folder-trust.ts";
import {
  useController,
  useSnapshot,
} from "../../../app/state/controller-context.tsx";
import { Button } from "../../../shared/components/button/button.tsx";
import { CopyableCode } from "../../../shared/components/command-line/copyable-code.tsx";
import { Icon } from "../../../shared/components/icons/icons.tsx";
import { errorMessage } from "../../../shared/utils/error-message.ts";
import { useDismissedNotices } from "./timeline/dismissed-notices.ts";

interface TaskFolderTrustNoticeProps {
  taskId: string;
  repository: string;
}

function focusComposer(node: HTMLDivElement | null) {
  if (!node?.contains(document.activeElement)) return;

  const composer = node
    .closest(".chat-footer")
    ?.querySelector(".chat-composer");

  (
    composer?.querySelector<HTMLElement>("textarea, [contenteditable=true]") ??
    composer?.querySelector("button")
  )?.focus();
}

/** An undecided folder can be trusted from the task where the user first sees it. */
export function TaskFolderTrustNotice({
  taskId,
  repository,
}: TaskFolderTrustNoticeProps) {
  const controller = useController();

  const registered = useSnapshot((state) =>
    state.projects.some(
      (row) => row.repository === repository && row.kind === "repository",
    ),
  );

  const [dismissed, dismiss] = useDismissedNotices("dw_dismissed_folder_trust");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<TrustPrompt["folder_trust"]>();
  const card = useRef<HTMLDivElement>(null);
  const visible = registered && !dismissed.has(taskId);

  useLayoutEffect(() => {
    const node = card.current;

    return () => {
      focusComposer(node);
    };
  }, [visible]);

  function dismissNotice() {
    if (busy) return;
    focusComposer(card.current);
    dismiss(taskId);
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");

    try {
      const result = await controller.tool<TrustPrompt>(
        "app_trust_task_folder",
        { task_id: taskId },
      );

      if (result.error) {
        setReview(result.folder_trust);
        setError(result.error);
      } else {
        await controller.refresh();
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return null;

  return (
    <div ref={card} className="task-folder-trust">
      <div className="task-folder-trust-header">
        <strong>
          <Icon name="shield-check" size={14} /> Trust this folder in Codex?
        </strong>
        <div className="task-folder-trust-actions">
          <Button variant="text" aria-disabled={busy} onClick={dismissNotice}>
            Dismiss
          </Button>
          <Button aria-disabled={busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Trust folder"}
          </Button>
        </div>
      </div>
      <CopyableCode text={repository} copyLabel="Copy folder path" />
      <p>{folderTrustHelp}</p>
      {review && (
        <p>
          Current status: {review.effective ?? "undecided"}
          {review.source && review.source !== repository && (
            <>
              {" "}
              (inherited from <code>{review.source}</code>)
            </>
          )}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
