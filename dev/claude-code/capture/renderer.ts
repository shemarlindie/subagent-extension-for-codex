import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

import { extractFile, listPackage } from "@electron/asar";

const archive =
  process.env.CLAUDE_DESKTOP_ASAR ||
  "/Applications/Claude.app/Contents/Resources/ion-dist.asar";

const mime: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

/** Serve only renderer resources from the installed desktop build. */
export async function renderer(prefix = "") {
  if (!existsSync(archive)) {
    throw new Error(
      "Set CLAUDE_DESKTOP_ASAR to Claude Desktop's ion-dist.asar" +
        (prefix ? " and restart Vite." : " or use --tree."),
    );
  }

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
