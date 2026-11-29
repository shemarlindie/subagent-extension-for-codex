#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { WebSocketServer } from "ws";

const alias = process.argv[process.argv.indexOf("--listen") + 1].slice(
  "unix://".length,
);

const directory = mkdtempSync(join(tmpdir(), "native-"));
const socket = join(directory, "s");
const server = createServer();
const ws = new WebSocketServer({ server });
const thread = { id: randomUUID(), cwd: process.cwd(), turns: [] };
thread.path = join(process.env.CODEX_HOME, "sessions", thread.id + ".jsonl");
const itemsByTurn = new Map();
let starts = 0;
let exitCode = 0;

ws.on("connection", (client) => {
  client.on("message", (bytes) => {
    const { method, id, params } = JSON.parse(bytes.toString());
    const send = (value) => client.send(JSON.stringify(value));
    const reply = (result) => send({ id, result });

    if (method === "initialize") reply({});

    if (method === "server/diagnostics") {
      reply({ process: { id: process.pid } });
    }

    if (method === "thread/start" || method === "thread/resume") {
      reply({
        ...params,
        thread: { ...thread, turns: [] },
        activePermissionProfile: { id: params.permissions },
      });
    }

    if (method === "thread/turns/list") {
      const turns = thread.turns.toReversed();
      const index = Number(params.cursor ?? 0);

      reply({
        data: turns.slice(index, index + 1),
        nextCursor: index + 1 < turns.length ? String(index + 1) : null,
      });
    }

    if (method === "turn/start") {
      starts++;
      if (params.input[0].text === "shutdown failure") exitCode = 2;
      const fail = params.input[0].text === "fail";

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
          text: "reply from start " + starts,
        },
      ]);

      if (params.input[0].text === "drop reply" && starts === 1) {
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
      const items = itemsByTurn.get(params.turnId);

      reply({
        data: [{ turnId: params.turnId, item: items[i] }],
        nextCursor: i + 1 < items.length ? String(i + 1) : null,
      });
    }

    if (method === "thread/unsubscribe") reply({ status: "unsubscribed" });
  });
});

server.listen(socket, () => {
  chmodSync(socket, 0o600);
  symlinkSync(socket, alias);
});

process.on("SIGTERM", () => {
  rmSync(alias, { force: true });
  rmSync(directory, { recursive: true, force: true });
  process.exit(exitCode);
});
