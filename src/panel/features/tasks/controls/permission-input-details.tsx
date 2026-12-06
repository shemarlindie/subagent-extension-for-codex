import { z } from "zod";

import type { Task } from "../../../app/state/types.ts";

type PermissionRequest = NonNullable<Task["pending_input"]>;

// The input `approveMcpTool` stores for a Codex MCP tool confirmation.
const mcpToolInput = z.object({
  server: z.string(),
  tool: z.string(),
  arguments: z
    .array(z.object({ name: z.string(), value: z.unknown() }))
    .optional(),
});

function labelFor(key: string) {
  return key
    .replaceAll(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function isCommandKey(key: string) {
  return key === "command" || key.endsWith("_command");
}

function PermissionValue({
  value,
  command = false,
}: {
  value: unknown;
  command?: boolean;
}) {
  if (typeof value === "string") {
    return command ? (
      <pre className="permission-command">
        <code>{value}</code>
      </pre>
    ) : (
      <div className="permission-value-text">{value}</div>
    );
  }

  if (value === null || typeof value !== "object") {
    return <code className="permission-scalar">{String(value)}</code>;
  }

  if (Array.isArray(value)) {
    return value.length ? (
      <ul className="permission-value-list">
        {value.map((item, index) => (
          <li key={index}>
            <PermissionValue value={item} command={command} />
          </li>
        ))}
      </ul>
    ) : (
      <span className="permission-empty">Empty list</span>
    );
  }

  const entries = Object.entries(value);

  return entries.length ? (
    <dl className="permission-nested-details">
      {entries.map(([key, nested]) => (
        <div key={key}>
          <dt>{labelFor(key)}</dt>
          <dd>
            <PermissionValue value={nested} command={isCommandKey(key)} />
          </dd>
        </div>
      ))}
    </dl>
  ) : (
    <span className="permission-empty">Empty object</span>
  );
}

/**
 * Shows a Codex MCP tool request compactly: server and tool only when the
 * native message does not already name them, and one `name = value` line per
 * argument.
 */
function McpToolDetails({
  input: { server, tool, arguments: args = [] },
  message,
}: {
  input: z.infer<typeof mcpToolInput>;
  message?: string;
}) {
  const named = !!message?.includes(server) && message.includes(tool);
  if (named && !args.length) return null;

  return (
    <div className="permission-mcp-details">
      {!named && (
        <p className="permission-mcp-target">
          Server <code>{server}</code> · Tool <code>{tool}</code>
        </p>
      )}
      {args.length > 0 && (
        <ul className="permission-mcp-arguments" aria-label="Arguments">
          {args.map(({ name, value }, index) => (
            <li key={index}>
              <code>{name}</code> ={" "}
              {typeof value === "string" ? value : JSON.stringify(value)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PermissionInputDetails({
  request: { tool, input, presentation },
}: {
  request: PermissionRequest;
}) {
  const mcpTool = tool === "Codex MCP tool" && mcpToolInput.safeParse(input);

  if (mcpTool && mcpTool.success) {
    return (
      <McpToolDetails
        input={mcpTool.data}
        message={presentation?.description}
      />
    );
  }

  const entries = Object.entries(input);

  if (!entries.length) {
    return <p className="permission-empty">No additional details provided.</p>;
  }

  return (
    <dl className="permission-details" aria-label="Permission request details">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt className={key === "description" ? "visually-hidden" : ""}>
            {labelFor(key)}
          </dt>
          <dd>
            {key === "description" && typeof value === "string" ? (
              <div className="permission-request-description">{value}</div>
            ) : (
              <PermissionValue value={value} command={isCommandKey(key)} />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
