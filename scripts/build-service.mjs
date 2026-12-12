import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";

import { build } from "esbuild";

import { collectBuildInfo } from "../src/core/service/platform/service/build-info.ts";
import { testModule } from "./lint/source-boundaries.mjs";
import { writeThirdPartyNotices } from "./third-party-notices.mjs";

const outdir = "dist";

// package.json is the version source. The Codex plugin.json repeats it, so a mismatch fails the build.
const packageManifest = JSON.parse(readFileSync("package.json", "utf8"));
const pluginPath = "plugins/codex/plugin.json";
const plugin = JSON.parse(readFileSync(pluginPath, "utf8"));

if (plugin.version !== packageManifest.version) {
  throw new Error(
    `${pluginPath} version ${plugin.version} differs from package.json version ${packageManifest.version}`,
  );
}

const entries = {
  main: "src/main.ts",
  stdio: "src/hosts/codex/service/stdio.ts",
  "mod-bridge": "src/hosts/claude-code/service/mod-bridge.ts",
  "claude-code-stdio": "src/hosts/claude-code/service/stdio.ts",
  "projects-cli": "src/core/service/projects-cli.ts",
};

const result = await build({
  entryPoints: entries,
  // Public entries in dist/ are version guards that load these bundles.
  outdir: join(outdir, "bundle"),
  entryNames: "[name]",
  chunkNames: "chunks/[name]-[hash]",
  bundle: true,
  packages: "bundle",
  platform: "node",
  target: "node24",
  format: "esm",
  splitting: true,
  define: {
    // Keep ws's optional native add-ons out of the standalone service.
    "process.env.WS_NO_BUFFER_UTIL": "true",
    "process.env.WS_NO_UTF_8_VALIDATE": "true",
    __EXTENSION_BUILD_INFO__: JSON.stringify({
      ...collectBuildInfo(process.cwd()),
      built_at: new Date().toISOString(),
    }),
  },
  // Bundled CommonJS (express, body-parser, debug) requires built-ins, which ESM output can only do through a real require.
  banner: {
    js: 'import { createRequire as __bundleCreateRequire } from "node:module"; const require = __bundleCreateRequire(import.meta.url);',
  },
  sourcemap: true,
  // Stack traces need only file and line mappings; embedded sources would triple the maps' size.
  sourcesContent: false,
  metafile: true,
  logLevel: "warning",
});

const { inputs, outputs } = result.metafile;

// Development, UI and test code must never reach the service bundle.
const forbidden = Object.keys(inputs).filter(
  (path) => /^(dev|tests|src\/panel)\//.test(path) || testModule.test(path),
);

if (forbidden.length) {
  throw new Error(
    `Backend bundle includes non-production code:\n${forbidden.join("\n")}`,
  );
}

// Only Node built-ins stay external; supports-color is debug's optional probe, which falls back when it is missing.
const builtins = new Set(builtinModules);

const allowedExternal = (path) =>
  path.startsWith("node:") || builtins.has(path) || path === "supports-color";

const externals = new Set(
  Object.values(outputs).flatMap((output) =>
    output.imports.filter((i) => i.external).map((i) => i.path),
  ),
);

const unexpected = [...externals].filter((path) => !allowedExternal(path));

if (unexpected.length) {
  throw new Error(
    `Backend bundle leaves packages external:\n${unexpected.join("\n")}`,
  );
}

const packages = writeThirdPartyNotices(
  join(outdir, "THIRD_PARTY_LICENSES.txt"),
  "the service JavaScript in dist/bundle/",
  Object.keys(inputs),
);

// An old Node fails to parse or link the bundle before any check in it runs, so
// each public entry checks the version first, in syntax old runtimes accept.
const minimumNode = Number(
  packageManifest.engines.node.match(/^>=(\d+)$/)?.[1],
);

if (!minimumNode) {
  throw new Error('package.json engines.node must have the form ">=<major>"');
}

for (const name of Object.keys(entries)) {
  await build({
    stdin: {
      contents: `import { nodeVersionError } from "./src/core/service/platform/service/node-version.ts";
const error = nodeVersionError(process.versions.node, process.execPath, ${minimumNode});
if (error) {
  console.error(error);
  process.exitCode = 1;
} else {
  import("./bundle/${name}.js");
}
`,
      resolveDir: ".",
      loader: "ts",
      sourcefile: `${name}-entry.ts`,
    },
    outfile: join(outdir, `${name}.js`),
    bundle: true,
    external: ["./bundle/*"],
    platform: "node",
    target: "es2017",
    format: "esm",
    logLevel: "warning",
  });
}

const javascript = Object.entries(outputs)
  .filter(([path]) => path.endsWith(".js"))
  .reduce((total, [, output]) => total + output.bytes, 0);

const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

console.log(
  `Backend: ${mb(javascript)} JavaScript, ${packages} bundled packages`,
);
