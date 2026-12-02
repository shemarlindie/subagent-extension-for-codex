import { useEffect, useRef, useState } from "react";

import type { ProviderCommand } from "../../../../../core/shared/providers/types.ts";
import type { Task } from "../../../../../core/shared/tasks/model.ts";
import { useController } from "../../../../app/state/controller-context.tsx";
import { useSessionState } from "../../../../app/state/session/use-session-state.ts";

/**
 * The task's slash commands, read when the draft in `sessionId` first starts a
 * command and kept for the task while the composer stays mounted. Until they
 * arrive, or if the read fails, there are none and the composer works as usual.
 */
export function useTaskCommands(
  task: Pick<Task, "id" | "folder_trust_pending"> | undefined,
  sessionId: string,
) {
  const taskId = task?.id;
  const controller = useController();

  const [typing] = useSessionState("task", sessionId, (state) =>
    state.composerDraft.startsWith("/"),
  );

  const [read, setRead] = useState<{
    key: string;
    commands: ProviderCommand[];
  }>();

  const key = JSON.stringify([taskId, task?.folder_trust_pending]);
  const requested = useRef<string>(undefined);

  useEffect(() => {
    if (!taskId || !typing || requested.current === key) return;
    requested.current = key;

    controller
      .tool<{ commands: ProviderCommand[] }>("app_list_commands", {
        task_id: taskId,
      })
      .then(
        ({ commands }) => {
          if (requested.current === key) setRead({ key, commands });
        },
        () => {
          // A later command tries again.
          if (requested.current === key) requested.current = undefined;
        },
      );
  }, [controller, key, taskId, typing]);

  return read && read.key === key ? read.commands : [];
}
