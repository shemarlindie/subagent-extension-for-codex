// Builds the Claude Code mod over the panel's fixtures and prints how to open it:
//   npm run dev:mod
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Captures use a fresh directory per session and may supply a base build.
const capture = process.argv[2] === "--capture";
const bundle = capture && process.argv[4];
if (!bundle) await import("./build-mod.mjs");

const out = capture
  ? process.argv[3]
  : resolve(".subagent-extension-for-codex/dev-mod");

const require = createRequire(import.meta.url);
const url = (path) => JSON.stringify(pathToFileURL(path).href);

if (capture) mkdirSync(out);
else rmSync(out, { recursive: true, force: true });
cpSync("plugins/claude-code", out, { recursive: true });
const manifest = require("../plugins/claude-code/.claude-plugin/plugin.json");
const { version } = require("../package.json");

writeFileSync(
  join(out, ".claude-plugin/plugin.json"),
  JSON.stringify({ ...manifest, version }),
);

cpSync(manifest.icon, join(out, manifest.icon));
mkdirSync(join(out, "dist"));
cpSync(bundle || "dist/mod.js", join(out, "dist/mod.js"));

// Stands in for the plugin's MCP server and runs the fixtures from their
// source, so no service starts.
writeFileSync(
  join(out, "dist/claude-code-stdio.js"),
  `process.chdir(${JSON.stringify(process.cwd())});
const { register } = await import(${url(require.resolve("tsx/esm/api"))});
register();
await import(${url(resolve("dev/claude-code/fixture-server.ts"))});
`,
);

if (!capture) {
  console.log(`Run: claude --plugin-dir ${out}\nThen enter /delegated-work`);
}
