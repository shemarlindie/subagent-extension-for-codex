#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

import { WebSocketServer } from "ws";

import { childSession } from "./codex-child-session.mjs";

const modeFile = join(process.env.HOME ?? "", "discovery-mode");
const mode = existsSync(modeFile) ? readFileSync(modeFile, "utf8") : "";

if (process.argv.includes("--version")) {
  if (existsSync(modeFile)) appendFileSync(modeFile + ".calls", "--version\n");

  const versions = {
    old: "0.99.0",
    prerelease: "0.172.0-rc.1",
    unreadable: "dev",
    managed: "0.180.0+build.2",
    incompatible: "0.180.0",
    unsupported: "0.180.0",
  };

  process.stdout.write(`codex-cli ${versions[mode] ?? "0.172.0"}\n`);
  process.exit(0);
}

if (mode === "server launch failed") process.exit(1);

const codexHome = resolve(process.env.CODEX_HOME || join(homedir(), ".codex"));

// Materialize the disposable home so the real client can identify it across symlinks.
mkdirSync(codexHome, { recursive: true });

const alias = process.argv[process.argv.indexOf("--listen") + 1].slice(
  "unix://".length,
);

const directory = mkdtempSync(join(tmpdir(), "native-"));
const socket = join(directory, "s");
const server = createServer();
const ws = new WebSocketServer({ server });
const thread = { id: randomUUID(), cwd: process.cwd(), turns: [] };
thread.path = join(codexHome, "sessions", thread.id + ".jsonl");

const children = mode.startsWith("child")
  ? childSession(thread, mode === "child history unavailable", codexHome)
  : undefined;

const itemsByTurn = new Map();
let loaded = false;
let archived = mode === "archived resume";
let threadSettings;
let droppedChildRead = false;
let starts = 0;
const liftOnDisconnect = mode.startsWith("managed reconnect ");
let exitCode = 0;
let draining = false;

