import { runServiceCli } from "./core/service/platform/service/startup.ts";

import "./providers/register.ts";

import { codexHost } from "./hosts/codex/service/host.ts";
import { claudeRegistration } from "./providers/claude/service/registration.ts";
import { codexRegistration } from "./providers/codex/service/registration.ts";

await runServiceCli({
  hosts: [codexHost],
  registrations: [claudeRegistration, codexRegistration],
});
