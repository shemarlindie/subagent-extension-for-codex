import { useEffect, useMemo, useState } from "react";

import type { TaskDeletionPreview } from "../../../../core/shared/tasks/deletion-contract.ts";
import { useController } from "../../../app/state/controller-context.tsx";
import { errorMessage } from "../../../shared/utils/error-message.ts";
import {
  deleteTasks,
  readDeletionPreview,
  type DeletionSelection,
} from "./task-deletion.ts";

/** Keeps the confirmation tied to the currently displayed removal list. */
export function useTaskDeletionPreview(
  tasks: DeletionSelection,
  includeSession: boolean,
  enabled = true,
) {
  const controller = useController();
  const selection = JSON.stringify(tasks);
  const [revision, setRevision] = useState(0);

  const request = useMemo(
    () => ({ selection, includeSession, revision, enabled }),
    [selection, includeSession, revision, enabled],
  );

  const [read, setRead] = useState<{
    request: typeof request;
    preview?: TaskDeletionPreview;
    error?: string;
  }>();

  useEffect(() => {
    if (!request.enabled) return;
    let cancelled = false;

    async function load() {
      const selected = JSON.parse(request.selection) as DeletionSelection;

      try {
        const preview = await readDeletionPreview(
          controller,
          selected,
          request.includeSession,
        );

        if (!cancelled) setRead({ request, preview });
      } catch (failure) {
        if (!cancelled) {
          setRead({
            request,
            error: errorMessage(failure),
          });
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [controller, request]);

  const current = read?.request === request;

  return {
    includeSession,
    preview: read?.request.selection === selection ? read.preview : undefined,
    checking: enabled && !current,
    error: current ? read.error : undefined,
    confirmation: current ? read.preview?.confirmation : undefined,
    reload: () => setRevision((value) => value + 1),
  };
}

/** A single task and an archive selection use the same reviewed removal request. */
export function useTaskRemoval(ids: string[], includeSession: boolean) {
  const controller = useController();
  const review = useTaskDeletionPreview(ids, includeSession);

  async function remove() {
    if (!review.confirmation) {
      throw new Error("Review the removal list before deleting.");
    }

    try {
      await deleteTasks(controller, ids, includeSession, review.confirmation);
    } catch (error) {
      review.reload();
      throw error;
    }
  }

  return { ...review, remove };
}
