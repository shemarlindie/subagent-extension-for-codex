import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { test, type TestContext } from "vitest";

import { fixtureProvider } from "../../../dev/service/fixture-provider-test-helpers.ts";
import { Projects } from "../../../src/core/service/features/projects/projects.ts";
import { Control } from "../../../src/core/service/features/tasks/runtime/control.ts";
import { Store } from "../../../src/core/service/features/tasks/storage/store.ts";
import { Workspaces } from "../../../src/core/service/features/workspaces/workspace.ts";
import { application } from "../../../src/core/service/platform/server/app.ts";
import { Auth } from "../../../src/core/service/platform/server/auth.ts";
import { claudeCodeHost } from "../../../src/hosts/claude-code/service/host.ts";
import { codexHost } from "../../../src/hosts/codex/service/host.ts";
import { waitForListening } from "../../support/helpers.ts";
import { sessionCookie } from "./http-test-harness.ts";

async function fixture(t: TestContext) {
  const dir = await realpath(
    await mkdtemp(join(tmpdir(), "chat-project-http-")),
  );

  const c = new Control(
    new Store(join(dir, "db.sqlite")),
    new Workspaces(join(dir, "worktrees"), []),
    new Map([["fixture", fixtureProvider()]]),
  );

  const projects = new Projects(c.store.database, c.workspaces);
  c.projects = projects;
  const html = join(dir, "app.html");
  await writeFile(html, "<!doctype html><title>Project registration</title>");

  const app = application(
    c,
    new Auth("project-test-token"),
    [codexHost, claudeCodeHost],
    "http://127.0.0.1:17317",
    html,
  );

  const server = app.listen(0, "127.0.0.1");
  await waitForListening(server);
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  t.onTestFinished(async () => {
    await app.locals.closeMcp();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await c.close();
    await rm(dir, { recursive: true, force: true });
  });

  const bearer = {
    Authorization: "Bearer project-test-token",
    "X-Subagent-Platform": "1",
  };

  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = bearer,
  ) =>
    fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  const login = await post("/api/login", { token: "project-test-token" });

  const session = sessionCookie(login);

  const cookie = { Cookie: session, "X-Subagent-Platform": "1" };

  async function repo(name: string) {
    const repository = join(dir, name);
    await mkdir(repository, { recursive: true });
    execFileSync("git", ["init", "-q", repository]);

    return repository;
  }

  const setAuto = async (value: boolean) =>
    assert.equal(
      (
        await post(
          "/api/user-tools/app_update_settings",
          { set: { projects: { auto_register_chat: value } } },
          cookie,
        )
      ).status,
      200,
    );

  return { c, dir, projects, base, bearer, post, cookie, repo, setAuto };
}

const hostHeader = (repository: string) => ({
  "X-Host-Directory": encodeURIComponent(pathToFileURL(repository).href),
});

const startTask = (repository: string) => ({
  description: "Review the current project",
  repository,
});

const registered = (f: { projects: Projects }) =>
  f.projects.list().map((p) => p.repository);

test("HTTP auto-registration happens only on task start for the trusted thread root", async (t) => {
  const f = await fixture(t);

  const repository = await f.repo("trusted");
  const other = await f.repo("other");

  const header = { ...f.bearer, ...hostHeader(repository) };
  // Read-only tools never register, even with trusted metadata.
  const listed = await f.post("/api/tools/list_projects", {}, header);
  assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json()).result, []);

  assert.equal(
    (await f.post("/api/tools/get_panel_context", {}, header)).status,
    200,
  );

  assert.deepEqual(registered(f), []);
  // A task for a different repository does not register the thread root.
  await f.post("/api/tools/start_task", startTask(other), header);
  assert.deepEqual(registered(f), []);

  // Registration precedes task validation, so it holds even if the start fails.
  await f.post(
    "/api/tools/start_task",
    startTask(join(repository, ".")),
    header,
  );

  assert.deepEqual(registered(f), [repository]);
});

