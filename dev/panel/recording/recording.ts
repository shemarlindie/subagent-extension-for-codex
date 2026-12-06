import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import type { RunContext } from "../../../src/core/service/features/providers/types.ts";
import { withoutPrivateTaskState } from "../../../src/core/service/platform/server/tools.ts";
import type { EventEnvelope } from "../../../src/core/shared/events/event-contract.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
// Turns a task recorded from a real run into a preview fixture: its task
// record and events, with everything specific to the machine and account it
// ran on replaced, so the file can be committed. See
// docs/development.md#recorded-fixtures.
import {
  claudeMessageNormalizer,
  keptMeasurements,
  type ClaudeMeasurements,
} from "../../../src/providers/claude/service/events/normalize.ts";
import { originalResponseLookup } from "../../../src/providers/claude/shared/responses.ts";
import {
  codexHomeReplacement,
  codexRecordingIds,
} from "./codex-recording-ids.ts";

/** A recorded run, as `dev/panel/recorded/*.json` stores it. */
export type RecordedFixture = { task: Task; events: EventEnvelope[] };

export type RecordingOptions = {
  /** The fixture task's id; `preview-recorded-<name>` by convention. */
  id: string;
  title?: string;
  /** When the recording starts; later events keep their spacing. */
  start: string;
  /** The first event id; ids must not overlap other fixtures'. */
  firstId: number;
  conversationId?: string;
  /** Paths and names to replace, besides the task's own (longest first). */
  replace?: [from: string, to: string][];
};

/** Where recorded tasks appear to run. */
const FIXTURE_REPOSITORY = "/demo/project";
const FIXTURE_HOME = "/demo/home";
const FIXTURE_HOST = "preview-host";
const FIXTURE_SESSION = "preview-session";

/** Fields of a system/init message that describe the user's own setup. */
const INIT_SCRUB: Record<string, unknown> = {
  skills: [],
  plugins: [],
  mcp_servers: [],
  slash_commands: [],
  terminal_slash_commands: [],
  agents: ["general-purpose"],
};

const INIT_DROP = ["memory_paths", "messaging_socket_path", "scratchpad_path"];

/** Task fields that point at the recording machine's checkout. */
const WORKSPACE_FIELDS = [
  "workspace",
  "branch",
  "base_commit",
  "session_state_ref",
] as const;

/** Claude names a session's project directory after its path this way. */
const projectDirectory = (path: string) => path.replace(/[^a-zA-Z0-9]/g, "-");

/** Events the Claude provider derives from an SDK message. */
const PROVIDER_EVENTS = new Set([
  "claude.activity",
  "agent.started",
  "agent.completed",
  "agent.message",
  "agent.content",
  "tool.started",
  "tool.completed",
]);

/**
 * Move a task and its events onto the fixture timeline, stripping private task
 * state, profile instructions and machine identifiers. Codex keeps normalized
 * payloads with aliased native identities and shifted occurrence and tool start
 * times. Claude events are rebuilt from their sanitized SDK responses.
 */
