import { z } from "zod";

export const integrationConfig = z.object({
  agents: z.object({ enabled: z.boolean().nullish() }).nullish(),
  plugins: z.record(z.string(), z.unknown()).nullish(),
  projects: z
    .record(z.string(), z.object({ trust_level: z.string().nullish() }))
    .nullish(),
  model: z.string().nullish(),
  model_reasoning_effort: z.string().nullish(),
  mcp_servers: z
    .record(z.string(), z.object({ url: z.string().nullish() }))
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
});

/** The bundled service proxy belongs to the parent and must not be registered in workers. */
export function workerIntegrations(
  config: z.infer<typeof integrationConfig>,
  enabled: boolean,
) {
  if (!enabled) {
    return { mcp_servers: disabledServers(config.mcp_servers) };
  }

  const name = "subagent-extension-for-codex";

  const plugins = Object.keys(config.plugins ?? {}).filter(
    (id) => id.split("@")[0] === name,
  );

  const control = config.mcp_servers?.[name];

  return {
    plugins: Object.fromEntries(plugins.map((id) => [id, { enabled: false }])),
    ...(control && { mcp_servers: disabledServers({ [name]: control }) }),
  };
}

/** A partial or empty table leaves lower-layer servers enabled. Match each transport. */
function disabledServers(
  servers: z.infer<typeof integrationConfig>["mcp_servers"],
) {
  return Object.fromEntries(
    Object.entries(servers ?? {}).map(([name, server]) => [
      name,
      server.url
        ? { url: "http://127.0.0.1", enabled: false }
        : { command: "/usr/bin/false", enabled: false },
    ]),
  );
}
