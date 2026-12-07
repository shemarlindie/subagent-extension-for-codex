import type {
  FileEdit,
  RunContext,
} from "../../src/core/service/features/providers/types.ts";
import { startSchema, type Task } from "../../src/core/shared/tasks/model.ts";
import {
  claudeOverrideDefaults,
  resolveClaudePolicy,
} from "../../src/providers/claude/shared/permissions.ts";
import {
  FixtureProvider,
  type FixtureProviderOptions,
} from "./fixture-provider.ts";

export function task(id = "task_fixture"): Task {
  return {
    ...startSchema.parse({
      repository: "/repo",
      provider: "fixture",
      description: "Exercise the fixture provider",
    }),
    id,
    title: "Fixture test",
    owner: "alice",
    created_by: "user",
    repository: "/fixture/repository",
    status: "running",
    created_at: "2026-10-10T00:00:00.000Z",
    updated_at: "2026-10-10T00:00:00.000Z",
    turn: 1,
    runtime_ms: 0,
    instructions_sent: 0,
    pending_steers: [],
    queue: [],
    provider_options: {
      fixture: {
        permission_mode: "default",
        approval_decider: "user",
        permission_source: "setting",
        claude_policy: resolveClaudePolicy(claudeOverrideDefaults),
      },
    },
  };
}

export function context(currentTask = task()) {
  const edits: FileEdit[] = [];
  const controller = new AbortController();
  const events: { type: string; data: Record<string, unknown> }[] = [];
  const inputs: string[] = [];
  const sessions: { id: string; stateRef: string }[] = [];

  const runContext = {
    task: currentTask,
    fileChanged: (edit: FileEdit) => {
      edits.push(edit);
    },
    editUnrecorded: () => {},
    signal: controller.signal,
    acceptSteers: () => {},
    promptSent: () => {},
    steerTaken: () => {},
    planUpdated: () => {},
    visualShown: () => 1,
    wrappedUp: () => {},
    delta: () => {},
    emit: (type: string, data: Record<string, unknown>) =>
      events.push({ type, data }),
    emitOpaque: (type: string, data: Record<string, unknown>) =>
      events.push({ type, data }),
    session: (id: string, stateRef: string) => sessions.push({ id, stateRef }),
    input: async (tool: string) => {
      inputs.push(tool);

      return tool === "AskUserQuestion"
        ? { input: { answer: "fixture answer" } }
        : { approved: true };
    },
  } as unknown as RunContext;

  return { edits, events, inputs, sessions, runContext, controller };
}

/** Keep incidental provider work immediate while preserving explicit timing markers. */
export function fixtureProvider(options: FixtureProviderOptions = {}) {
  return new FixtureProvider({ turnDelayMs: 0, replyPaceMs: 0, ...options });
}