export function recordFixture(
  task: Task,
  events: EventEnvelope[],
  options: RecordingOptions & { home: string; host: string; username: string },
): RecordedFixture {
  const sorted = [...events].sort((a, b) => a.id - b.id);
  const codex = task.provider === "codex";

  const replacements: [string, string][] = [
    ...(options.replace ?? []),
    [task.id, options.id],
    ...(codex
      ? [
          ...codexRecordingIds(sorted, task.session_id),
          ...codexHomeReplacement(task),
        ]
      : []),
    ...(task.session_id
      ? [[task.session_id, FIXTURE_SESSION] as [string, string]]
      : []),
    // A current_repo task's workspace is the repository itself.
    ...(task.workspace && task.workspace !== task.repository
      ? [
          [task.workspace, `/demo/data/worktrees/${options.id}`] as [
            string,
            string,
          ],
        ]
      : []),
    [task.repository, FIXTURE_REPOSITORY],
    // The run's directory, unless it is a top-level one such as /tmp, which
    // would also match unrelated text.
    ...(parent(task.repository).split("/").length > 2
      ? [[parent(task.repository), "/demo/data"] as [string, string]]
      : []),
    [options.home, FIXTURE_HOME],
    [options.host, FIXTURE_HOST],
    [options.username, "demo-user"],
  ];

  // Encoded project directories first, since they contain no slashes.
  const pairs = [
    ...replacements
      .filter(([from]) => projectDirectory(from) !== from)
      .map(
        ([from, to]) =>
          [projectDirectory(from), projectDirectory(to)] as [string, string],
      ),
    ...replacements,
  ]
    .filter(([from]) => from.length > 0)
    .sort(([a], [b]) => b.length - a.length);

  let requests = 0;
  const requestIds = new Map<string, string>();

  const sanitizeText = (value: string): string => {
    let text = value;
    for (const [from, to] of pairs) text = text.split(from).join(to);

    text = text.replace(/req_[A-Za-z0-9]{8,}/g, (id) => {
      const known = requestIds.get(id);
      if (known) return known;
      const next = `req_preview_${String(++requests).padStart(4, "0")}`;
      requestIds.set(id, next);

      return next;
    });

    return text;
  };

  // Replace decoded strings and keys so quotes, newlines and backslashes
  // stay valid JSON and literal replacement values keep their spelling.
  const sanitizeValue = (value: unknown): unknown => {
    if (typeof value === "string") return sanitizeText(value);
    if (Array.isArray(value)) return value.map(sanitizeValue);

    if (value && typeof value === "object") {
      const block = value as Record<string, unknown>;

      const hasThinkingSignature =
        block.type === "thinking" || block.type === "signature_delta";

      return Object.fromEntries(
        Object.entries(value).map(([key, child]) => [
          sanitizeText(key),
          hasThinkingSignature &&
          key === "signature" &&
          typeof child === "string"
            ? "preview-signature"
            : sanitizeValue(child),
        ]),
      );
    }

    return value;
  };

  const sanitize = <T>(value: T): T =>
    sanitizeValue(JSON.parse(JSON.stringify(value))) as T;

  const origin = Date.parse(sorted[0]?.timestamp ?? task.created_at);
  const shift = Date.parse(options.start) - origin;

  const moved = (time: string) =>
    new Date(Date.parse(time) + shift).toISOString();

  const claudeData = codex
    ? undefined
    : claudeRecordingData(sorted, options, sanitize, moved);

  const recorded = sorted.map((event, index) => {
    let data: Record<string, unknown>;
    let occurredAt = event.occurred_at ? moved(event.occurred_at) : undefined;

    if (claudeData) {
      ({ data, occurredAt } = claudeData(event, index));
    } else {
      const { raw_response: _raw, response_ref: _ref, ...fields } = event.data;
      data = sanitize(fields);

      if (
        event.type === "tool.completed" &&
        typeof fields.started_at === "string"
      ) {
        data.started_at = moved(fields.started_at);
      }
    }

    return {
      id: options.firstId + index,
      task_id: options.id,
      type: event.type,
      timestamp: moved(event.timestamp),
      ...(occurredAt && { occurred_at: occurredAt }),
      data,
    };
  });

  const clean = sanitize(withoutPrivateTaskState(task)) as Task;
  delete clean.profile_instructions;
  if (codex && clean.session_owner) clean.session_owner = FIXTURE_HOST;

  for (const field of WORKSPACE_FIELDS) delete clean[field];

  return {
    task: {
      ...clean,
      id: options.id,
      owner: "preview",
      ...(options.title ? { title: options.title } : {}),
      ...(options.conversationId
        ? { conversation_id: options.conversationId }
        : {}),
      created_at: moved(task.created_at),
      updated_at: moved(task.updated_at),
      ...(task.started_at ? { started_at: moved(task.started_at) } : {}),
      ...(task.completed_at ? { completed_at: moved(task.completed_at) } : {}),
      ...(task.run_started_at
        ? { run_started_at: moved(task.run_started_at) }
        : {}),
    },
    events: recorded,
  };
}

