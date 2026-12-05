import {
  McpUiHostStylesSchema,
  PostMessageTransport,
} from "@modelcontextprotocol/ext-apps";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function filterHostContext(context: unknown) {
  if (!isRecord(context) || !isRecord(context.styles)) return context;

  const variables = context.styles.variables;
  if (!isRecord(variables)) return context;

  const supportedVariables = Object.fromEntries(
    Object.entries(variables).filter(
      ([key, value]) =>
        McpUiHostStylesSchema.safeParse({ variables: { [key]: value } })
          .success,
    ),
  );

  if (
    Object.keys(supportedVariables).length === Object.keys(variables).length
  ) {
    return context;
  }

  return {
    ...context,
    styles: { ...context.styles, variables: supportedVariables },
  };
}

/** Remove style keys the installed SDK schema cannot parse before it sees host context. */
export function filterUnsupportedHostStyleVariables(
  message: JSONRPCMessage,
): JSONRPCMessage {
  const record = message as unknown as Record<string, unknown>;

  if (isRecord(record.result) && "hostContext" in record.result) {
    return {
      ...record,
      result: {
        ...record.result,
        hostContext: filterHostContext(record.result.hostContext),
      },
    } as unknown as JSONRPCMessage;
  }

  if (
    record.method === "ui/notifications/host-context-changed" &&
    "params" in record
  ) {
    return {
      ...record,
      params: filterHostContext(record.params),
    } as unknown as JSONRPCMessage;
  }

  return message;
}

/** App-side transport that makes host style additions forward-compatible. */
export class HostContextCompatibilityTransport extends PostMessageTransport {
  override start() {
    const receive = this.onmessage;

    if (receive) {
      this.onmessage = (message, extra) =>
        receive(filterUnsupportedHostStyleVariables(message), extra);
    }

    return super.start();
  }
}
