import { getUiCapability } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { type Control } from "../../features/tasks/runtime/control.ts";
import { readHints, type HostAdapter } from "../host/host-adapter.ts";
import { delegationPanel } from "../panel/panel.ts";
import { dataDirectory } from "../service/environment.ts";
import { connectService } from "../service/launcher.ts";
import { packagePath, packageVersion } from "../service/runtime.ts";
import { holdPresence, serviceClient } from "../service/service-client.ts";
import { adminTokenPath } from "../service/token.ts";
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
  ) => Promise<string[]>;
}

/**
 * How long a proxied call may take: the folder picker waits for the user,
 * and message and update reads wait as long as they were asked to, plus a
 * margin.
 */
function serviceTimeout(name: string, args: Record<string, unknown>) {
  if (name === "app_browse_project") return 150000;

  if (name === "list_messages") {
    return Math.min(Number(args.wait_seconds) || 0, 50) * 1000 + 10000;
  }

  if (name === "app_wait_for_updates") {
    return Math.min(Number(args.wait_ms) || 0, 25000) + 10000;
  }

  return 30000;
}

/**
 * Forwards the directory hint. An older service with the same API version can
 * still serve the proxy while it drains, and it reads only
 * `X-Codex-Host-Directory`, so the proxy sends both names until the API
 * version changes.
 */
function hostDirectoryHeaders(directory?: string): Record<string, string> {
  if (!directory) return {};
  const value = encodeURIComponent(directory);

  return { "X-Host-Directory": value, "X-Codex-Host-Directory": value };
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

  // Start finding or launching the service now. Calls wait for it.
  service.connect().catch(() => {});

  const server = new McpServer(
    { name, version: packageVersion, icons: productGlyphIcons },
    { instructions: host.instructions, capabilities: host.capabilities },
  );

  const extended = new Set(await extend?.(server, serviceTool));

  for (const [tool, d] of Object.entries(tools)) {
    if (extended.has(tool)) continue;

    server.registerTool(
      tool,
      toolRegistration(d, host),
      async (
        args,
        extra: { _meta?: Record<string, unknown> },
      ): Promise<CallToolResult> => {
        const started = Date.now();

        // Hosts record proxy stderr. Messages can hold user content, so log only the outcome.
        const fail = (outcome: string) =>
          console.error(
            `Proxy tool failed: ${tool} ${outcome} after ${Date.now() - started} ms`,
          );

        try {
          const hints = readHints(host, extra._meta);

          const response = await postService(
            tool,
            withConversation(d.conversation, args, hints),
            serviceTimeout(tool, args),
            hostDirectoryHeaders(hints.directory),
          );

          const body = await response.json();

          if (!response.ok) {
            fail(`HTTP ${response.status}`);

            return toolError(
              body.error ?? "Service request failed",
              body.send_rejected === true,
            );
          }

          return {
            isError: false,
            content: [{ type: "text", text: JSON.stringify(body) }],
            structuredContent: toolStructuredContent(d, body.result),
          };
        } catch (error) {
          fail(error instanceof Error ? error.name : "NonError");

          return toolError(
            `Subagent extension service unavailable: ${String(error)}`,
          );
        }
      },
    );
  }

  /** Points a client that can't render the panel to the console. */
  async function consoleMessage(taskId?: string) {
    const url = new URL((await service.connect()).origin);
    url.searchParams.set("host", host.id);
    if (taskId) url.searchParams.set("dw_task", taskId);

    return `This client can't show the Delegated Work panel. Give the user this address to open in a browser: ${url.href}. They sign in with the admin token saved in ${adminTokenPath(dataDirectory())}, or the SUBAGENT_PLATFORM_TOKEN value when it is set.`;
  }

  const panel = delegationPanel(
    host,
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
        const opened = await panel.open(
          withConversation("panel", args, readHints(host, extra._meta)),
        );

        if (
          !host.panel.consoleFallback ||
          getUiCapability(server.server.getClientCapabilities())
        ) {
          return opened;
        }

        // Claude Code gives the model the structured content, so the message
        // goes there too.
        const nextStep = await consoleMessage(args.task_id);

        return {
          ...opened,
          content: [{ type: "text", text: nextStep }],
          structuredContent: {
            ...opened.structuredContent,
            next_step: nextStep,
          },
        };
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
