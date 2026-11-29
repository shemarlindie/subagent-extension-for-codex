import { isAbsolute } from "node:path";

import { z } from "zod";

const server = z.object({
  enabled: z.boolean().optional(),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  url: z.string().optional(),
  env: z.record(z.string(), z.unknown()).nullish(),
  env_vars: z.array(z.unknown()).nullish(),
  environment_id: z.string().nullish(),
  cwd: z.string().nullish(),
});

export const integrationConfig = z.object({
  model: z.string().nullish(),
  model_reasoning_effort: z.string().nullish(),
  hooks: z.record(z.string(), z.unknown()).nullish(),
  mcp_servers: z.record(z.string(), server).nullish(),
  apps: z
    .record(
      z.string(),
      z.object({ enabled: z.boolean().optional() }).nullable(),
    )
    .nullish(),
  plugins: z
    .record(z.string(), z.object({ enabled: z.boolean().optional() }))
    .nullish(),
  shell_environment_policy: z
    .object({ set: z.record(z.string(), z.string()).nullish() })
    .nullish(),
  skills: z
    .object({
      config: z
        .array(z.object({ path: z.string(), enabled: z.boolean() }))
        .optional(),
    })
    .nullish(),
});

export const configLayer = z.object({
  name: z.object({ type: z.string() }),
  disabledReason: z.string().nullish(),
  config: z.object({ features: z.record(z.string(), z.unknown()).nullish() }),
});

export function checkRequestedIntegrations(
  layers: z.infer<typeof configLayer>[],
) {
  // config/read orders layers by precedence. The worker's launch flags hide the original opt-ins.
  const active = layers.filter(
    (layer) => !layer.disabledReason && layer.name.type !== "sessionFlags",
  );

  const configured = (key: string) =>
    active.find((layer) => layer.config.features?.[key] !== undefined)?.config
      .features?.[key];

  // Native feature entries apply in key order, including legacy spellings.
  const apps = configured("connectors") ?? configured("apps");
  const hooks = configured("hooks") ?? configured("codex_hooks");

  if (apps === true || hooks === true || configured("plugins") === true) {
    throw new Error(
      "External apps, command hooks and plugins run outside the task sandbox. Disable the configured feature or turn off user integrations.",
    );
  }
}

type Config = z.infer<typeof integrationConfig>;

export function scopedServers(
  config: Config,
  enabled: boolean,
  launcher: {
    executable: string;
    home: string;
    cwd: string;
    name: string;
    trust: string[];
    filesystem: Record<string, string>;
  },
) {
  const { executable, home, cwd, name, trust, filesystem } = launcher;

  if (Object.keys(config.shell_environment_policy?.set ?? {}).length) {
    throw new Error(
      "Remove custom shell environment assignments before running a restricted Codex worker.",
    );
  }

  if (enabled && Object.values(config.apps ?? {}).some((app) => app?.enabled)) {
    throw new Error(
      "External Codex apps have account access outside the task. Turn off user integrations or disable these apps.",
    );
  }

  if (
    enabled &&
    Object.values(config.plugins ?? {}).some((plugin) => plugin.enabled)
  ) {
    throw new Error(
      "Codex plugin processes cannot be confined to the task. Disable the plugins or turn off user integrations.",
    );
  }

  if (
    enabled &&
    Object.values(config.hooks ?? {}).some(
      (value) => Array.isArray(value) && value.length,
    )
  ) {
    throw new Error(
      "Codex command hooks run outside the task sandbox. Disable the hooks or turn off user integrations.",
    );
  }

  // The CLI merges tables. An empty table leaves lower-layer servers enabled.
  return Object.fromEntries(
    Object.entries(config.mcp_servers ?? {}).map(([id, entry]) => {
      if (!enabled || entry.enabled === false) {
        return [
          id,
          entry.url
            ? { url: "http://127.0.0.1", enabled: false }
            : { command: "/usr/bin/false", enabled: false },
        ];
      }

      if (
        !entry.command ||
        !isAbsolute(entry.command) ||
        entry.url ||
        (entry.environment_id && entry.environment_id !== "local") ||
        (entry.cwd && entry.cwd !== cwd) ||
        Object.keys(entry.env ?? {}).length ||
        entry.env_vars?.length
      ) {
        throw new Error(
          `MCP server ${id} needs access outside the worker's verified launcher. Use a local absolute command without custom environment or working directory, or turn off user integrations.`,
        );
      }

      // Give the subprocess the same named native filesystem and network policy as the turn.
      const paths = Object.entries(filesystem)
        .map(
          ([path, mode]) => JSON.stringify(path) + "=" + JSON.stringify(mode),
        )
        .join(",");

      const profile =
        "permissions." +
        name +
        "={filesystem={" +
        paths +
        "},network={enabled=false}}";

      return [
        id,
        {
          command: executable,
          args: [
            "sandbox",
            "-C",
            cwd,
            "--include-managed-config",
            ...trust,
            "-c",
            'shell_environment_policy={inherit="core",include_only=["PATH","HOME","LANG","TMPDIR","USER","LOGNAME"]}',
            "-P",
            name,
            "-c",
            profile,
            "--",
            entry.command,
            ...(entry.args ?? []),
          ],
          cwd,
          env: { CODEX_HOME: home },
          enabled: true,
        },
      ];
    }),
  );
}
