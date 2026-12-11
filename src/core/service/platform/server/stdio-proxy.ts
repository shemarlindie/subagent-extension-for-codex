import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { type Control } from "../../features/tasks/runtime/control.ts";
import { readHints, type HostAdapter } from "../host/host-adapter.ts";
import { delegationPanel } from "../panel/panel.ts";
import { connectService } from "../service/launcher.ts";
import { hostDirectoryHeaders, serviceTimeout } from "../service/proxy-call.ts";
import { packagePath, packageVersion } from "../service/runtime.ts";
import { holdPresence, serviceClient } from "../service/service-client.ts";
import { productGlyphIcons } from "./product-glyph.ts";
import {
  definitions,
  toolError,
  toolRegistration,
  toolStructuredContent,
  withConversation,
} from "./tools.ts";

/** Calls a service tool and returns its result, throwing its error. */
export type ServiceToolCall = <T = unknown>(
  name: string,
  args: Record<string, unknown>,
  fallback?: string,
) => Promise<T>;

/** A proxied tool call's outcome, as the service answered it. */
type ProxyToolReply =
  | { ok: true; result: unknown }
  | { ok: false; error: string; sendRejected: boolean };

/**
 * Calls one of the proxy's tools as the host would, with the hints in its
 * metadata, user tools included. Rejects when the service can't be reached.
 */
export type ProxyToolCall = (
  tool: string,
  args: Record<string, unknown>,
  meta?: Record<string, unknown>,
) => Promise<ProxyToolReply>;

export interface StdioProxyOptions {
  host: HostAdapter;
  /** The MCP server name the host shows. */
  name: string;
  /**
   * Registers the host's own proxy tools and resources before the server
   * connects. Returns the names of the tool API tools it registered, which the
   * proxy leaves alone.
   */
  extend?: (
    server: McpServer,
    serviceTool: ServiceToolCall,
    proxyTool: ProxyToolCall,
  ) => Promise<string[]>;
}

/**
 * Runs the stdio MCP server a host starts from its plugin. It finds or
 * launches the shared service and forwards every tool call to its tool API,
 * with the hints the host attached.
 */
export async function runStdioProxy({ host, name, extend }: StdioProxyOptions) {
  const service = serviceClient(async () => {
    const connection = await connectService();
    holdPresence(connection);

    return connection;
  });

  // Definitions supply schemas only; the proxy forwards calls to the service.
  const tools = definitions({} as Control, "local", "parent", host);

  /** Forwards a tool call to the service's tool API, naming the host. */
  function postService(
    tool: string,
    body: unknown,
    timeout: number,
    headers: Record<string, string> = {},
  ) {
    return service.post(
      `${tools[tool]?.userOnly ? "user-tools" : "tools"}/${tool}`,
      body,
      {
        timeout,
        headers: { ...headers, "X-Host": host.id },
        readOnly: tools[tool]?.readOnly === true,
      },
    );
  }

  const serviceTool: ServiceToolCall = async <T>(
    tool: string,
    args: Record<string, unknown>,
    fallback = "Service request failed",
  ) => {
    const response = await postService(tool, args, 30000);
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? fallback);

    return body.result as T;
  };

  const proxyTool: ProxyToolCall = async (tool, args, meta) => {
    const d = tools[tool];

    if (!d) {
      return { ok: false, error: `Unknown tool: ${tool}`, sendRejected: false };
    }

    const started = Date.now();

    // Hosts record proxy stderr. Messages can hold user content, so log only the outcome.
    const fail = (outcome: string) =>
      console.error(
        `Proxy tool failed: ${tool} ${outcome} after ${Date.now() - started} ms`,
      );

    try {
      const hints = readHints(host, meta);

      const response = await postService(
        tool,
        withConversation(d.conversation, args, hints),
        serviceTimeout(tool, args),
        hostDirectoryHeaders(hints.directory),
      );

      const body = await response.json();
      if (response.ok) return { ok: true, result: body.result };
      fail(`HTTP ${response.status}`);

      return {
        ok: false,
        error: body.error ?? "Service request failed",
        sendRejected: body.send_rejected === true,
      };
    } catch (error) {
      fail(error instanceof Error ? error.name : "NonError");
      throw error;
    }
  };

  // Start finding or launching the service now. Calls wait for it.
  service.connect().catch(() => {});

  const server = new McpServer(
    { name, version: packageVersion, icons: productGlyphIcons },
    { instructions: host.instructions, capabilities: host.capabilities },
  );

  const extended = new Set(await extend?.(server, serviceTool, proxyTool));

  for (const [tool, d] of Object.entries(tools)) {
    if (extended.has(tool)) continue;
    // Only an embedded panel needs the user's tools and its own context.
    if (!host.panel && (d.userOnly || d.conversation === "panel")) continue;

    server.registerTool(
      tool,
      toolRegistration(d, host),
      async (
        args,
        extra: { _meta?: Record<string, unknown> },
      ): Promise<CallToolResult> => {
        try {
          const reply = await proxyTool(tool, args, extra._meta);
          if (!reply.ok) return toolError(reply.error, reply.sendRejected);

          return {
            isError: false,
            content: [
              { type: "text", text: JSON.stringify({ result: reply.result }) },
            ],
            structuredContent: toolStructuredContent(d, reply.result),
          };
        } catch (error) {
          return toolError(
            `Subagent extension service unavailable: ${String(error)}`,
          );
        }
      },
    );
  }

  if (host.panel) {
    const panel = delegationPanel(
      host.panel,
      packagePath("dist/app.html"),
      undefined,
      (args) =>
        serviceTool("get_panel_context", args, "Panel context unavailable"),
    );

    server.registerTool(
      panel.name,
      panel.tool,
      async (args, extra): Promise<CallToolResult> => {
        try {
          return await panel.open(
            withConversation("panel", args, readHints(host, extra._meta)),
          );
        } catch (error) {
          return toolError(String(error));
        }
      },
    );

    server.registerResource(panel.title, panel.uri, panel.resource, panel.read);

    server.registerTool(
      panel.global.name,
      panel.global.tool,
      async (): Promise<CallToolResult> => {
        try {
          return await panel.global.open();
        } catch (error) {
          return toolError(String(error));
        }
      },
    );
  }

  // JSON parse errors can quote the message, which can hold user content.
  server.server.onerror = (error) =>
    console.error(
      `Proxy transport error: ${error instanceof SyntaxError ? "invalid JSON" : error.message}`,
    );

  // The transport closes and stops reading once a message passes its buffer
  // limit, 10 MiB by default. Accept what the service's 70 MB tool routes take.
  await server.connect(
    new StdioServerTransport(process.stdin, process.stdout, {
      maxBufferSize: 70 * 1024 * 1024,
    }),
  );

  // Hosts record MCP server stderr, so these lines show how the proxy ended.
  function stdinClosed() {
    console.error("Proxy stopping: stdin closed");
    // The host closes stdin to stop the proxy. The presence stream would
    // otherwise keep it running.
    process.exit(0);
  }

  process.stdin.once("end", stdinClosed);
  process.stdin.once("close", stdinClosed);

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      console.error(`Proxy stopping: ${signal}`);
      // The handler is gone now, so the signal ends the process as usual.
      process.kill(process.pid, signal);
    });
  }
}
