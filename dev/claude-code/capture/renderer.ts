import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

import { extractFile, listPackage } from "@electron/asar";

/** The Claude Desktop build that desktop.html imports from. */
const BUILD = {
  version: "19.39161.1",
  url: "https://downloads.claude.ai/releases/darwin/universal/19.39161.1/Claude-9ab2d3fb0dee39a67278fb51fcc4e138527c5d7f.zip",
  sha256: "28ee00ba2a242701284fff21d22f100a1d3f464a3398310d058bd3ba7d784507",
};

const mime: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

/** The pinned build's renderer archive, downloaded once into the user cache. */
async function pinnedArchive() {
  const folder = join(
    homedir(),
    ".cache",
    "subagent-platform",
    "claude-desktop",
    BUILD.version,
  );

  const archive = join(folder, "ion-dist.asar");
  if (existsSync(archive)) return archive;

  // Concurrent runs each download to their own folder and rename at the end.
  const work = join(folder, randomUUID());
  const zip = join(work, "Claude.zip");
  await mkdir(work, { recursive: true });

  try {
    console.error(`Downloading Claude Desktop ${BUILD.version} for replay…`);
    const started = performance.now();
    const response = await fetch(BUILD.url);

    if (!response.ok || !response.body) {
      throw new Error(`Claude Desktop download failed: ${response.status}`);
    }

    const hash = createHash("sha256");

    await pipeline(
      response.body,
      async function* (chunks: AsyncIterable<Uint8Array>) {
        for await (const chunk of chunks) {
          hash.update(chunk);
          yield chunk;
        }
      },
      createWriteStream(zip),
    );

    if (hash.digest("hex") !== BUILD.sha256) {
      throw new Error(
        "Claude Desktop download doesn't match its pinned digest",
      );
    }

    await promisify(execFile)("unzip", [
      "-q",
      "-j",
      zip,
      "Claude.app/Contents/Resources/ion-dist.asar",
      "-d",
      work,
    ]);

    await rename(join(work, "ion-dist.asar"), archive);

    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.error(`Cached Claude Desktop ${BUILD.version} in ${seconds}s`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }

  return archive;
}

/**
 * Serve only renderer resources from the pinned desktop build, or from the
 * archive CLAUDE_DESKTOP_ASAR names.
 */
export async function renderer(prefix = "") {
  const custom = process.env.CLAUDE_DESKTOP_ASAR;

  if (custom && !existsSync(custom)) {
    throw new Error(
      `CLAUDE_DESKTOP_ASAR names no file: ${custom}` +
        (prefix ? ". Fix it and restart Vite." : ". Fix it or use --tree."),
    );
  }

  const archive = custom || (await pinnedArchive());

  const files = listPackage(archive, { isPack: false }).filter((file) =>
    file.startsWith("/assets/v1/"),
  );

  const asset = (name: string, extension = ".js") => {
    const path = files.find(
      (file) =>
        file.startsWith("/assets/v1/" + name + "-") && file.endsWith(extension),
    );

    if (!path) {
      throw new Error(`Unsupported Claude Desktop renderer: missing ${name}`);
    }

    return prefix + path;
  };

  const modules = {
    frame: asset("vendor-frame"),
    vendor: asset("vendor-all-0"),
    pane: asset("c2719cf1b"),
    account: asset("shared-160"),
  };

  const css = [
    "c19e90103",
    "c2800af3e",
    "c6a992d55",
    "frame-window",
    "shared-styles",
  ].map((name) => asset(name, ".css"));

  const html = await readFile(
    new URL("./desktop.html", import.meta.url),
    "utf8",
  );

  return {
    asset: modules.pane,
    html: html.replace(
      "<!-- assets -->",
      () =>
        css.map((f) => `<link rel="stylesheet" href="${f}">`).join("") +
        `<script type="importmap">${JSON.stringify({ imports: modules })}</script>`,
    ),
    file(path: string) {
      const contentType = mime[extname(path)];
      if (!contentType || !files.includes(path)) return;

      return {
        contentType,
        body: extractFile(archive, path.slice(1)),
      };
    },
  };
}
