import { registerProviders } from "../src/core/shared/providers/registry.ts";
import { claudeDefinition } from "../src/providers/claude/shared/definition.ts";
import { codexDefinition } from "../src/providers/codex/shared/definition.ts";
import { fixtureDefinition } from "../src/providers/fixture/shared/definition.ts";

registerProviders([claudeDefinition, codexDefinition, fixtureDefinition]);
