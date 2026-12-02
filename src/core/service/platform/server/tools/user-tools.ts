import { z } from "zod";

import { panelAttachmentsSchema } from "../../../../shared/attachments/model.ts";
import { folderDecision } from "../../../../shared/projects/folder-trust.ts";
import { budgetRaiseSchema } from "../../../../shared/tasks/model.ts";
import { autoRegisterChatProject } from "../../../features/projects/chat-project.ts";
import { FolderTrustRequired } from "../../../features/providers/folder-trust.ts";
import { aboutInfo, openDataDirectory } from "../../service/about.ts";
import { activityTools } from "./activity-tools.ts";
import type { agentTools } from "./agent-tools.ts";
import { taskId, tool, type ToolContext } from "./definition.ts";
import { panelTimingTool } from "./panel-timing-tool.ts";
import { panelViewTools } from "./panel-view-tools.ts";
import { pendingUpdateTools } from "./pending-update-tools.ts";
import { projectTools } from "./project-tools.ts";
import { queueTools } from "./queue-tools.ts";
import { settingsTransferTools } from "./settings-transfer-tools.ts";
import { taskLifecycleTools } from "./task-lifecycle-tools.ts";

/**
 * App-only tools, named with an `app_` prefix, including the host's own. The
 * panel and host call them on the user's behalf. `callTool` refuses them to
 * other callers. Several extend an agent tool with user authority.
 */
export function userTools(
  context: ToolContext,
  tools: ReturnType<typeof agentTools>,
) {
  const { c, owner, hostDirectory, host } = context;

  return {
    app_get_about: tool({
      readOnly: true,
      description:
        "User interface only: extension build, SDK versions and local runtime diagnostics.",
      schema: z.object({ refresh: z.boolean().default(false) }),
      run: ({ refresh }) => aboutInfo(c, refresh),
    }),
    app_open_data_directory: tool({
      description:
        "User interface only: open the service data directory in the service host's file manager.",
      schema: z.strictObject({}),
      run: () => openDataDirectory(),
    }),
    ...host?.tools(context),
    ...projectTools(c, owner),
    app_start_task: tool({
      ...tools.start_task,
      schema: tools.start_task.schema.extend({
        attachments: panelAttachmentsSchema,
        folder_trust: z.union([z.literal(true), folderDecision]).optional(),
      }),
      // The panel already shows the new task, so it opens no inline panel.
      panel: false,
      description:
        "User interface only: create a task with the user-selected native permission mode.",
      run: async (a) => {
        await autoRegisterChatProject(c, owner, hostDirectory, a.repository);

        const { folder_trust, ...input } = a;

        try {
          return await c.start(
            owner,
            { ...input, conversation_id: input.conversation_id ?? undefined },
            "user",
            folder_trust,
          );
        } catch (error) {
          if (error instanceof FolderTrustRequired) return error.prompt;
          throw error;
        }
      },
    }),
    app_send_message: tool({
      ...tools.send_message,
      schema: tools.send_message.schema.extend({
        attachments: panelAttachmentsSchema,
      }),
      description:
        "User interface only: send the user's message to a task, as send_message does.",
      run: async (a) => {
        const sent = await c.send(owner, a.task_id, a.message, "user", {
          delivery: a.delivery,
          budget: a.budget,
          request_id: a.request_id,
          attachments: a.attachments,
        });

        return {
          message_id: sent.message_id,
          state: sent.state,
          status: sent.task.status,
        };
      },
    }),
    app_list_commands: tool({
      readOnly: true,
      description:
        "User interface only: the slash commands the task's session offers, for composer suggestions. Commands a task refuses are left out.",
      schema: taskId,
      run: async (a) => ({ commands: await c.commands(owner, a.task_id) }),
    }),
    app_raise_budget: tool({
      description:
        "User interface only: apply higher task budget limits without sending a message or starting a turn. Each limit can only increase or be set to null to remove the limit.",
      schema: taskId.extend({ budget: budgetRaiseSchema }),
      run: (a) => {
        const task = c.applyBudget(owner, a.task_id, a.budget);

        return { budget: task.budget, status: task.status };
      },
    }),
    ...panelViewTools(c, owner),
    ...queueTools(c, owner),
    app_submit_input: tool({
      ...tools.submit_input,
      description:
        "User interface only: submit the user decision for the exact pending request.",
      run: (a) =>
        c.input(
          owner,
          a.task_id,
          a.request_id,
          a.approved,
          a.input,
          a.message,
          "user",
        ),
    }),
    app_update_settings: tool({
      ...tools.update_settings,
      description:
        "User interface only: save delegation defaults, including native permission mode and approval decision maker.",
      run: (a) => c.settings.update(owner, a, "user"),
    }),
    ...settingsTransferTools(c.settings, owner),
    ...activityTools(c, owner),
    app_record_timing: panelTimingTool(),
    ...taskLifecycleTools(c, owner),
    ...pendingUpdateTools(c, owner),
  };
}
