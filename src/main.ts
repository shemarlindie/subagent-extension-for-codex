import { runServiceCli } from "./core/service/platform/service/startup.ts";
import { registerProviders } from "./core/shared/providers/registry.ts";
import { codexHost } from "./hosts/codex/service/host.ts";
import { claudeRegistration } from "./providers/claude/service/registration.ts";
import { claudeDefinition } from "./providers/claude/shared/definition.ts";
import { codexRegistration } from "./providers/codex/service/registration.ts";
import { codexDefinition } from "./providers/codex/shared/definition.ts";
import { fixtureDefinition } from "./providers/fixture/shared/definition.ts";

registerProviders([claudeDefinition, codexDefinition, fixtureDefinition]);

await runServiceCli({
  host: codexHost,
  registrations: [claudeRegistration, codexRegistration],
});
