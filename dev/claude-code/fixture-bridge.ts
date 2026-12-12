// Answers the Claude Code mod from the panel's fixtures, over the same JSON
// lines as src/hosts/claude-code/service/mod-bridge.ts. No service or model runs.
import { createInterface } from "node:readline";

import "../../src/providers/register.ts";

import {
  closeFixtureService,
  fixtureServiceTool,
} from "../panel/fixture-service/service.ts";
import { FIXTURE_SERVICE_TOOLS } from "../panel/host/host-helpers.ts";
import { PREVIEW_THREAD } from "../panel/scenarios/scenario-context.ts";
import { previewTool } from "../panel/scenarios/tools.ts";

type Request = { id: number; name: string; args: Record<string, unknown> };

/** Fixture waits return at once, so they pause to keep the panel from spinning. */
const WAIT_PAUSE_MS = 400;

async function result(name: string, args: Record<string, unknown>) {
  if (FIXTURE_SERVICE_TOOLS.includes(name)) {
    return fixtureServiceTool(name, args);
  }

  if (name === "app_wait_for_updates") {
    await new Promise((resolve) => setTimeout(resolve, WAIT_PAUSE_MS));
  }

  // The session's own ID has no fixtures, so it stands for the fixture thread.
  const scoped =
    name === "get_panel_context" && args.conversation_id
      ? { ...args, conversation_id: PREVIEW_THREAD }
      : args;

  return previewTool(name, scoped, { successfulBudgetUpdates: true });
}

const lines = createInterface({ input: process.stdin });

lines.on("line", (line) => {
  const { id, name, args } = JSON.parse(line) as Request;

  const reply = (message: Record<string, unknown>) =>
    process.stdout.write(`${JSON.stringify({ id, ...message })}\n`);

  result(name, args).then(
    (result) => reply({ result }),
    (error: unknown) =>
      reply({ error: error instanceof Error ? error.message : String(error) }),
  );
});

lines.on("close", () => {
  closeFixtureService();
  process.exit(0);
});
