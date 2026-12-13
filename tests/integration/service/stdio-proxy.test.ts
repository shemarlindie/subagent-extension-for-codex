import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type ServerResponse,
} from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { json } from "node:stream/consumers";
import { pathToFileURL } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { test, vi, type TestContext } from "vitest";

import {
  challengeHeader,
  healthProof,
} from "../../../src/core/service/platform/service/health-proof.ts";
import { serviceIdentity } from "../../../src/core/service/platform/service/identity.ts";
import { waitForListening } from "../../support/helpers.ts";
import {
  freePort,
  serviceEnv,
  stopService,
  type Service,
} from "../../support/service.ts";

/** A short idle grace, so the tests don't wait out the real one. */
const idleGrace = 500;

async function data(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "stdio-proxy-"));
  t.onTestFinished(() => rm(dir, { recursive: true, force: true }));

  return dir;
}

/** Runs a built proxy against `service`, without the user's overrides. */
async function proxy(
  t: TestContext,
  service: Service,
  overrides: Record<string, string> = {},
  entry = "dist/stdio.js",
) {
  const client = new Client({ name: "stdio-proxy-test", version: "1" });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve(entry)],
    env: serviceEnv(service, overrides),
    stderr: "pipe",
  });

  let stderr = "";
  transport.stderr?.on("data", (chunk: Buffer) => (stderr += chunk));
  t.onTestFinished(() => client.close());
  await client.connect(transport);

  const { pid } = transport;
  assert.ok(pid);

  return { client, pid, stderr: () => stderr };
}

const token = "test-token";

/** Run a built proxy against a loopback service that the test controls. */
async function proxyWithStub(
  t: TestContext,
  listener: RequestListener,
  paneKey?: string,
) {
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    listener(req, res);
  });

  await waitForListening(server.listen(0, "127.0.0.1"));

  t.onTestFinished(
    () => new Promise<void>((done) => server.close(() => done())),
  );

  const { port } = server.address() as import("node:net").AddressInfo;

  return proxy(
    t,
    { data: await data(t), port },
    {
      SUBAGENT_PLATFORM_TOKEN: token,
      ...(paneKey && {
        SUBX_PANE_VERIFIER: createHash("sha256").update(paneKey).digest("hex"),
      }),
    },
    paneKey ? "dist/claude-code-stdio.js" : undefined,
  );
}

function answerHealth(req: IncomingMessage, res: ServerResponse, ready = true) {
  res.statusCode = ready ? 200 : 503;

  res.end(
    JSON.stringify({
      service: "subagent-extension-for-codex",
      status: ready ? "ok" : "starting",
      apiVersion: serviceIdentity().apiVersion,
      proof: healthProof(token, String(req.headers[challengeHeader])),
    }),
  );
}

function running(pid: number) {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
}

/** Waits for an idle stop, with ten seconds for the stop itself. */
async function waitForExit(pid: number) {
  for (let i = 0; i < (idleGrace + 10000) / 100 && running(pid); i++) {
    await new Promise((done) => setTimeout(done, 100));
  }

  assert.equal(running(pid), false, `process ${pid} is still running`);
}

