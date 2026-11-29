import { registerProviders } from "../../core/shared/providers/registry.ts";
import { claudeDefinition } from "../../providers/claude/shared/definition.ts";
import { codexDefinition } from "../../providers/codex/shared/definition.ts";
import { fixtureDefinition } from "../../providers/fixture/shared/definition.ts";
import { mount } from "./bootstrap.tsx";

registerProviders([claudeDefinition, codexDefinition, fixtureDefinition]);

mount();
