// Recorded fixtures are committed, so these tests cover the scrubbing that
// record-fixture.ts cannot check before writing: its leftover check finds only
// the home directory, host name, username and temporary paths.
import assert from "node:assert/strict";

import { test } from "vitest";

import type { EventEnvelope } from "../../../src/core/shared/events/event-contract.ts";
import {
  startSchema,
  type Task,
} from "../../../src/core/shared/tasks/model.ts";
import { leftovers, recordFixture } from "./recording.ts";

const home = "/Users/someone";
const root = "/private/var/folders/xy/T/run-abc";
const repository = `${root}/repo`;
const workspace = `${root}/wt/task_123`;

const task = {
  ...startSchema.parse({
    provider: "claude",
    description: "Review",
    repository,
  }),
  id: "task_123",
  title: "Review",
  owner: "verification",
  status: "completed",
  created_at: "2026-10-07T17:00:00.000Z",
  updated_at: "2026-10-07T17:01:00.000Z",
  completed_at: "2026-10-07T17:01:00.000Z",
  workspace,
  branch: "agent/task_123",
  session_id: "real-session",
  session_owner: "Someones-Mac.local",
  session_state_ref: `${home}/.claude/projects/${workspace.replace(/[^a-zA-Z0-9]/g, "-")}/real-session.jsonl`,
  created_by: "user",
  instructions_sent: 1,
  pending_steers: [],
  queue: [],
  turn: 2,
} as unknown as Task;

const init = {
  type: "system",
  subtype: "init",
  cwd: workspace,
  session_id: "real-session",
  model: "claude-opus-5-5",
  tools: ["Read"],
  skills: ["my-private-skill"],
  plugins: [{ name: "private-plugin", path: "builtin" }],
  mcp_servers: [{ name: "Private connector", status: "pending" }],
  memory_paths: { auto: `${home}/.claude/projects/x/memory/` },
  scratchpad_path: `${root}/scratch`,
};

const rateLimit = {
  type: "rate_limit_event",
  rate_limit_info: {
    status: "allowed",
    rateLimitType: "five_hour",
    utilization: 0.75,
    overageDisabledReason: "org_level_disabled",
  },
  session_id: "real-session",
};

const startedEvent: EventEnvelope = {
  id: 41,
  task_id: "task_123",
  type: "agent.started",
  timestamp: "2026-10-07T17:00:00.000Z",
  data: {
    model: init.model,
    tools: init.tools,
    response_ref: "init",
    raw_response: init,
  },
};

const events: EventEnvelope[] = [
  startedEvent,
  {
    id: 42,
    task_id: "task_123",
    type: "claude.activity",
    timestamp: "2026-10-07T17:00:05.000Z",
    data: { ...rateLimit, response_ref: "rate", raw_response: rateLimit },
  },
  {
    id: 43,
    task_id: "task_123",
    type: "task.instruction",
    timestamp: "2026-10-07T17:00:30.000Z",
    data: {
      message_id: "msg_1",
      message: "Carry on",
      from: "parent",
      delivery: "steer",
      request: "req_011CfoFZY4Mt23i4ncNSKMP5",
    },
  },
];

const recorded = recordFixture(task, events, {
  id: "preview-recorded-test",
  title: "Recorded: a test",
  start: "2026-10-02T11:00:00.000Z",
  firstId: 3000,
  conversationId: "dev-thread",
  home,
  host: "Someones-Mac.local",
  username: "someone",
});

test("a recording keeps nothing from the machine or account it ran on", () => {
  const text = JSON.stringify(recorded);

  for (const secret of [
    home,
    root,
    "Someones-Mac",
    "real-session",
    "task_123",
    "req_011",
    "my-private-skill",
    "private-plugin",
    "Private connector",
    "org_level_disabled",
    "utilization",
  ]) {
    assert.ok(!text.includes(secret), secret);
  }

  const [first, , instruction] = recorded.events;
  assert.ok(first);
  assert.ok(instruction);
  const started = first.data.raw_response as Record<string, unknown>;

  assert.equal(started.cwd, "/demo/data/worktrees/preview-recorded-test");
  assert.equal(started.session_id, "preview-session");
  assert.equal(started.memory_paths, undefined);
  assert.equal(instruction.data.request, "req_preview_0001");
});

test("leftovers finds values as they are and dash-encoded", () => {
  assert.deepEqual(
    leftovers('{"a":"-Users-someone-x","b":"Someones-Mac"}', [
      home,
      "Someones-Mac",
      "/private/tmp",
      "",
    ]),
    [home, "Someones-Mac"],
  );
});

test("thinking signatures are scrubbed in nested SDK blocks and stream deltas", () => {
  const data = {
    response_ref: "signatures",
    raw_response: {
      message: {
        content: [
          {
            type: "thinking",
            thinking: "Keep the reasoning text",
            signature: "opaque-thinking-signature",
          },
        ],
      },
      event: {
        delta: {
          type: "signature_delta",
          signature: "opaque-stream-signature",
        },
      },
      tool_input: { signature: "ordinary tool input" },
    },
  };

  const result = recordFixture(
    task,
    [{ ...startedEvent, type: "claude.activity", data }],
    {
      id: "preview-recorded-signatures",
      start: "2026-10-02T11:00:00.000Z",
      firstId: 1,
      home,
      host: "Someones-Mac.local",
      username: "someone",
    },
  );

  const text = JSON.stringify(result);
  assert.ok(!text.includes("opaque-thinking-signature"));
  assert.ok(!text.includes("opaque-stream-signature"));

  assert.deepEqual(result.events[0]?.data.raw_response, {
    message: {
      content: [
        {
          type: "thinking",
          thinking: "Keep the reasoning text",
          signature: "preview-signature",
        },
      ],
    },
    event: {
      delta: { type: "signature_delta", signature: "preview-signature" },
    },
    tool_input: data.raw_response.tool_input,
  });

  assert.equal(
    data.raw_response.message.content[0]?.signature,
    "opaque-thinking-signature",
  );

  assert.equal(
    data.raw_response.event.delta.signature,
    "opaque-stream-signature",
  );
});