test("the proxy completes the MCP handshake while the service is still starting", async (t) => {
  let ready = false;
  const starting = Promise.withResolvers<void>();
  const stillStarting = Promise.withResolvers<void>();
  let observeCall = false;
  let prematureRequests = 0;

  const { client, stderr } = await proxyWithStub(t, (req, res) => {
    if (req.url === "/health") {
      answerHealth(req, res, ready);

      if (!ready) {
        starting.resolve();
        if (observeCall) stillStarting.resolve();
      }

      return;
    }

    if (!ready) {
      prematureRequests++;
      res.statusCode = 503;
      res.end(JSON.stringify({ error: "service is still starting" }));

      return;
    }

    if (req.headers.authorization !== `Bearer ${token}`) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: "unauthorized" }));

      return;
    }

    res.end(JSON.stringify({ result: { projects: [] } }));
  });

  await starting.promise;
  const { tools } = await client.listTools();

  assert.ok(tools.some((tool) => tool.name === "start_task"));

  // The first call waits for the service to become ready.
  let settled = false;

  const call = client
    .callTool({ name: "list_projects", arguments: {} })
    .finally(() => {
      settled = true;
    });

  // Cleanup can reject the call if an earlier assertion fails.
  void call.catch(() => {});

  // A later MCP request completes while the earlier tool call is still held.
  await client.ping();
  // The call must remain pending through another failed readiness probe.
  observeCall = true;
  await Promise.race([stillStarting.promise, call]);
  assert.equal(settled, false);
  ready = true;
  const result = await call;

  assert.ok(!result.isError, JSON.stringify(result.content));
  assert.equal(prematureRequests, 0);

  // Codex records this line, which tells a closed stdin from a signal.
  await client.close();
  assert.match(stderr(), /Proxy stopping: stdin closed/);
});

test("a failed call gives the service's message and says when a send was rejected", async (t) => {
  const { client } = await proxyWithStub(t, (req, res) => {
    if (req.url === "/health") return answerHealth(req, res);

    // The proxy lists projects to check its token when it connects.
    if (req.url?.endsWith("/list_projects")) {
      return res.end(JSON.stringify({ result: { projects: [] } }));
    }

    res.statusCode = 400;

    res.end(
      JSON.stringify(
        req.url?.endsWith("/send_message")
          ? { error: "Send refused", send_rejected: true }
          : { error: "Not found" },
      ),
    );
  });

  assert.deepEqual(
    await client.callTool({
      name: "send_message",
      arguments: { task_id: "task", message: "Next" },
    }),
    {
      isError: true,
      _meta: { send_rejected: true },
      content: [{ type: "text", text: "Send refused" }],
    },
  );

  assert.deepEqual(
    await client.callTool({
      name: "get_task",
      arguments: { task_id: "task" },
    }),
    { isError: true, content: [{ type: "text", text: "Not found" }] },
  );
});

