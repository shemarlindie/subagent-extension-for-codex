import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import react from "@vitejs/plugin-react";
import { build, parseAst } from "vite";

import { testModule } from "./lint/source-boundaries.mjs";
import { writeThirdPartyNotices } from "./third-party-notices.mjs";

await mkdir("dist", { recursive: true });

// The page embeds its CSS as text, so relative `@import "./x.css";` lines are expanded in place.
async function inlineImports(file) {
  const source = await readFile(file, "utf8");
  const parts = [];
  let last = 0;

  for (const match of source.matchAll(/^@import "(\.[^"]+)";\r?\n/gm)) {
    parts.push(source.slice(last, match.index));
    parts.push(await inlineImports(resolve(dirname(file), match[1])));
    last = match.index + match[0].length;
  }

  parts.push(source.slice(last));

  const css = parts.join("");

  // An import in any other form would stay in the page and be ignored, silently dropping styles.
  if (/@import\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, ""))) {
    throw new Error(
      `Unsupported @import in ${file}; use @import "./file.css";`,
    );
  }

  return css;
}

{
  const entry = "src/panel/app/app.ts";
  const template = "src/panel/app/app.html";
  const stylesheet = "src/panel/styles/app.css";
  const output = "dist/app.html";

  // Ignore vite.config.ts: it configures the dev host, not production bundles.
  const result = await build({
    configFile: false,
    logLevel: "warn",
    plugins: [react()],
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      minify: true,
      modulePreload: false,
      rolldownOptions: {
        input: resolve(entry),
        output: { format: "es", codeSplitting: false },
      },
    },
  });

  const files = [result].flat().flatMap((bundle) => bundle.output);

  if (files.some((file) => file.fileName.endsWith(".css"))) {
    throw new Error(
      "Import panel styles from src/panel/styles/app.css so the packaged panel includes them.",
    );
  }

  const chunks = files.filter((file) => file.type === "chunk");

  if (chunks.length !== 1) {
    throw new Error(`Expected one bundle chunk, got ${chunks.length}`);
  }

  // Fixtures (with their multi-megabyte generators) and the dev host that
  // serves them belong to development only.
  const forbiddenRoots = [
    resolve("dev"),
    resolve("tests"),
    resolve("src/core/service"),
    resolve("src/providers/claude/service"),
    resolve("src/hosts/codex/service"),
  ];

  const leaked = chunks[0].moduleIds.filter(
    (id) =>
      id === resolve("src/main.ts") ||
      forbiddenRoots.some((root) => id.startsWith(`${root}/`)) ||
      testModule.test(id),
  );

  if (leaked.length) {
    throw new Error(
      `Service, development, or test modules reached ${output}:\n${leaked.join("\n")}`,
    );
  }

  writeThirdPartyNotices(
    "dist/app.html.THIRD_PARTY_LICENSES.txt",
    output,
    chunks[0].moduleIds,
  );

  const css = await inlineImports(stylesheet);

  const html = (await readFile(template, "utf8"))
    .replace("/*__CSS__*/", () => css)
    .replace("/*__APP__*/", () =>
      chunks[0].code.replaceAll("</script", "<\\/script"),
    );

  // Parse the final embedded module too: String.replace replacement tokens can corrupt bundles.
  const module = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  if (!module) throw new Error("Missing application module");
  parseAst(module);
  await writeFile(output, html);
}