/**
 * Rebuild each group of Claude events once from its sanitized SDK message,
 * with the message's native time shifted like the events'.
 */
function claudeRecordingData(
  events: EventEnvelope[],
  options: RecordingOptions,
  sanitize: <T>(value: T) => T,
  moved: (time: string) => string,
) {
  const lookup = originalResponseLookup(events);
  const responseRefs = new Map<string, string>();
  const derivedEvents = new Map<string, DerivedEvent[]>();
  const normalize = claudeMessageNormalizer();

  return (event: EventEnvelope, index: number) => {
    const { raw_response: _raw, response_ref: ref, ...fields } = event.data;
    const identity = typeof ref === "string" ? ref : undefined;
    const original = identity ? lookup(event) : undefined;

    if ((identity || PROVIDER_EVENTS.has(event.type)) && !original) {
      throw new Error(
        `Original response unavailable for ${event.task_id}#${event.id}. Run the task with SUBAGENT_PLATFORM_FULL_EVENTS=1 before recording.`,
      );
    }

    if (identity && original) {
      const first = !responseRefs.has(identity);
      let raw: SDKMessage | undefined;

      if (first) {
        raw = sanitize(original);

        if (raw.type === "system" && raw.subtype === "init") {
          Object.assign(raw, INIT_SCRUB);

          for (const key of INIT_DROP) {
            delete (raw as unknown as Record<string, unknown>)[key];
          }
        }

        scrubRateLimits(raw, options.start);

        if ("timestamp" in raw && raw.timestamp) {
          raw.timestamp = moved(raw.timestamp);
        }

        responseRefs.set(identity, `response-${options.firstId + index}`);

        derivedEvents.set(
          identity,
          derivedFrom(raw, normalize, keptMeasurements(fields)),
        );
      }

      const derived = derivedEvents.get(identity)?.shift();

      if (derived?.type !== event.type) {
        throw new Error(
          `${event.task_id}#${event.id} differs from what the provider derives from its original response`,
        );
      }

      return {
        data: {
          ...derived.data,
          response_ref: responseRefs.get(identity),
          ...(raw ? { raw_response: raw } : {}),
        },
        occurredAt: derived.occurredAt,
      };
    }

    const data = sanitize(fields);
    scrubRateLimits(data, options.start);

    return { data, occurredAt: undefined };
  };
}

type DerivedEvent = {
  type: string;
  data: Record<string, unknown>;
  occurredAt?: string;
};

/** The events the provider derives from an original response today. */
function derivedFrom(
  original: SDKMessage,
  normalize: ReturnType<typeof claudeMessageNormalizer>,
  measured: ClaudeMeasurements | undefined,
) {
  const events: DerivedEvent[] = [];

  const emit = (
    type: string,
    data: Record<string, unknown>,
    occurredAt?: string,
  ) => events.push({ type, data, occurredAt });

  normalize(
    { emit, emitOpaque: emit } as unknown as RunContext,
    original,
    measured,
  );

  return events;
}

const parent = (path: string) => path.replace(/\/[^/]+\/?$/, "");

/**
 * The values from `values` that a recording's text still contains, as they
 * are or dash-encoded as Claude's project directories.
 */
export function leftovers(text: string, values: string[]) {
  return values.filter(
    (value) =>
      value.length > 1 &&
      (text.includes(value) || text.includes(projectDirectory(value))),
  );
}

/**
 * Usage levels and overage policy describe the account, so every
 * `rate_limit_info`, in the SDK message and the event's copy of its fields,
 * keeps only its status and window, resetting five hours after `start`.
 */
function scrubRateLimits(value: unknown, start: string) {
  if (!value || typeof value !== "object") return;

  for (const [key, child] of Object.entries(value)) {
    if (key === "rate_limit_info" && child && typeof child === "object") {
      const info = child as Record<string, unknown>;

      (value as Record<string, unknown>)[key] = {
        status: info.status,
        rateLimitType: info.rateLimitType,
        resetsAt: Math.floor(Date.parse(start) / 1000) + 5 * 3600,
      };
    } else {
      scrubRateLimits(child, start);
    }
  }
}