test("panel_call checks the pane key before forwarding user actions or changing session hints", async (t) => {
  const project = resolve("project a");
  vi.stubEnv("CLAUDE_PROJECT_DIR", project);
  vi.stubEnv("CLAUDE_CODE_SESSION_ID", "launch");
  const key = randomUUID();
  const forwarded: Promise<unknown>[] = [];

  const service: RequestListener = (req, res) => {
    const path = req.url;
    if (path === "/health") return answerHealth(req, res);

    // The proxy lists projects only to check its token.
    if (
      !path?.match(/^\/api\/(user-)?tools\//) ||
      path.endsWith("/list_projects")
    ) {
      return res.end(JSON.stringify({ result: { projects: [] } }));
    }

    forwarded.push(
      json(req).then((body) => [path, body, req.headers["x-host-directory"]]),
    );

    if (path.endsWith("/get_task")) {
      // Under the text limit, over the wire limit after escaping backslashes twice.
      return res.end(JSON.stringify({ result: "\\".repeat(4_200_000) }));
    }

    if (path.endsWith("/app_send_message")) {
      res.statusCode = 400;

      return res.end(
        JSON.stringify({ error: "Send refused", send_rejected: true }),
      );
    }

    res.end(JSON.stringify({ result: { tasks: [] } }));
  };

  const { client, stderr } = await proxyWithStub(t, service, key);
  const task = { task_id: "task" };
  const message = { ...task, message: "Next" };

  const call = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({
      name: "panel_call",
      arguments: { key, name, args },
    });

  const content = (text: string) => [{ type: "text", text }];
  const reply = (body: unknown) => ({ content: content(JSON.stringify(body)) });

  for (const request of [
    { name: "app_send_message", args: message },
    { name: "set_session_hint", args: { session_id: "other" } },
  ]) {
    const forged = await client.callTool({
      name: "panel_call",
      arguments: { key: randomUUID(), ...request },
      _meta: { "claudecode/toolUseId": "toolu_plugin_abc" },
    });

    assert.deepEqual(forged, {
      isError: true,
      content: content("Only the Delegated Work pane can call this tool."),
    });
  }

  assert.deepEqual(
    await call("app_send_message", message),
    reply({ error: "Send refused", send_rejected: true }),
  );

  assert.deepEqual(await call("get_task", task), {
    isError: true,
    content: content("The reply is too large for the pane."),
  });

  for (const name of ["app_unknown", "constructor"]) {
    assert.deepEqual(
      await call(name),
      reply({ error: `Unknown tool: ${name}` }),
    );
  }

  assert.deepEqual(
    await call("set_session_hint"),
    reply({ error: "Invalid session ID." }),
  );

  // The forged hint did not replace the launch session.
  const listArgs = { archived: "exclude" };
  await client.callTool({ name: "list_tasks", arguments: listArgs });

  assert.deepEqual(
    await call("set_session_hint", { session_id: "new-session" }),
    reply({ result: null }),
  );

  await client.callTool({ name: "list_tasks", arguments: listArgs });

  await client.callTool({
    name: "list_tasks",
    arguments: listArgs,
    _meta: { "claudecode/sessionId": "current" },
  });

  assert.ok(!stderr().includes(key));

  const directory = encodeURIComponent(pathToFileURL(project).href);

  assert.deepEqual(await Promise.all(forwarded), [
    ["/api/user-tools/app_send_message", message, directory],
    ["/api/tools/get_task", task, directory],
    ...["launch", "new-session", "current"].map((conversation_id) => [
      "/api/tools/list_tasks",
      { ...listArgs, conversation_id },
      directory,
    ]),
  ]);
});

test("the proxy forwards the directory hint up to 4096 characters", async (t) => {
  const forwarded: unknown[] = [];

  const { client } = await proxyWithStub(t, (req, res) => {
    if (req.url === "/health") return answerHealth(req, res);

    if (req.url?.endsWith("/get_task")) {
      forwarded.push(req.headers["x-host-directory"]);
    }

    res.end(JSON.stringify({ result: { projects: [] } }));
  });

  for (const directory of ["file:///a b", `file:///${"a".repeat(4096)}`]) {
    await client.callTool({
      name: "get_task",
      arguments: { task_id: "task" },
      _meta: { "codex/sandbox-state-meta": { sandboxCwd: directory } },
    });
  }

  assert.deepEqual(forwarded, ["file%3A%2F%2F%2Fa%20b", undefined]);
});

test(
  "a service the proxy started outlives a killed proxy while another remains, and exits once the last one closes",
  { timeout: idleGrace * 2 + 30000 },
  async (t) => {
    const service = { data: await data(t), port: await freePort() };
    t.onTestFinished(() => stopService(service).catch(() => {}));

    const grace = {
      SUBAGENT_PLATFORM_IDLE_GRACE_MS: String(idleGrace),
    };

    const first = await proxy(t, service, grace);
    const second = await proxy(t, service, grace);

    for (const { client } of [first, second]) {
      const result = await client.callTool({
        name: "list_projects",
        arguments: {},
      });

      assert.ok(!result.isError, JSON.stringify(result.content));
    }

    const pid = Number(
      await readFile(join(service.data, "service.pid"), "utf8"),
    );

    // A killed proxy can't say goodbye. Its closed socket is enough.
    process.kill(first.pid, "SIGKILL");
    // Past the grace and the next idle check, the service would have stopped.
    await new Promise((done) => setTimeout(done, idleGrace + 500));
    assert.ok(running(pid), "the service stopped while a proxy remained");

    await second.client.close();
    await waitForExit(pid);
  },
);
