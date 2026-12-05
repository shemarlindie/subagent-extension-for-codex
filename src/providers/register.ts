import { registerProviders } from "../core/shared/providers/registry.ts";
import { claudeDefinition } from "./claude/shared/definition.ts";
import { codexDefinition } from "./codex/shared/definition.ts";
import { fixtureDefinition } from "./fixture/shared/definition.ts";

registerProviders([claudeDefinition, codexDefinition, fixtureDefinition]);
