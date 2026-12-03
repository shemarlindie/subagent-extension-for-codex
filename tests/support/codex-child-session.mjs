import { existsSync } from "node:fs";
import { join } from "node:path";

function expectedAnswer({ id, result, error }) {
  if (id === "human") return result?.decision === "decline";
  if (id === "unrelated") return Boolean(error);

  return result?.success === false;
}

// Native child frames on the root subscription, with one patch missed across reconnect.
export function childSession(root, missingHistory) {
  const child = {
    id: "child",
    cwd: root.cwd,
    parentThreadId: root.id,
    name: "Verify file edits",
    source: { subAgent: { thread_spawn: { agent_path: "/root/check_edits" } } },
  };

  const turn = { id: "child-turn", status: "inProgress" };
  const target = { threadId: child.id, turnId: turn.id };

  const patch = {
    type: "fileChange",
    id: "same-item",
    status: "completed",
    changes: [{ path: "child.txt", kind: { type: "add" }, diff: "child\n" }],
  };

  const lookup = {
    type: "mcpToolCall",
    id: "lookup",
    server: "cache",
    tool: "lookup",
    arguments: { key: "missing" },
  };

  let requests = 0;
  let onAnswers;

  return {
    loaded: () =>
      turn.rootTurnId && turn.status === "inProgress" ? [child.id] : [],
    start(send, rootTurn, items, after) {
      turn.rootTurnId = rootTurn.id;
      onAnswers = after;
      const parent = { threadId: root.id, turnId: rootTurn.id };

      const spawn = {
        type: "subAgentActivity",
        kind: "started",
        agentThreadId: child.id,
        agentPath: "/root/check_edits",
        id: "spawn",
        startedAtMs: 1_800_000_000_000,
        completedAtMs: 1_800_000_000_001,
        model: "fixture",
        reasoningEffort: "low",
      };

      items.push(spawn);

      if (!missingHistory) {
        send({ method: "item/completed", params: { ...parent, item: spawn } });
      }

      send({ method: "turn/started", params: { threadId: child.id, turn } });
      send({ method: "item/completed", params: { ...target, item: patch } });

      for (const tool of [
        "subx_update_plan",
        "subx_show_visual",
        "subx_wrap_up",
        "subx_visual_guide",
      ]) {
        send({
          id: tool,
          method: "item/tool/call",
          params: { ...target, tool, callId: tool, arguments: {} },
        });
      }

      send({
        id: "human",
        method: "item/commandExecution/requestApproval",
        params: {
          ...target,
          kind: "humanCommand",
          command: "echo fixture",
          availableDecisions: ["accept", "decline"],
        },
      });

      send({
        id: "unrelated",
        method: "item/tool/call",
        params: {
          threadId: "other",
          turnId: "other-turn",
          tool: "subx_update_plan",
          callId: "other",
          arguments: {},
        },
      });

      // The connection drops after the start. The result is available only in child history.
      send({
        method: "item/started",
        params: { ...target, item: { ...lookup, status: "inProgress" } },
      });
    },
    interleave(send, tokens) {
      send({
        method: "item/started",
        params: {
          ...target,
          item: { type: "contextCompaction", id: "compact-child" },
        },
      });

      send({
        method: "thread/tokenUsage/updated",
        params: {
          ...target,
          tokenUsage: {
            modelContextWindow: 1000,
            last: { ...tokens, totalTokens: 888 },
            total: { ...tokens, totalTokens: 999 },
          },
        },
      });

      send({
        method: "item/completed",
        params: {
          ...target,
          item: { type: "contextCompaction", id: "compact-child" },
        },
      });
    },
    handle(message, reply, failHistory) {
      const { id, method, params } = message;

      // Keep the child running through reconnect until the test receives the root reply.
      if (
        turn.status === "inProgress" &&
        existsSync(join(process.env.CODEX_HOME, "root-published"))
      ) {
        turn.status = "completed";
      }

      if (!method && typeof id === "string") {
        if (!expectedAnswer(message)) {
          throw new Error("Incorrect request routing for " + id);
        }

        if (++requests === 6) onAnswers();

        return true;
      }

      if (method === "thread/list") {
        reply({
          data:
            params.ancestorThreadId === root.id &&
            turn.rootTurnId &&
            (!params.includedThreadIds ||
              params.includedThreadIds.includes(child.id))
              ? [child]
              : [],
          nextCursor: null,
        });

        return true;
      }

      if (params?.threadId !== child.id) return false;

      if (method === "thread/turns/list") {
        const data = missingHistory
          ? [{ ...turn, id: "unavailable", status: "completed" }, turn]
          : [turn];

        reply({ data, nextCursor: null });
      } else if (method === "turn/interrupt") {
        turn.status = "interrupted";
        reply({});
      } else if (method === "thread/items/list") {
        if (params.turnId === "unavailable") {
          failHistory();

          return true;
        }

        const items = [
          patch,
          {
            ...patch,
            id: "missed",
            changes: [
              { path: "missed.txt", kind: { type: "add" }, diff: "missed\n" },
            ],
          },
          {
            ...lookup,
            status: "failed",
            result: {
              content: [{ type: "text", text: "Cache key not found" }],
            },
          },
        ];

        reply({
          data: items.map((item) => ({ turnId: turn.id, item })),
          nextCursor: null,
        });
      } else {
        return false;
      }

      return true;
    },
  };
}
