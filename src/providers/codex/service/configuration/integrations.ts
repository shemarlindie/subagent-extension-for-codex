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

type Config = z.infer<typeof integrationConfig>;

/** Replace each inherited server with a complete disabled definition before starting a thread. */
export function disabledServers(config: Config) {
  if (Object.keys(config.shell_environment_policy?.set ?? {}).length) {
    throw new Error(
      "Remove custom shell environment assignments before running a restricted Codex worker.",
    );
  }

  return Object.fromEntries(
    Object.entries(config.mcp_servers ?? {}).map(([key, server]) => [
      key,
      server.url
        ? { url: "http://127.0.0.1", enabled: false }
        : { command: "/usr/bin/false", enabled: false },
    ]),
  );
}
