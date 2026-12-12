import {
  folderTrustHelp,
  type TrustPrompt,
} from "../../../../../core/shared/projects/folder-trust.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Card } from "../../ui/card.tsx";
import { Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { dismissNotice, noticeDismissed } from "./dismissed-notices.ts";

const TRUST_NOTICES = "dw_dismissed_folder_trust";

/** Offers to trust an undecided folder from the task that needs it. */
export function FolderTrustNotice({ task }: { task: Task }) {
  const { controller, local, state } = view();

  const registered = state.projects.some(
    ({ repository, kind }) =>
      repository === task.repository && kind === "repository",
  );

  if (
    !task.folder_trust_pending ||
    !task.workspace ||
    task.workspace_removed ||
    !registered ||
    noticeDismissed(TRUST_NOTICES, task.id)
  ) {
    return null;
  }

  const key = `trust:${task.id}`;
  const error = local.get<string | undefined>(key, undefined);

  const trust = async () => {
    const result = await controller.tool<TrustPrompt>("app_trust_task_folder", {
      task_id: task.id,
    });

    local.set(key, result.error);
    if (!result.error) await controller.refresh();
  };

  return (
    <Card tone="info">
      <Text weight="semibold">Trust this folder in Codex?</Text>
      <Text wrap="truncate-middle">{task.repository}</Text>
      <Help>{folderTrustHelp}</Help>
      {error && <Failure>{error}</Failure>}
      <Actions>
        <Action
          id="trust-dismiss"
          label="Dismiss"
          quiet
          onPress={() => dismissNotice(TRUST_NOTICES, task.id)}
        />
        <Action id="trust-folder" label="Trust folder" onPress={trust} />
      </Actions>
    </Card>
  );
}
