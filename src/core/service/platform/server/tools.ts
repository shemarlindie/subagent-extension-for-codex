import type { InputAuthority, Task } from "../../../shared/tasks/model.ts";
import { privateTaskFields } from "../../../shared/tasks/task-list.ts";
import type { Control } from "../../features/tasks/runtime/control.ts";
import type { HostAdapter, HostHints } from "../host/host-adapter.ts";
import { taskPanelContext } from "../panel/panel-context.ts";
import { observeTool } from "./tool-logging.ts";
import { agentTools } from "./tools/agent-tools.ts";
import type { AnyTool, ConversationHints } from "./tools/definition.ts";
import { userTools } from "./tools/user-tools.ts";

/** Optional host conversation correlation is a UI scope, never an access grant. */
export function withConversation(
  hints: ConversationHints | undefined,
  args: Record<string, unknown>,
  host: HostHints = {},
) {
  if (
    hints === "panel" &&
    args.conversation_id !== null &&
    args.task_id === undefined &&
    args.host_directory === undefined &&
    host.directory !== undefined
  ) {
    args = { ...args, host_directory: host.directory };
  }

  // A selected task supplies its own scope; ambient chat hints cannot constrain it.
  if (
    !hints ||
    args.conversation_id !== undefined ||
    (hints === "panel" && args.task_id !== undefined)
  ) {
    return args;
  }

  const session = host.conversation;

  return session?.trim() && session.length <= 256
    ? { ...args, conversation_id: session }
    : args;
}

/**
 * The task tools for a request from `host`, which supplies the default
 * provider. They include the host's own tools unless `hostTools` is false.
 */
export function definitions(
  c: Control,
  owner: string,
  authority: InputAuthority = "parent",
  host?: HostAdapter,
  hostTools = true,
): Record<string, AnyTool> {
  const context = { c, owner, authority, host, hostTools };
  const agent = agentTools(context);

  const tools: Record<string, AnyTool> = { ...agent };

  for (const [name, d] of Object.entries(userTools(context, agent))) {
    tools[name] = { ...d, userOnly: true };
  }

  return tools;
}

/** A task tool's MCP registration, shared by the HTTP and stdio servers. */
export function toolRegistration(d: AnyTool, host: HostAdapter) {
  const panel = d.panel ? host.panel : undefined;

  return {
    description: d.description,
    inputSchema: d.schema,
    ...(d.outputSchema ? { outputSchema: d.outputSchema } : {}),
    annotations: {
      readOnlyHint: d.readOnly === true,
      destructiveHint: d.destructive === true,
      openWorldHint: d.openWorld === true,
    },
    // Host metadata comes first, so it can't replace the core `ui` entry.
    _meta: {
      ...panel?.taskToolMeta,
      ui: {
        visibility: d.userOnly
          ? (["app"] as const)
          : (["model", "app"] as const),
        ...(panel ? { resourceUri: panel.uri } : {}),
      },
    },
  };
}

/** Omit withdrawn messages and private recovery state from tool results. */
export function withoutPrivateTaskState(result: unknown) {
  if (
    result &&
    typeof result === "object" &&
    Object.keys(privateTaskFields).some((key) => key in result)
  ) {
    return { ...result, ...privateTaskFields };
  }

  return result;
}

/** Report a tool failure to the host, including a proven rejection when a send can be retried. */
export function toolError(text: string, sendRejected = false) {
  return {
    isError: true,
    ...(sendRejected && { _meta: { send_rejected: true } }),
    content: [{ type: "text" as const, text }],
  };
}

/**
 * A tool result's structured content. A declared output schema describes the
 * result itself; panel tools add the context that selects the new task.
 */
export function toolStructuredContent(d: AnyTool, result: unknown) {
  if (d.outputSchema) return result as Record<string, unknown>;

  return {
    result,
    ...(d.panel
      ? { ...taskPanelContext(result as Task), tasks: [result] }
      : {}),
  };
}

export async function callTool(
  c: Control,
  owner: string,
  name: string,
  args: unknown,
  authority: InputAuthority = "parent",
  hostDirectory?: string,
  host?: HostAdapter,
  userRoute = false,
) {
  const tools = definitions(c, owner, authority, host);
  const d = Object.hasOwn(tools, name) ? tools[name] : undefined;

  return observeTool(
    d ? name : "unknown",
    async () => {
      if (userRoute && !d?.userOnly) throw new Error("Unknown user tool");

      if (d?.userOnly && authority !== "user") {
        throw new Error("User tools require a user interface");
      }

      if (!d) throw new Error("Unknown tool");

      return withoutPrivateTaskState(
        await d.run(d.schema.parse(args ?? {}), hostDirectory),
      );
    },
    d?.readOnly === true,
  );
}
