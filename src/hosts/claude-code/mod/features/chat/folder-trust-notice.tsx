import {
  folderTrustHelp,
  type TrustPrompt,
} from "../../../../../core/shared/projects/folder-trust.ts";
import { registeredRepository } from "../../../../../panel/features/projects/selectors.ts";
import { TRUST_NOTICES } from "../../../../../panel/features/tasks/chat/notice-keys.ts";
import type { Task } from "../../../../../panel/features/tasks/types.ts";
import { Action } from "../../ui/action.tsx";
import { Actions } from "../../ui/actions.tsx";
import { Text } from "../../ui/elements.ts";
import { Failure, Help } from "../../ui/feedback.tsx";
import { Notice } from "../../ui/notice.tsx";
import { view } from "../../ui/view.ts";
import { dismissNotice, noticeDismissed } from "./dismissed-notices.ts";

/** Offers to trust an undecided folder from the task that needs it. */
export function FolderTrustNotice({ task }: { task: Task }) {
  const { controller, local, state } = view();

  const registered = registeredRepository(state.projects, task.repository);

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
  const error = local.get<string>(key);

  const trust = async () => {
    const result = await controller.tool<TrustPrompt>("app_trust_task_folder", {
      task_id: task.id,
    });

    local.set(key, result.error);
    if (!result.error) await controller.refresh();
  };

  return (
    <Notice tone="plain" heading="Trust this folder in Codex?">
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
    </Notice>
  );
}
