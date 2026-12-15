// Builds the Claude Code mod over the panel's fixtures and prints how to open it:
//   npm run dev:mod
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// Captures use a fresh directory per session and may supply a base build.
const desktop = process.argv[2] === "--desktop";
const capture = process.argv[2] === "--capture";
const bundle = capture && process.argv[4];
if (!bundle) await import("./build-mod.mjs");

const name = process.argv[4];
const root = desktop && resolve(process.argv[3] ?? ".");

if (desktop) {
  if (
    !/^[a-z][a-z0-9-]{1,29}$/.test(name ?? "") ||
    ["subagent-platform", "delegated-work", "subx"].includes(name)
  ) {
    throw Error(
      "Use --desktop <new directory> <unique lowercase plugin name>.",
    );
  }

  mkdirSync(root, { mode: 0o700 });
  mkdirSync(join(root, "project"));
  mkdirSync(join(root, "store/.claude-plugin"), { recursive: true });

  writeFileSync(
    join(root, "store/.claude-plugin/marketplace.json"),
    JSON.stringify({
      name: name + "-store",
      owner: { name: "Local" },
      plugins: [{ name, source: "./" + name }],
    }),
  );
}

const devPath = capture
  ? process.argv[3]
  : resolve(".subagent-extension-for-codex/dev-mod");

const out = desktop ? join(root, "store", name) : devPath;

const require = createRequire(import.meta.url);
const url = (path) => JSON.stringify(pathToFileURL(path).href);

if (capture || desktop) mkdirSync(out);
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

if (desktop) {
  // Keep the fixture and its tool matchers separate from an installed plugin.
  const verifier = name.replaceAll("-", "_").toUpperCase() + "_VERIFIER";

  for (const file of [
    ".claude-plugin/plugin.json",
    "types.d.ts",
    ".mcp.json",
    "package.json",
    "dist/mod.js",
  ]) {
    const path = join(out, file);
    const source = readFileSync(path, "utf8");

    writeFileSync(
      path,
      source
        .replaceAll("subagent-platform", name)
        .replaceAll("Subagent Platform", name)
        .replaceAll('"subx"', '"fixture"')
        .replaceAll(`"plugin:${name}:subx"`, `"plugin:${name}:fixture"`)
        .replaceAll("_subx__", "_fixture__")
        .replaceAll("subx in /mcp", "fixture in /mcp")
        .replaceAll("subx reconnects", "fixture reconnects")
        .replaceAll("delegated-work", name)
        .replaceAll("Delegated Work", name)
        .replaceAll("SUBX_PANE_VERIFIER", verifier)
        .replaceAll("open_panel", "open_fixture"),
    );
  }

  // Strict manifest validation does not run the renamed hooks.
  const mod = await import(pathToFileURL(join(out, "dist/mod.js")).href);
  mod.register(() => undefined);

  const task = process.argv[5] || "preview-plan";
  const server = join(out, "dist/claude-code-stdio.js");

  writeFileSync(
    server,
    `process.env.SUBX_PANE_VERIFIER=process.env.${verifier} ?? "";
process.env.SUBAGENT_PLATFORM_DATA=${JSON.stringify(join(root, "data"))};
process.env.MOD_CAPTURE=${JSON.stringify(JSON.stringify({ task }))};
(await import("node:fs")).appendFileSync(${JSON.stringify(join(root, "fixture.log"))}, ${JSON.stringify(task)}+" "+process.pid+" "+!!process.env.SUBX_PANE_VERIFIER+"\\n");
` + readFileSync(server, "utf8"),
  );

  console.log(
    `Local marketplace at ${root}/store. Install ${name}@${name}-store in ${root}/project.`,
  );
} else if (!capture) {
  console.log(`Run: claude --plugin-dir ${out}\nThen enter /delegated-work`);
}
