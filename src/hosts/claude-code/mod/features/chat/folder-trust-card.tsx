import {
  folderTrustHelp,
  type TrustPrompt,
} from "../../../../../core/shared/projects/folder-trust.ts";
import { registeredRepository } from "../../../../../panel/features/projects/selectors.ts";
import { TRUST_NOTICES } from "../../../../../panel/features/tasks/chat/notice-keys.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { ActionCard } from "../../ui/action-card.tsx";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { view } from "../../ui/view.ts";
import { dismissNotice, noticeDismissed } from "./dismissed-notices.ts";

/** Whether the task waits on a trust choice the user hasn't dismissed. */
export function needsFolderTrust(task: Task) {
  const { projects } = view().state;

  return Boolean(
    task.folder_trust_pending &&
    task.workspace &&
    !task.workspace_removed &&
    registeredRepository(projects, task.repository) &&
    !noticeDismissed(TRUST_NOTICES, task.id),
  );
}

type FolderTrustCardProps = {
  task: Task;
  /** Shows the card's own heading. Under a tab, the tab names the card. */
  titled: boolean;
};

/** Offers to trust an undecided folder from the task that needs it. */
export function FolderTrustCard({ task, titled }: FolderTrustCardProps) {
  const { controller, local } = view();
  const key = `trust:${task.id}`;
  const error = local.get<string>(key);

  const trust = async () => {
    const result = await controller.tool<TrustPrompt>("app_trust_task_folder", {
      task_id: task.id,
    });

    local.set(key, result.error);
    if (!result.error) await controller.refresh();
  };

  return (
    <ActionCard {...(titled && { title: "Trust this folder in Codex?" })}>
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
    </ActionCard>
  );
}
