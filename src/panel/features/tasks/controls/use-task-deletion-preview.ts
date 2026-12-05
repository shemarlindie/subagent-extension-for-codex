import { useEffect, useMemo, useState } from "react";

import { taskDeletionPreviewSchema } from "../../../../core/shared/tasks/deletion-contract.generated.ts";
import type { TaskDeletionPreview } from "../../../../core/shared/tasks/deletion-contract.ts";
import { useController } from "../../../app/state/controller-context.tsx";

type DeletionSelection = string[] | { repository: string };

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
        const result = await controller.tool<unknown>(
          "app_preview_task_deletion",
          {
            ...(Array.isArray(selected) ? { task_ids: selected } : selected),
            delete_agent_task: request.includeSession,
          },
        );

        const parsed = taskDeletionPreviewSchema.safeParse(result);

        if (!parsed.success) {
          throw new Error(
            "The removal list could not be verified. Refresh it before deleting.",
          );
        }

        if (!cancelled) setRead({ request, preview: parsed.data });
      } catch (failure) {
        if (!cancelled) {
          setRead({
            request,
            error:
              failure instanceof Error
                ? failure.message
                : "The removal list could not be verified.",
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
      await controller.tool("app_delete_tasks", {
        task_ids: ids,
        delete_agent_task: includeSession,
        confirmation: review.confirmation,
      });
    } catch (error) {
      review.reload();
      throw error;
    }
  }

  return { ...review, remove };
}