test("replacements redact decoded strings and preserve literal replacement values", () => {
  const secret = 'secret "token"\nwith\\backslash';
  const replacement = 'safe "value"\nwith\\backslash';

  const result = recordFixture(
    { ...task, description: secret },
    [
      {
        ...startedEvent,
        type: "task.started",
        data: { [secret]: [secret, "marker", "x"] },
      },
    ],
    {
      id: "preview-recorded-escaped",
      start: "2026-10-02T11:00:00.000Z",
      firstId: 1,
      home,
      host: "Someones-Mac.local",
      username: "someone",
      replace: [
        [secret, replacement],
        ["marker", "/demo/label"],
        ["x", "removed"],
      ],
    },
  );

  assert.equal(result.task.description, replacement);

  const [resultEvent] = result.events;
  assert.ok(resultEvent);

  assert.deepEqual(resultEvent.data, {
    [replacement]: [replacement, "/demo/label", "removed"],
  });

  assert.equal(task.description, "Review");
  assert.deepEqual(startedEvent.data.raw_response, init);
});

test("Codex replay keeps a late child's identity and native tool times", () => {
  const thread = "bc04e0f8-8d87-4126-ab1c-a6d668434343";
  const nativeTurn = "21b8e676-3036-48bf-a67f-dad48ea7a24a";
  // A home outside the user's home directory needs its own replacement.
  const codexHome = "/Volumes/team-project/codex-config";
  const id = JSON.stringify([thread, nativeTurn, "private-item"]);

  const agent_origin = {
    thread_id: thread,
    parent_thread_id: task.session_id,
    turn_id: nativeTurn,
  };

  const timestamp = "2026-10-07T17:00:10.000Z";
  const start = "2026-10-07T17:00:02.000Z";
  const event = { task_id: task.id, timestamp };

  const result = recordFixture(
    {
      ...task,
      provider: "codex",
      provider_options: {
        codex: {
          approval_decider: "user",
          effective: {
            home: codexHome,
            permission_profile: "read-only",
            subagents: true,
          },
        },
      },
      execution: {
        turn: 2,
        sent_before: 0,
        owner: "private-owner",
        deadline: null,
      },
    },
    [
      {
        ...event,
        id: 8,
        type: "agent.input_required",
        data: {
          request: {
            id: "request-1",
            tool: "AskUserQuestion",
            kind: "question",
            input: {
              agent_origin: {
                ...agent_origin,
                turn_id: "private-question-turn",
              },
            },
          },
        },
      },
      {
        ...event,
        id: 7,
        type: "tool.completed",
        occurred_at: "2026-10-07T17:00:04.000Z",
        data: {
          id,
          agent_origin,
          service_turn: 1,
          started_at: start,
          content: `sample result from ${codexHome}/config.toml`,
        },
      },
      {
        ...event,
        id: 5,
        type: "tool.started",
        occurred_at: start,
        data: { id, agent_origin, service_turn: 1 },
      },
      {
        ...event,
        id: 3,
        type: "tool.completed",
        data: {
          id: "spawn-item",
          name: "Started Child 68434343",
          child_lifecycle: { thread_id: thread, kind: "started" },
        },
      },
    ],
    {
      id: "preview-child",
      start: "2026-10-02T11:00:10.000Z",
      firstId: 20,
      home,
      host: "Someones-Mac.local",
      username: "someone",
    },
  );

  const [marker, opened, closed] = result.events;
  assert.ok(marker && opened && closed);
  const origin = opened.data.agent_origin as typeof agent_origin;

  assert.deepEqual(marker.data.child_lifecycle, {
    thread_id: origin.thread_id,
    kind: "started",
  });

  assert.equal(marker.data.name, "Started Child " + origin.thread_id.slice(-8));
  assert.deepEqual(closed.data.agent_origin, origin);
  assert.equal(origin.parent_thread_id, result.task.session_id);
  assert.equal(closed.data.service_turn, 1);
  assert.equal(opened.data.id, closed.data.id);
  assert.notEqual(marker.data.id, opened.data.id);
  assert.equal(opened.occurred_at, "2026-10-02T11:00:02.000Z");
  assert.equal(closed.occurred_at, "2026-10-02T11:00:04.000Z");
  assert.equal(closed.data.started_at, opened.occurred_at);

  assert.equal(
    closed.data.content,
    "sample result from /demo/codex/config.toml",
  );

  for (const value of [
    codexHome,
    thread,
    nativeTurn,
    "private-item",
    "private-owner",
    "private-question-turn",
  ]) {
    assert.ok(!JSON.stringify(result).includes(value));
  }
});

test("a Codex project that is also its home keeps the project path", () => {
  const recorded = recordFixture(
    {
      ...task,
      provider: "codex",
      provider_options: {
        codex: {
          approval_decider: "user",
          effective: {
            home: repository,
            permission_profile: "read-only",
            subagents: true,
          },
        },
      },
    },
    [],
    {
      id: "preview-home",
      start: "2026-10-02T11:00:00.000Z",
      firstId: 1,
      home,
      host: "Someones-Mac.local",
      username: "someone",
    },
  );

  assert.equal(recorded.task.repository, "/demo/project");
});
