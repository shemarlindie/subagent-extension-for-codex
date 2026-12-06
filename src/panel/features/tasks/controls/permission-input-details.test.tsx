// @vitest-environment jsdom
import assert from "node:assert/strict";

import { cleanup, render } from "@testing-library/react";
import { onTestFinished, test } from "vitest";

import type { Task } from "../../../app/state/types.ts";
import { PermissionInputDetails } from "./permission-input-details.tsx";

const mcpRequest = (description: string) =>
  ({
    id: "mcp-1",
    tool: "Codex MCP tool",
    kind: "permission",
    presentation: { description, approveLabel: "Approve once" },
    input: {
      server: "notes",
      tool: "save_note",
      arguments: [{ name: "title", value: "Fixture" }],
    },
  }) satisfies Task["pending_input"];

test("Codex MCP tool details name the server and tool only when the message does not", () => {
  onTestFinished(cleanup);

  const named = render(
    <PermissionInputDetails
      request={mcpRequest("Allow the notes MCP server to run save_note?")}
    />,
  );

  assert.equal(named.queryByText("notes"), null);
  assert.equal(named.getByRole("listitem").textContent, "title = Fixture");
  named.unmount();

  const unnamed = render(
    <PermissionInputDetails request={mcpRequest("Allow this tool call?")} />,
  );

  assert.equal(
    unnamed.container.querySelector(".permission-mcp-target")?.textContent,
    "Server notes · Tool save_note",
  );
});
