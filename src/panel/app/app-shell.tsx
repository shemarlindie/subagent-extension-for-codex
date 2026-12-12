import { useEffect, useInsertionEffect } from "react";

import { LoginForm } from "../features/auth/login-form.tsx";
import { InlinePreview } from "../features/tasks/list/inline-preview.tsx";
import { useUnreadTitle } from "../features/tasks/unread/use-unread-title.ts";
import { ActionFailureBanner } from "../shared/components/action-failure/action-failure-banner.tsx";
import { Presence } from "../shared/components/motion/presence.tsx";
import { Notice } from "../shared/components/notice/notice.tsx";
import { DialogHost } from "../shared/dialogs/dialog-host.tsx";
import { trackIdleScrollbars } from "../shared/utils/idle-scrollbars.ts";
import { PageOutlet } from "./navigation/page-outlet.tsx";
import { isSettingsPageDialog } from "./navigation/pages.ts";
import { useController, useSnapshot } from "./state/controller-context.tsx";
import { narrowInspectorShown } from "./state/selection.ts";
import type { Snapshot } from "./state/types.ts";
import { TaskArrivalToast } from "./task-arrival-toast.tsx";
import { UndoToast } from "./undo-toast.tsx";
import { useUndoShortcuts } from "./use-undo-shortcuts.ts";

type BodyLayoutState = Pick<
  Snapshot,
  "selected" | "browsing" | "newTask" | "host"
>;

/** Whether the panel shows only the inline preview of an embedded host. */
function isCompact(state: Pick<Snapshot, "host">, embedded: boolean) {
  return embedded && state.host.displayMode === "inline";
}

/**
 * Sets the body attributes the layout styles key off. Bootstrap applies them
 * before the first render, so no layout is measured or painted without them.
 */
export function applyBodyLayout(state: BodyLayoutState, embedded: boolean) {
  const { dataset } = document.body;
  dataset.selected = String(narrowInspectorShown(state));
  dataset.displayMode = state.host.displayMode;
  dataset.expandedPanel = String(!isCompact(state, embedded));
}

export function AppShell() {
  const controller = useController();
  const { embedded } = controller.transport;

  const { selected, browsing, newTask, host, error, dialog } = useSnapshot([
    "selected",
    "browsing",
    "newTask",
    "host",
    "error",
    "dialog",
  ]);

  const compact = isCompact({ host }, embedded);
  // The open dialog shows action failures in its place.
  const modal = Boolean(dialog) && !isSettingsPageDialog(dialog);
  useEffect(() => trackIdleScrollbars(document), []);
  useUnreadTitle();
  useUndoShortcuts();

  // Apply the layout before the revealed inspector measures its scroll position.
  useInsertionEffect(
    () => applyBodyLayout({ selected, browsing, newTask, host }, embedded),
    [selected, browsing, newTask, host, embedded],
  );

  return (
    <>
      {compact ? (
        <InlinePreview />
      ) : (
        <>
          <Presence show={Boolean(error)}>
            {error && (
              <Notice
                id="error"
                className="context-error"
                tone="error"
                message={<span role="alert">{error}</span>}
              />
            )}
          </Presence>
          {!modal && <ActionFailureBanner />}
          {/* Toasts share one stack at the top: a new task, then undo. */}
          <div className="toast-stack">
            <TaskArrivalToast />
            <UndoToast />
          </div>
          <PageOutlet />
          <LoginForm />
        </>
      )}
      <DialogHost suspended={compact} />
    </>
  );
}