test("HTTP auto-registration rejects model opt-out, body and cookie spoofing, and malformed headers", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("trusted");

  const modelChange = await f.post("/api/tools/update_settings", {
    set: { projects: { auto_register_chat: false } },
  });

  assert.equal(modelChange.status, 400);
  assert.equal(f.c.settings.values("local").projects.auto_register_chat, true);

  assert.equal(
    (
      await f.post("/api/tools/start_task", {
        ...startTask(repository),
        host_directory: pathToFileURL(repository).href,
      })
    ).status,
    400,
  );

  await f.post("/api/tools/start_task", startTask(repository), {
    ...f.cookie,
    ...hostHeader(repository),
  });

  await f.post("/api/tools/start_task", startTask(repository), {
    ...f.bearer,
    "X-Host-Directory": "%E0%A4%A",
  });

  assert.deepEqual(registered(f), []);
  await f.setAuto(false);

  await f.post("/api/tools/start_task", startTask(repository), {
    ...f.bearer,
    ...hostHeader(repository),
  });

  assert.deepEqual(registered(f), []);
});

test("MCP get_current_project reports the thread root without registering it", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("mcp-project");
  const client = new Client({ name: "chat-project-test", version: "1.0.0" });
  t.onTestFinished(() => client.close());

  await client.connect(
    new StreamableHTTPClientTransport(new URL(f.base + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer project-test-token" } },
    }),
  );

  const missing = await client.callTool({
    name: "get_current_project",
    arguments: {},
  });

  assert.equal(missing.isError, true);
  assert.match(JSON.stringify(missing.content), /Add project/);

  const _meta = {
    "codex/sandbox-state-meta": { sandboxCwd: pathToFileURL(repository).href },
  };

  const result = await client.callTool({
    name: "get_current_project",
    arguments: {},
    _meta,
  });

  assert.notEqual(result.isError, true);

  const current = (result.structuredContent as { result?: unknown } | undefined)
    ?.result as Record<string, unknown>;

  assert.equal(current.repository, repository);
  assert.equal(current.registered, false);
  assert.equal(current.auto_register_on_task_start, true);
  assert.match(String(current.next_step), /Allow tasks here/);

  await client.callTool({
    name: "open_subagent_platform",
    arguments: {},
    _meta,
  });

  assert.deepEqual(registered(f), []);
});

test("HTTP exposes project registration only to the panel", async (t) => {
  const f = await fixture(t);
  const repository = await f.repo("panel-project");
  const client = new Client({ name: "panel-project-test", version: "1.0.0" });
  t.onTestFinished(() => client.close());

  await client.connect(
    new StreamableHTTPClientTransport(new URL(f.base + "/mcp"), {
      requestInit: {
        headers: { Authorization: "Bearer project-test-token" },
      },
    }),
  );

  const { tools } = await client.listTools();

  const register = tools.find((tool) => tool.name === "app_register_project");

  assert.ok(register);

  assert.deepEqual(
    (register._meta as { ui: { visibility: string[] } }).ui.visibility,
    ["app"],
  );

  assert.deepEqual(registered(f), []);

  const rejected = await f.post("/api/tools/app_register_project", {
    repository,
  });

  assert.equal(rejected.status, 400);
  assert.deepEqual(registered(f), []);

  const accepted = await f.post(
    "/api/user-tools/app_register_project",
    { repository },
    f.cookie,
  );

  assert.equal(accepted.status, 200);

  assert.deepEqual((await accepted.json()).result, {
    repository,
    kind: "repository",
  });

  assert.equal(await f.projects.resolve(repository), repository);
  assert.equal(f.c.store.all().length, 0);
});

