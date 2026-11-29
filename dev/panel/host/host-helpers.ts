// Pure helpers for the panel dev host (host.tsx), kept apart from the
// component so tests can import them without mounting the page.
import type { McpUiDisplayMode } from "@modelcontextprotocol/ext-apps/app-bridge";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import type { ProviderPolicy } from "../../../src/core/shared/providers/types.ts";
import { SendRejectedError } from "../../../src/core/shared/tasks/conversation/send-errors.ts";
import type { Task } from "../../../src/core/shared/tasks/model.ts";
import type { PreviewPlanUsageState } from "../scenarios/plan-usage.ts";
import { previewManagedPolicy } from "../scenarios/preview-models.ts";
import { previewTool, type PreviewOptions } from "../scenarios/tools.ts";
import { saveSettings } from "../scenarios/view-tools.ts";

export type Settings = {
  source: "fixtures" | "live";
  launch: "thread" | "global";
  theme: "light" | "dark";
  displayMode: McpUiDisplayMode;
  width: string;
  canSend: boolean;
  canShare: boolean;
  canDownload: boolean;
  /** Advertises `openai/files`. The host logs each open instead of showing it. */
  canOpenFiles: boolean;
  showInspector: boolean;
  threadId: string;
  cwd: string;
  /** Fixtures only; the live service uses the user's own setting. */
  autoRegister: boolean;
  /** Fixtures only; the live service checks the installed Claude Code. */
  claudeUnavailable: boolean;
  /** Fixtures only; the live service reports the user's own sign-in. */
  claudeSignInEnding: boolean;
  /** Fixtures only, as JSON; the live service asks each provider. */
  managedPolicy: string;
  /** Fixtures only; the live service reads the account's plan usage. */
  planUsage: PreviewPlanUsageState;
  /** Fixtures only; lets the preview simulate successful budget updates. */
  successfulBudgetUpdates: boolean;
  /** Fixtures only; delays content reads so loading placeholders can be inspected. */
  slowAsyncReads: boolean;
  /** Projects registered in fixtures mode, kept until Reset. */
  addedProjects: string[];
  removedProjects?: string[];
  projectNames?: Record<string, string>;
  styles: string;
};

export function hasProjectEdits(
  settings: Pick<
    Settings,
    "addedProjects" | "removedProjects" | "projectNames"
  >,
) {
  return Boolean(
    settings.addedProjects.length ||
    settings.removedProjects?.length ||
    Object.keys(settings.projectNames ?? {}).length,
  );
}

export function removeFixtureProject(
  edits: { removed: string[]; names: Record<string, string> },
  repository: string,
) {
  const names = { ...edits.names };
  delete names[repository];

  return { removed: [...new Set([...edits.removed, repository])], names };
}

/** Codex sends cwd as a file URI, so convert typed paths before storing them. */
export function normalizeCwd(value: string) {
  const cwd = value.trim();
  if (!cwd.startsWith("/")) return cwd;
  // The pathname setter also escapes "#" and "?", which encodeURI keeps.
  const url = new URL("file:///");
  url.pathname = cwd;

  return url.href;
}

export const WIDTHS = [
  ["360", "360px"],
  ["480", "480px"],
  ["760", "760px"],
  ["fill", "Fill"],
] as const;

// Each URL param names a toolbar choice and the values it accepts.
const URL_SETTINGS: Record<string, [keyof Settings, readonly string[]]> = {
  data: ["source", ["fixtures", "live"]],
  launch: ["launch", ["thread", "global"]],
  theme: ["theme", ["light", "dark"]],
  display: ["displayMode", ["inline", "fullscreen"]],
  width: ["width", WIDTHS.map(([value]) => value)],
};

/**
 * Toolbar choices a link sets, such as `?display=fullscreen&launch=global`.
 * They apply over the saved settings and are saved with them. Unknown values
 * are ignored.
 */
export function urlSettings(search: string): Partial<Settings> {
  const params = new URLSearchParams(search);

  return Object.fromEntries(
    Object.entries(URL_SETTINGS).flatMap(([param, [key, values]]) => {
      const value = params.get(param);

      return value && values.includes(value) ? [[key, value]] : [];
    }),
  );
}

/** Saved settings over the defaults; unreadable storage falls back to them. */
export function settingsFrom(defaults: Settings, stored: string | null) {
  try {
    const parsed = JSON.parse(stored ?? "{}") as Record<string, unknown>;

    // Older dev hosts saved policy fixtures under this key.
    if (typeof parsed.orgPolicy === "string") {
      parsed.managedPolicy ??= parsed.orgPolicy;
    }

    const saved = Object.fromEntries(
      Object.entries(parsed).filter(([key]) => Object.hasOwn(defaults, key)),
    ) as Partial<Settings>;

    // Earlier hosts saved only the policy's source, which applied the fixture
    // policy. Keep it applying, as JSON.
    if (saved.managedPolicy === "device" || saved.managedPolicy === "console") {
      saved.managedPolicy = JSON.stringify({
        ...previewManagedPolicy,
        source: saved.managedPolicy,
      });
    }

    return { ...defaults, ...saved };
  } catch {
    return defaults;
  }
}

export function parseStyles(text: string): Record<string, string> | undefined {
  try {
    const value = JSON.parse(text);

    // Accept either the variables map or a whole hostContext.styles object.
    return value?.variables ?? value;
  } catch {
    return undefined;
  }
}

