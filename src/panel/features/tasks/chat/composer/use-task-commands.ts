import { useEffect, useState } from "react";

import type { ProviderCommand } from "../../../../../core/shared/providers/types.ts";
import { useController } from "../../../../app/state/controller-context.tsx";
import { useSessionState } from "../../../../app/state/session/use-session-state.ts";

/** Refresh workspace commands when the user starts a new slash draft. */
export function useTaskCommands(taskId: string | undefined, sessionId: string) {
  const controller = useController();

  const [typing] = useSessionState("task", sessionId, (state) =>
    state.composerDraft.startsWith("/"),
  );

  const [read, setRead] = useState<{
    taskId: string;
    commands: ProviderCommand[];
  }>();

  useEffect(() => {
    if (!taskId || !typing) {
      setRead(undefined);

      return;
    }

    let current = true;

    controller
      .tool<{ commands: ProviderCommand[] }>("app_list_commands", {
        task_id: taskId,
      })
      .then(
        ({ commands }) => {
          if (current) setRead({ taskId, commands });
        },
        () => {
          if (current) setRead(undefined);
        },
      );

    return () => {
      current = false;
    };
  }, [controller, taskId, typing]);

  return read && read.taskId === taskId ? read.commands : [];
}
