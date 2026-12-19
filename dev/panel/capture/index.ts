import { parseArgs } from "node:util";

import { captureClaudeCode } from "../../claude-code/capture/index.ts";
import { captureScenes } from "../../claude-code/capture/scenes.ts";
import { CLAUDE_CODE } from "../presets.ts";
import { captureSurface, checkOptions } from "./capture-run.ts";
import { captureHost } from "./screenshot.ts";
import { captureOptions, captureSteps, hostSettings } from "./steps.ts";

const { values, positionals, tokens } = parseArgs({
  allowPositionals: true,
  tokens: true,
  options: captureOptions,
});

const scenes = captureScenes(false);

const help = `npm run panel:capture -- [options]
  Dev host: <link>
  Codex (default): --surface codex
  Claude Code: --surface claude-code [scene] [--platform desktop|mobile|vscode|terminal] [--tree]
  Scenes: ${Object.keys(scenes).join(", ")}
  [--task <fixture-id>] [--width <px>|--size WxH] [--theme light|dark] [--host '<json>']
  [--click|--hover|--wait|--wait-hidden <selector>] [--type <text>] [--press <key>]
  [--target <selector>] [--pad <px>] [--inspect] [--aria|--log|--out <file>]...
  [--base <ref>] [--dir <folder>]
Run npm run panel:fixtures for task IDs. See docs/ui-verification.md.`;

if (values.help) {
  console.log(help);
  process.exit(0);
}

if (positionals.length > 1) throw new Error(help);
await checkOptions(values);

const request = {
  values,
  host: hostSettings(values.host),
  steps: captureSteps(tokens),
};

const [target] = positionals;

if (captureSurface(values.surface) === CLAUDE_CODE) {
  await captureClaudeCode(request, target);
} else {
  if (
    values.platform !== undefined ||
    values.tree ||
    (target && Object.hasOwn(scenes, target))
  ) {
    throw new Error(
      "Scenes, --platform and --tree require --surface claude-code.",
    );
  }

  await captureHost(request, target);
}