test("Claude Code tasks use the session's project without an approval step", async (t) => {
  const f = await fixture(t);
  const project = await f.repo("session-project");

  execFileSync("git", [
    "-C",
    project,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-q",
    "--allow-empty",
    "-m",
    "Initial",
  ]);

  const subfolder = join(project, "packages", "app");
  await mkdir(subfolder, { recursive: true });
  const plain = join(f.dir, "plain-folder");
  await mkdir(plain);
  const other = await f.repo("other-project");

  const start = (directory: string, body: Record<string, unknown> = {}) =>
    f.post(
      "/api/tools/start_task",
      {
        description: "Review the current project",
        provider: "fixture",
        ...body,
      },
      { ...f.bearer, ...hostHeader(directory), "X-Host": "claude-code" },
    );

  // Whatever the auto-registration setting, the session's folder is the project.
  await f.setAuto(false);

  for (const [directory, expected] of [
    [subfolder, project],
    [plain, plain],
  ] as const) {
    const response = await start(directory);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).result.repository, expected);
  }

  const explicit = await start(project, { repository: subfolder });
  assert.equal(explicit.status, 200);
  assert.equal((await explicit.json()).result.repository, project);

  assert.deepEqual(registered(f).sort(), [plain, project].sort());

  const linked = join(f.dir, "linked");

  execFileSync("git", [
    "-C",
    project,
    "worktree",
    "add",
    "-q",
    "--detach",
    linked,
  ]);

  await mkdir(join(linked, "src"));
  const linkedStart = await start(project, { repository: join(linked, "src") });
  assert.equal(linkedStart.status, 200);
  assert.equal((await linkedStart.json()).result.repository, linked);

  const nested = await f.repo("linked/nested");
  await f.projects.register(nested);
  const outside = await start(project, { repository: nested });
  assert.equal(outside.status, 400);
  const { error } = await outside.json();
  assert.ok(error.includes(nested));
  assert.match(error, /Open a session in the nested repository/);
  assert.doesNotMatch(error, /console/i);

  const refused = await start(project, { repository: other });
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /can only use its project/);
  assert.ok(!registered(f).includes(other));
});

test("a plain Claude Code session stays inside its own folder even with other approvals", async (t) => {
  const f = await fixture(t);
  const parent = join(f.dir, "reports");
  const child = join(parent, "client");
  const notes = join(child, "notes");
  await mkdir(notes, { recursive: true });
  await f.projects.register(parent);

  const headers = {
    ...f.bearer,
    "X-Host": "claude-code",
    ...hostHeader(child),
  };

  const current = await f.post("/api/tools/get_current_project", {}, headers);
  assert.equal((await current.json()).result.repository, child);

  const panel = await f.post(
    "/api/tools/get_panel_context",
    { host_directory: pathToFileURL(child).href },
    headers,
  );

  assert.equal(
    (await panel.json()).result.panel_project_candidate.repository,
    child,
  );

  assert.deepEqual(registered(f), [parent]);

  const start = (repository?: string, directory = child) =>
    f.post(
      "/api/tools/start_task",
      { description: "Review the reports", provider: "fixture", repository },
      { ...headers, ...hostHeader(directory) },
    );

  assert.equal((await start(parent)).status, 400);

  const pane = await f.post(
    "/api/user-tools/app_start_task",
    startTask(parent),
    headers,
  );

  assert.equal(pane.status, 400);
  assert.match((await pane.json()).error, /can only use its project/);

  const missing = await f.post("/api/tools/start_task", startTask(parent), {
    ...f.bearer,
    "X-Host": "claude-code",
  });

  assert.equal(missing.status, 400);
  assert.match((await missing.json()).error, /session's folder/);

  const outside = join(child, "outside");
  await symlink(parent, outside, "junction");
  assert.equal((await start(outside)).status, 400);
  assert.equal((await start(parent, join(f.dir, "gone"))).status, 400);

  for (const target of [undefined, notes]) {
    const response = await start(target);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).result.repository, child);
  }

  assert.deepEqual(registered(f), [parent, child]);

  const code = await f.repo("reports/client/code");
  const refused = await start(code);
  assert.equal(refused.status, 400);

  const { error } = await refused.json();
  assert.match(error, /Open a session in the nested repository/);
  assert.doesNotMatch(error, /console/i);
  assert.ok(error.includes(code));

  await f.projects.register(code);
  assert.equal((await start(code)).status, 200);

  await f.projects.register(notes);
  const draft = join(notes, "draft");
  await mkdir(draft);
  const nested = await start(draft);
  assert.equal((await nested.json()).result.repository, notes);
});