/** A flat policy is the existing Claude-only fixture format. */
export function parseManagedPolicies(
  text: string,
): PreviewOptions["managedPolicy"] {
  try {
    const input: unknown = JSON.parse(text);

    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return undefined;
    }

    const policies =
      "claude" in input || "codex" in input ? input : { claude: input };

    const result: Partial<Record<"claude" | "codex", ProviderPolicy>> = {};

    for (const provider of ["claude", "codex"] as const) {
      const value = Reflect.get(policies, provider);
      if (value === undefined) continue;

      if (!value || typeof value !== "object" || Array.isArray(value)) {
        return undefined;
      }

      result[provider] = { managed: true, blocked: [], notes: [], ...value };
    }

    return result;
  } catch {
    return undefined;
  }
}

/** Request metadata Codex attaches to tool calls from a thread. */
export function codexMeta(
  settings: Pick<Settings, "launch" | "threadId" | "cwd">,
) {
  if (settings.launch === "global") return undefined;

  return {
    ...(settings.threadId ? { threadId: settings.threadId } : {}),
    ...(settings.cwd
      ? { "codex/sandbox-state-meta": { sandboxCwd: settings.cwd } }
      : {}),
  };
}

/**
 * Fixture stand-in for the service's withConversation: Codex launches with
 * empty arguments, and the service turns the thread metadata into these.
 */
export function fixtureLaunchArgs(
  settings: Pick<Settings, "launch" | "threadId" | "cwd">,
) {
  const meta = codexMeta(settings);
  if (!meta) return {};

  return {
    ...(meta.threadId ? { conversation_id: meta.threadId } : {}),
    ...(meta["codex/sandbox-state-meta"]
      ? { host_directory: meta["codex/sandbox-state-meta"].sandboxCwd }
      : {}),
  };
}

/**
 * Fixture tools the Vite dev server answers with the real service code
 * (dev/panel/fixture-service/service.ts), for behavior the browser fixtures cannot fake.
 * The browser fixtures do not answer them. Changes are read from real Git
 * repositories built from dev/panel/scenarios/change-fixtures.ts.
 */
export const FIXTURE_SERVICE_TOOLS: string[] = [
  "app_get_change_counts",
  "app_get_change_list",
  "app_get_file_change",
  "get_changed_file",
  "app_remove_worktree",
  "app_delete_branch",
  "app_get_attachment",
  "app_get_attachment_path",
  "app_stage_file",
  "app_get_task_file_path",
];

const FIXTURE_SERVICE_PATH = "/fixture-service/tools/";

/** Calls a fixture tool on the Vite dev server, shaped like fixtureCall's result. */
export async function fixtureServiceCall(
  name: string,
  args: Record<string, unknown>,
  request: typeof fetch = fetch,
): Promise<CallToolResult> {
  try {
    const response = await request(FIXTURE_SERVICE_PATH + name, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });

    const body = (await response.json()) as {
      result?: unknown;
      error?: string;
    };

    if (!response.ok) throw new Error(body.error ?? response.statusText);

    return {
      content: [{ type: "text", text: JSON.stringify(body.result) }],
      structuredContent: { result: body.result },
    };
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: errorText(error),
        },
      ],
    };
  }
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A fixture result shaped like the service's MCP tool result. */
export function fixtureCall(
  name: string,
  args: Record<string, unknown>,
  options: PreviewOptions,
): CallToolResult {
  try {
    // Fixtures keep panel settings, so preview toggles such as Wrap lines stick.
    const result =
      name === "app_update_settings"
        ? saveSettings(args.set)
        : previewTool(name, args, options);

    // The openers and settings tools return their payload unwrapped.
    const unwrapped =
      name.includes("open_subagent_extension_for_codex") ||
      name.endsWith("_settings") ||
      name === "app_save_settings_file";

    return {
      content: [{ type: "text", text: JSON.stringify(result) }],
      structuredContent: (unwrapped ? result : { result }) as Record<
        string,
        unknown
      >,
    } satisfies CallToolResult;
  } catch (error) {
    return {
      isError: true,
      ...(error instanceof SendRejectedError
        ? { _meta: { send_rejected: true } }
        : {}),
      // Matches the service, which reports the message alone.
      content: [{ type: "text", text: errorText(error) }],
    } satisfies CallToolResult;
  }
}

export type Thread = { id: string; latest: string; tasks: number };

/** Conversations that have tasks, newest activity first. */
export function threadsOf(tasks: Task[]): Thread[] {
  const threads = new Map<string, Thread & { created: string }>();

  for (const task of tasks) {
    if (!task.conversation_id) continue;
    const thread = threads.get(task.conversation_id);

    if (!thread) {
      threads.set(task.conversation_id, {
        id: task.conversation_id,
        latest: task.title,
        created: task.created_at,
        tasks: 1,
      });
    } else {
      thread.tasks++;

      // The label names the thread's most recent task.
      if (task.created_at > thread.created) {
        Object.assign(thread, { latest: task.title, created: task.created_at });
      }
    }
  }

  return [...threads.values()]
    .sort((a, b) => b.created.localeCompare(a.created))
    .map(({ id, latest, tasks }) => ({ id, latest, tasks }));
}

/** Picker label; long IDs such as UUIDs are shortened. */
export function threadLabel({ id, latest, tasks }: Thread) {
  const name = id.length > 12 ? `${id.slice(0, 8)}…` : id || "(none)";

  return tasks
    ? `${name} · ${latest} (${tasks} ${tasks === 1 ? "task" : "tasks"})`
    : `${name} · no tasks`;
}
