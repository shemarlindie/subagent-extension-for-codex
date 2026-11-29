import "../register-providers.ts";

import { startService } from "../../src/core/service/platform/service/startup.ts";
import { codexHost } from "../../src/hosts/codex/service/host.ts";
import { claudeRegistration } from "../../src/providers/claude/service/registration.ts";
import { codexRegistration } from "../../src/providers/codex/service/registration.ts";

await startService({
  host: codexHost,
  registrations: [claudeRegistration, codexRegistration],
});
