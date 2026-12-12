// Builds the Claude Code mod over the panel's fixtures and prints how to open it:
//   npm run dev:mod
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

await import("./build-mod.mjs");

const out = resolve(".subagent-extension-for-codex/dev-mod");
const url = (path) => JSON.stringify(pathToFileURL(path).href);

rmSync(out, { recursive: true, force: true });
cpSync("plugins/claude-code", out, { recursive: true });
// The fixtures stand in for the service, which the MCP server would start.
rmSync(join(out, ".mcp.json"));
mkdirSync(join(out, "dist"));
cpSync("dist/mod.js", join(out, "dist/mod.js"));

// Stands in for the bridge and runs the fixtures from their source.
writeFileSync(
  join(out, "dist/mod-bridge.js"),
  `process.chdir(${JSON.stringify(process.cwd())});
const { register } = await import(${url(createRequire(import.meta.url).resolve("tsx/esm/api"))});
register();
await import(${url(resolve("dev/claude-code/fixture-bridge.ts"))});
`,
);

console.log(`Run: claude --plugin-dir ${out}\nThen enter /delegated-work`);
