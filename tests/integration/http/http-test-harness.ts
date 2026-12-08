import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { TestContext } from "vitest";

import { fixtureProvider } from "../../../dev/service/fixture-provider-test-helpers.ts";
import { Control } from "../../../src/core/service/features/tasks/runtime/control.ts";
import { Store } from "../../../src/core/service/features/tasks/storage/store.ts";
import { Workspaces } from "../../../src/core/service/features/workspaces/workspace.ts";
import { application } from "../../../src/core/service/platform/server/app.ts";
import { Auth } from "../../../src/core/service/platform/server/auth.ts";
import { startSchema } from "../../../src/core/shared/tasks/model.ts";
import { now } from "../../../src/core/shared/time.ts";
import { claudeCodeHost } from "../../../src/hosts/claude-code/service/host.ts";
import { codexHost } from "../../../src/hosts/codex/service/host.ts";
import { waitForListening } from "../../support/helpers.ts";
import { copyCommittedRepository } from "../../support/repository-test-harness.ts";

/** The session cookie a login response sets, ready for a Cookie header. */
export function sessionCookie(login: Response) {
  const [cookie] = login.headers.get("set-cookie")?.split(";") ?? [];
  assert.ok(cookie, "The login sets a session cookie");

  return cookie;
}

/** The JSON body of an MCP response, sent as plain JSON or as one SSE event. */
export function mcpResponseJson(text: string) {
  if (!text.startsWith("event:")) return JSON.parse(text);

  const data = text.split("\n").find((line) => line.startsWith("data:"));
  assert.ok(data, "The event has a data line");

  return JSON.parse(data.slice(5));
}

// Panel tools return loosely shaped structured content; tests narrow each field.
export function panel(response: object) {
  const { structuredContent } = response as { structuredContent?: unknown };
  assert.ok(structuredContent, "Panel tools return structured content");

  return structuredContent as {
    panel_scope?: unknown;
    panel_selection?: unknown;
    tasks?: unknown;
    read_completed?: unknown;
    result?: unknown;
    conversation_id?: unknown;
  };
}

export async function httpFixture(t: TestContext) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ac-http-")));
  t.onTestFinished(() => rm(dir, { recursive: true, force: true }));
  await copyCommittedRepository(dir);

  const c = new Control(
    new Store(join(dir, "test.sqlite")),
    new Workspaces(join(dir, "worktrees"), [dir]),
    new Map([["fixture", fixtureProvider()]]),
  );

  t.onTestFinished(() => c.close());

  const seedTask = (
    id: string,
    owner: string,
    conversation_id?: string,
    repository = dir,
  ) => {
    c.store.save({
      ...startSchema.parse({
        provider: "claude",
        description: "Panel task",
        conversation_id,
        repository,
        revision: "HEAD",
      }),
      id,
      title: "Panel task",
      owner,
      status: "completed",
      created_at: now(),
      updated_at: now(),
      created_by: "user",
      instructions_sent: 0,
      pending_steers: [],
      queue: [],
      turn: 0,
      runtime_ms: 0,
    });
  };

  seedTask("current-thread", "local", "conversation-a");
  seedTask("other-thread", "local", "conversation-b");
  execFileSync("git", ["init", "-q", join(dir, "another-project")]);

  seedTask(
    "other-project",
    "local",
    "conversation-c",
    join(dir, "another-project"),
  );

  seedTask("unscoped", "local");
  seedTask("private-task", "other-owner", "conversation-a");
  const auth = new Auth("private-token");

  const server = application(
    c,
    auth,
    [codexHost, claudeCodeHost],
    "http://127.0.0.1:17317",
    resolve("dist/app.html"),
    resolve("dist/app.html"),
  ).listen(0, "127.0.0.1");

  t.onTestFinished(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  await waitForListening(server);
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;

  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  const client = new Client({ name: "test", version: "1.0.0" });
  t.onTestFinished(() => client.close());

  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer private-token" } },
    }),
  );

  const tools = await client.listTools();

  const opener = tools.tools.find(
    (t) => t.name === "open_subagent_extension_for_codex",
  );

  assert.ok(opener);

  const readUi = () =>
    client.readResource({ uri: (opener._meta as any).ui.resourceUri });

  const globalOpener = tools.tools.find(
    (tool) => tool.name === "app_open_subagent_extension_for_codex_global",
  );

  assert.ok(globalOpener);

  const ambientMeta = {
    threadId: "ambient-thread",
    "openai/session": "conversation-a",
    "codex/sandbox-state-meta": { sandboxCwd: pathToFileURL(dir).href },
  };

  const checkSelectedTaskContext = async (transportClient: Client) => {
    for (const task_id of ["unscoped", "other-thread", "other-project"]) {
      const task = c.store.get(task_id, "local");

      for (const name of [
        "open_subagent_extension_for_codex",
        "get_panel_context",
      ]) {
        const selected = await transportClient.callTool({
          name,
          arguments: { task_id },
          _meta: ambientMeta,
        });

        assert.notEqual(
          selected.isError,
          true,
          JSON.stringify(selected.content),
        );

        const context =
          name === "get_panel_context"
            ? (panel(selected)?.result as any)
            : selected.structuredContent;

        assert.deepEqual(context?.panel_scope, {
          conversation_id: task.conversation_id ?? null,
          repository: task.repository,
          revision: task.revision,
        });

        assert.equal(context?.panel_selection.task_id, task_id);

        const conflict = await transportClient.callTool({
          name,
          arguments: { task_id, conversation_id: "explicit-conflict" },
          _meta: ambientMeta,
        });

        assert.equal(conflict.isError, true);

        assert.match(
          JSON.stringify(conflict.content),
          /different conversation/,
        );
      }
    }
  };

  const checkGlobalCreation = async (transportClient: Client) => {
    const started = await transportClient.callTool({
      name: "start_task",
      arguments: {
        title: "Global review [input]",
        description: "Global review [input]",
        provider: "fixture",
        repository: dir,
        conversation_id: null,
      },
      _meta: ambientMeta,
    });

    assert.notEqual(started.isError, true);

    const task = panel(started)?.result as {
      id: string;
      conversation_id?: string;
    };

    assert.equal(task.conversation_id, undefined);
    assert.equal(c.store.get(task.id, "local").conversation_id, undefined);

    assert.deepEqual(panel(started)?.panel_scope, {
      conversation_id: null,
      repository: dir,
      revision: "HEAD",
    });

    assert.deepEqual(panel(started)?.panel_selection, {
      task_id: task.id,
      tab: "chat",
    });
  };

  return {
    dir,
    c,
    server,
    base,
    post,
    client,
    tools,
    opener,
    readUi,
    globalOpener,
    ambientMeta,
    checkSelectedTaskContext,
    checkGlobalCreation,
  };
}