ws.on("connection", (client) => {
  client.on("message", (bytes) => {
    const message = JSON.parse(bytes.toString());
    const { method, id, params } = message;

    if (existsSync(modeFile)) {
      appendFileSync(modeFile + ".calls", method + "\n");
    }

    const send = (value) => client.send(JSON.stringify(value));
    const reply = (result) => send({ id, result });

    if (
      mode === "child loses published root history" &&
      !droppedChildRead &&
      existsSync(join(codexHome, "root-published"))
    ) {
      droppedChildRead = true;
      client.terminate();

      return;
    }

    if (mode === "child reconnect exhausted" && method === "turn/interrupt") {
      writeFileSync(join(codexHome, "interrupted-child"), params.threadId);
    }

    if (
      children?.handle(message, reply, () => {
        // Lose the socket on the first read, then reject this one turn on the new connection.
        if (!droppedChildRead) {
          droppedChildRead = true;
          client.terminate();
        } else {
          send({
            id,
            error: { code: -32603, message: "Child history unavailable" },
          });
        }
      })
    ) {
      return;
    }

    if (method === "initialize") reply({ codexHome });

    if (method === "thread/backgroundTerminals/list") {
      reply({ data: [], nextCursor: null });
    }

    if (method === "server/diagnostics") {
      reply({ process: { id: process.pid } });
    }

    if (method === "account/read") {
      if (mode === "offline") {
        send({
          id,
          error: { code: -32603, message: "Fixture connection unavailable" },
        });
      } else if (mode !== "timeout") {
        reply({ account: mode === "signed-out" ? null : { type: "chatgpt" } });
      }
    }

    if (method === "permissionProfile/list") {
      if (mode === "unsupported") {
        send({
          id,
          error: {
            code: -32600,
            message:
              "Invalid request: unknown variant `permissionProfile/list`",
          },
        });

        return;
      }

      reply({
        data: [
          mode === "incompatible" ? {} : { id: ":read-only", allowed: true },
        ],
      });
    }

    if (method === "model/list") {
      const first = !params.cursor;

      if (mode === "catalog outage" || (mode === "partial catalog" && !first)) {
        send({
          id,
          error: { code: -32603, message: "Fixture catalog offline" },
        });

        return;
      }

      const model = {
        model: first ? "first" : "second",
        id: first ? "first" : "second",
        displayName: "Fixture",
        description: "Fixture",
        isDefault: first,
        hidden: false,
        defaultReasoningEffort: "low",
        supportedReasoningEfforts: [
          { reasoningEffort: "low" },
          { reasoningEffort: "high" },
          { reasoningEffort: "unknown" },
        ],
      };

      reply({
        data: [model, { ...model, id: "hidden", hidden: true }],
        nextCursor: first ? "next" : null,
      });
    }

    if (method === "experimentalFeature/list") {
      reply({
        data: [
          "code_mode_host",
          "tool_call_mcp_elicitation",
          "multi_agent_v2",
        ].map((name) => ({
          name,
          stage: "stable",
        })),
        nextCursor: null,
      });
    }

    if (method === "thread/loaded/list") {
      reply({
        data: loaded ? [thread.id, ...(children?.loaded() ?? [])] : [],
        nextCursor: null,
      });
    }

    if (method === "config/read") {
      const config = ["managed", "legacy children"].includes(mode)
        ? { agents: { enabled: false } }
        : {};

      const layers = params.includeLayers
        ? [{ name: { type: "user" }, version: "fixture", config }]
        : [];

      reply({
        config: {
          ...(basename(params.cwd ?? "") === "other-project" && {
            model_reasoning_effort: "high",
          }),
          shell_environment_policy: { set: { NATIVE_SETTING: "kept" } },
          ...config,
        },
        layers,
      });
    }

    if (method === "configRequirements/read") {
      if (mode === "legacy children") {
        reply({ requirements: { featureRequirements: { multi_agent: true } } });

        return;
      }

      // The admin lifts the restriction when the fixture drops the turn's socket.
      const restricted =
        mode.startsWith("managed") && !(liftOnDisconnect && starts > 0);

      reply({
        requirements: restricted
          ? {
              allowedSandboxModes: ["read-only"],
              featureRequirements: {
                code_mode_host: true,
                multi_agent_v2: true,
              },
              models: {
                newThread: {
                  model: "managed-model",
                  modelReasoningEffort: "low",
                },
              },
            }
          : null,
      });
    }

    if (method === "skills/list") {
      const entry = {
        name: "notebook",
        description: "Notebook",
        path: join(thread.cwd, "SKILL.md"),
        enabled: true,
        scope: "user",
      };

      reply({
        data: [
          {
            cwd: params.cwds[0],
            skills: [
              { ...entry, enabled: mode !== "disabled skill" },
              { ...entry, name: "two" },
              { ...entry, name: "two", path: entry.path + ".other" },
              { ...entry, name: "model" },
            ],
          },
        ],
      });
    }

    if (method === "thread/read" && archived && params.threadId === thread.id) {
      reply({
        thread: {
          ...thread,
          parentThreadId: null,
          path: join(codexHome, "archived_sessions", thread.id + ".jsonl"),
        },
      });
    }

    if (
      method === "thread/unarchive" &&
      archived &&
      params.threadId === thread.id
    ) {
      archived = false;
      reply({ thread });
    }

    if (method === "thread/start" && params.ephemeral) {
      if (draining) {
        send({
          id,
          error: {
            code: -32600,
            message: "Server is draining; retry after reconnecting",
          },
        });
      } else {
        reply({ thread: { id: randomUUID() } });
      }

      return;
    }

    if (method === "thread/start" || method === "thread/resume") {
      if (
        !loaded &&
        ![":workspace", ":read-only", ":danger-full-access"].includes(
          params.permissions,
        )
      ) {
        send({
          id,
          error: { code: -32602, message: "Missing native permission profile" },
        });

        return;
      }

      if (params.threadId && !loaded) {
        thread.id = params.threadId;

        thread.path = join(codexHome, "sessions", thread.id + ".jsonl");
      }

      if (archived && method === "thread/resume") {
        send({
          id,
          error: { code: -32600, message: `session ${thread.id} is archived` },
        });

        return;
      }

      loaded = true;
      if (params.config) threadSettings = params;

      reply({
        ...threadSettings,
        thread: {
          ...thread,
          ...(mode === "managed invalid session" && {
            path: join(codexHome, "invalid"),
          }),
          turns: [],
        },
        reasoningEffort: threadSettings.config?.model_reasoning_effort,
        activePermissionProfile: { id: threadSettings.permissions },
      });
    }

    if (method === "thread/turns/list") {
      if (mode === "child reconnect exhausted" && starts > 0) {
        client.terminate();

        return;
      }

      const turns = thread.turns.toReversed();
      const index = Number(params.cursor ?? 0);

      reply({
        data: turns.slice(index, index + 1),
        nextCursor: index + 1 < turns.length ? String(index + 1) : null,
      });
    }

    if (method === "thread/compact/start") {
      if (mode === "lost compact identity") {
        client.terminate();

        return;
      }

      const turn = { id: randomUUID(), status: "inProgress" };
      thread.turns.push(turn);
      const item = { id: randomUUID(), type: "contextCompaction" };
      itemsByTurn.set(turn.id, [item]);
      const target = { threadId: thread.id, turnId: turn.id };
      send({ method: "turn/started", params: { ...target, turn } });
      send({ method: "item/completed", params: { ...target, item } });
      reply({});
      turn.status = "completed";
      send({ method: "turn/completed", params: { ...target, turn } });
    }

    if (method === "turn/start") {
      starts++;
      if (params.input[0].text === "shutdown failure") exitCode = 2;
      const fail = ["fail", "child failure"].includes(params.input[0].text);

      const turn = {
        id: randomUUID(),
        status: fail ? "failed" : "completed",
        completedAt: Date.now() / 1000,
        error: fail ? { message: "fixture failure" } : null,
      };

      thread.turns.push(turn);

      itemsByTurn.set(turn.id, [
        {
          type: "userMessage",
          id: randomUUID(),
          clientId: params.clientUserMessageId,
        },
        {
          type: "agentMessage",
          id: randomUUID(),
          phase: "final_answer",
          text: params.input.some((item) => item.type === "skill")
            ? JSON.stringify(params.input)
            : "reply from start " + starts,
        },
      ]);

      if (
        (liftOnDisconnect ||
          ["drop reply", "unloaded"].includes(params.input[0].text)) &&
        starts === 1
      ) {
        loaded =
          mode !== "managed reconnect unloaded" &&
          params.input[0].text !== "unloaded";

        // Another turn finished before recovery. The original prompt is on page two.
        const later = { ...turn, id: randomUUID() };
        thread.turns.push(later);

        itemsByTurn.set(later.id, [
          { type: "userMessage", id: randomUUID(), clientId: randomUUID() },
        ]);

        client.terminate();

        return;
      }

      send({
        method: "error",
        params: { threadId: thread.id, turnId: turn.id, willRetry: true },
      });

      reply({ turn: { ...turn, status: "inProgress" } });

      if (params.input[0].text === "receipt") {
        turn.status = "inProgress";

        return;
      }

      const tokens = {
        totalTokens: 15,
        inputTokens: 10,
        cachedInputTokens: 0,
        cacheWriteInputTokens: 0,
        outputTokens: 5,
        reasoningOutputTokens: 0,
      };

      const target = { threadId: thread.id, turnId: turn.id };

      if (params.input[0].text === "activity reconnect") {
        const search = {
          type: "webSearch",
          id: "lookup",
          action: null,
          query: "",
        };

        const thought = {
          type: "reasoning",
          id: "thought",
          content: ["private reasoning fixture"],
          summary: ["First public part", "Second public part"],
        };

        send({ method: "item/started", params: { ...target, item: search } });

        send({
          method: "item/completed",
          params: { ...target, item: thought },
        });

        itemsByTurn.get(turn.id).push(
          {
            ...search,
            action: {
              type: "findInPage",
              url: "https://example.com",
              pattern: "policy",
            },
          },
          thought,
          { ...thought, id: "empty", summary: [] },
        );

        client.close();

        return;
      }

      const reportUsage = (last) =>
        send({
          method: "thread/tokenUsage/updated",
          params: {
            ...target,
            tokenUsage: { last, total: tokens, modelContextWindow: 1000 },
          },
        });

      reportUsage(tokens);

      if (children && starts === 1) {
        const item = { type: "contextCompaction", id: randomUUID() };

        send({ method: "item/started", params: { ...target, item } });

        children.start(send, turn, itemsByTurn.get(turn.id), () => {
          children.interleave(send, tokens);

          reportUsage({
            ...tokens,
            totalTokens: 9,
            inputTokens: 0,
            outputTokens: 0,
          });

          reportUsage(tokens);

          // Recovery sees the measured item and an earlier compaction with no usage.
          itemsByTurn.get(turn.id).push({ ...item, id: randomUUID() }, item);
          client.close();
        });

        return;
      }

      send({ method: "turn/completed", params: { threadId: thread.id, turn } });
    }

    if (method === "turn/steer") {
      itemsByTurn.get(params.expectedTurnId).push({
        type: "userMessage",
        id: randomUUID(),
        clientId: params.clientUserMessageId,
      });

      client.terminate();

      return;
    }

    if (method === "thread/items/list") {
      if (
        mode === "child with missing root history" ||
        (mode === "child loses published root history" && droppedChildRead)
      ) {
        send({
          id,
          error: { code: -32603, message: "Root history unavailable" },
        });

        return;
      }

      const turn = thread.turns.find((entry) => entry.id === params.turnId);

      if (turn?.status === "inProgress") {
        send({
          id,
          error: { code: -32603, message: "History temporarily unavailable." },
        });

        turn.status = "completed";

        send({
          method: "turn/completed",
          params: { threadId: thread.id, turn },
        });

        return;
      }

      const i = Number(params.cursor ?? 0);

      const items = params.turnId
        ? itemsByTurn
            .get(params.turnId)
            .map((item) => ({ turnId: params.turnId, item }))
        : [...itemsByTurn].flatMap(([turnId, list]) =>
            list.map((item) => ({ turnId, item })),
          );

      if (params.sortDirection === "desc") items.reverse();

      reply({
        data: items.slice(i, i + 1),
        nextCursor: i + 1 < items.length ? String(i + 1) : null,
      });
    }
  });
});

server.listen(socket, () => {
  chmodSync(socket, 0o600);
  symlinkSync(socket, alias);
});

const exit = () => {
  if (mode !== "unconfirmed shutdown") rmSync(alias, { force: true });
  rmSync(directory, { recursive: true, force: true });
  process.exit(exitCode);
};

// Like Codex, a drain lets the running turn finish and a second signal forces exit.
process.on("SIGTERM", () => {
  if (mode !== "draining shutdown" || draining) exit();
  draining = true;
  setTimeout(exit, 300);
});
