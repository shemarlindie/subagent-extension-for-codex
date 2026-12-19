// Builds the Claude Code mod: one module that Claude Code loads into its own
// runtime, which has no Node or DOM.
import { build } from "esbuild";

import { testModule } from "./lint/source-boundaries.mjs";
import { writeThirdPartyNotices } from "./third-party-notices.mjs";

const { metafile } = await build({
  entryPoints: ["src/hosts/claude-code/mod/register.tsx"],
  outfile: "dist/mod.js",
  bundle: true,
  // Route shared panel timers through Claude Code without changing globals.
  inject: ["src/hosts/claude-code/mod/runtime/timers.ts"],
  format: "esm",
  target: "es2023",
  platform: "neutral",
  mainFields: ["module", "main"],
  loader: { ".svg": "text" },
  jsxFactory: "h",
  jsxFragment: "Fragment",
  define: { "process.env.NODE_ENV": '"production"' },
  // Claude Code reads the engine calls in the source, so names stay whole.
  minifyWhitespace: true,
  minifySyntax: true,
  metafile: true,
  logLevel: "warning",
});

const inputs = Object.keys(metafile.inputs);

const forbidden = inputs.filter(
  (path) =>
    /^(dev|tests|src\/core\/service)\//.test(path) ||
    testModule.test(path) ||
    /node_modules\/react(-dom)?\//.test(path),
);

if (forbidden.length) {
  throw new Error(
    `The mod bundle includes code its runtime can't run:\n${forbidden.join("\n")}`,
  );
}

writeThirdPartyNotices(
  "dist/mod.THIRD_PARTY_LICENSES.txt",
  "dist/mod.js",
  inputs,
);

const [output] = Object.values(metafile.outputs);

// A named `z` import brings in all of zod, including every language.
if (output.inputs["node_modules/zod/v4/locales/fr.js"]?.bytesInOutput) {
  throw new Error(
    "The mod bundle includes all of zod. Use `import * as z` in the modules it shares",
  );
}

// Claude Code refuses a larger module.
if (output.bytes > 1024 * 1024) {
  throw new Error(`The mod is ${output.bytes} bytes, over the 1 MiB limit`);
}

console.log(`Mod: ${(output.bytes / 1e6).toFixed(1)} MB JavaScript`);
