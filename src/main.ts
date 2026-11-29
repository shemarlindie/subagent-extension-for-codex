import { parseArgs } from "node:util";

import { recordCrash } from "./core/service/platform/logging/crash-log.ts";
import { flushLogs, logError } from "./core/service/platform/logging/logger.ts";
import { startService } from "./core/service/platform/service/startup.ts";
import { registerProviders } from "./core/shared/providers/registry.ts";
import { codexHost } from "./hosts/codex/service/host.ts";
import { claudeRegistration } from "./providers/claude/service/registration.ts";
import { claudeDefinition } from "./providers/claude/shared/definition.ts";
import { codexDefinition } from "./providers/codex/shared/definition.ts";
import { fixtureDefinition } from "./providers/fixture/shared/definition.ts";

registerProviders([claudeDefinition, codexDefinition, fixtureDefinition]);

process.on("uncaughtExceptionMonitor", recordCrash);

const { values } = parseArgs({ options: { host: { type: "boolean" } } });

try {
  await startService({
    host: codexHost,
    registrations: [claudeRegistration],
    network: values.host,
  });
} catch (error) {
  logError("service.start_failed", error);
  await flushLogs();
  throw error;
}
