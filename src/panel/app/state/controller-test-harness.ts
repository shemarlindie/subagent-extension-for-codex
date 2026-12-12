// Test-only Controller harness. The source-boundaries lint rule and the panel
// build reject production imports of `*-test-harness` modules.
import assert from "node:assert/strict";

import { composeHeldView } from "../../../../dev/panel/scenarios/view-tools.ts";
import {
  panelSettingsDefaults,
  settingsDefaults,
} from "../../../core/shared/settings/settings-schema.ts";
import { decodePanelToolResult } from "../../transports/event-decoding.ts";
import { Controller } from "./controller.ts";
import type {
  Defaults,
  PanelData,
  Task,
  Transport,
  TransportEvents,
  UiStatePersistence,
} from "./types.ts";

export function deferred<T>() {
  return Promise.withResolvers<T>();
}

export const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

const initialDefaults = settingsDefaults("claude");

export const defaults: Defaults = {
  ...initialDefaults,
  task: {
    ...initialDefaults.task,
    budget: {
      ...initialDefaults.task.budget,
      max_runtime_minutes: { enabled: true, amount: 0.5 },
    },
  },
};

export function task(
  id: string,
  repository = "/repo/a",
  conversation_id?: string,
): Task {
  return {
    id,
    repository,
    conversation_id,
    revision: "HEAD",
    provider: "claude",
    worker_profile: "reviewer",
    title: "Review",
    description: "Review",
    workspace_strategy: "worktree",
    budget: { max_runtime_minutes: 20, max_cost_usd: null },
    owner: "owner",
    status: "running",
    created_at: "",
    updated_at: "",
    created_by: "user",
    pending_steers: [],
    queue: [],
    turn: 1,
    runtime_ms: 0,
  };
}

const viewReads: Record<string, string> = {
  projects: "list_projects",
  list: "app_list_tasks",
};

type Poll = {
  after?: string;
  draft?: { task_id: string };
  wait_id?: string;
  replaces?: string;
};

export class FakeTransport implements Transport {
  embedded = true;
  initialConversation?: Transport["initialConversation"];
  watch?: () => void;
  send?: Transport["send"];
  events!: TransportEvents;
  calls: { name: string; args: Record<string, unknown> }[] = [];
  watches = 0;
  disposals = 0;
  connectGate?: Promise<void>;
  tasks: Task[] = [];
  context: PanelData = { panel_scope: { conversation_id: null } };
  projects = [{ repository: "/repo/a", kind: "repository" }];
  handler?: (name: string, args: Record<string, unknown>) => unknown;
  shared: Record<string, unknown>[] = [];
  /** The revision views return. */
  revision = "boot:1";

  /** Includes immediate view and draft reads as well as long polls. */
  get updateReads() {
    return this.calls
      .filter(({ name }) => name === "app_wait_for_updates")
      .map(({ args }) => args);
  }

  get polls(): Poll[] {
    return this.updateReads.filter((args) => args.wait_ms);
  }

  async connect(events: TransportEvents) {
    this.events = events;
    await this.connectGate;
  }

  async saveFile() {
    return "unsupported" as const;
  }

  async tool<T>(
    name: string,
    args: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    this.calls.push({ name, args });
    const answer = this.handler?.(name, args);

    if (answer !== undefined) {
      return decodePanelToolResult<T>(name, await Promise.resolve(answer));
    }

    if (name === "app_wait_for_updates") {
      // Only a wait for changes since the current revision stays open.
      if (args.wait_ms && args.after === this.revision) {
        return new Promise<T>((_, reject) =>
          signal?.addEventListener("abort", () => reject(new Error("Aborted"))),
        );
      }

      // The list and projects come from their tools. Tests hold or replace
      // another part through `view.<part>`.
      const view = args.view
        ? await composeHeldView(args.view, (part, partArgs) =>
            this.tool(viewReads[part] ?? `view.${part}`, partArgs),
          )
        : undefined;

      return decodePanelToolResult<T>(name, {
        revision: this.revision,
        view,
        ...(args.draft ? { draft: null, running: true } : {}),
      });
    }

    const values: Record<string, unknown> = {
      get_panel_context: this.context,
      list_projects: this.projects,
      list_workers: [
        { provider: "claude", profiles: ["reviewer"], capabilities: {} },
      ],
      app_list_tasks: { tasks: this.tasks },
      "view.activity": { events: [] },
      app_record_timing: {},
      app_get_change_counts: {
        scope: "task",
        files: 0,
        additions: 0,
        deletions: 0,
      },
      "view.chat": { items: [], next_cursor: 0 },
      "view.pending": { tasks: [] },
      "view.settings": panelSettingsDefaults,
      get_message: { message: { id: "parent_1" } },
      get_settings: { values: defaults },
    };

    assert.ok(name in values, `Unexpected tool ${name}`);

    return decodePanelToolResult<T>(name, values[name]);
  }

  async share(data: Record<string, unknown>) {
    this.shared.push(data);
  }

  streamUpdates() {
    this.watch = () => this.watches++;
  }

  dispose() {
    this.disposals++;
  }
}

export function setup(wide = false) {
  const transport = new FakeTransport();

  const visibility = new Set<() => void>();

  const environment = {
    hidden: () => false,
    wide: () => wide,
    onVisibilityChange(listener: () => void) {
      visibility.add(listener);

      return () => visibility.delete(listener);
    },
    /** Shows or hides the panel and tells the controller, as the browser does. */
    setHidden(hidden: boolean) {
      environment.hidden = () => hidden;
      for (const listener of visibility) listener();
    },
  };

  const controller = new Controller(transport, environment);

  return { transport, controller, environment };
}

export function setupWithViewState(
  initial: UiStatePersistence["initial"],
  transport = new FakeTransport(),
) {
  const saved: UiStatePersistence["initial"][] = [];

  const controller = new Controller(
    transport,
    { hidden: () => false, wide: () => true },
    { initial, save: (state) => saved.push(state) },
  );

  return { transport, controller, saved };
}
