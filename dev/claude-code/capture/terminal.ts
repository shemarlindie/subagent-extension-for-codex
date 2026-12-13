import { createRequire } from "node:module";

import type { Page } from "@playwright/test";
import type { Terminal } from "@xterm/xterm";

import type { Size } from "../../panel/capture/panel-layout.ts";
import { cli, type Session } from "./session.ts";

const require = createRequire(import.meta.url);

/** The remote UI protocol excludes terminal. Record the interactive CLI in a PTY. */
export async function terminal(
  page: Page,
  { plugin, start }: Session,
  size: Size,
  theme: string,
) {
  const { width: columns, height: rows } = size;

  const child = start("python3", [
    "-c",
    "import pty, sys; pty.spawn(sys.argv[1:])",
    "sh",
    "-c",
    `stty cols ${columns} rows ${rows}; exec "$@"`,
    "capture",
    cli,
    "--plugin-dir",
    plugin,
    "--setting-sources",
    "project",
    "--model",
    "haiku",
    "--tools",
    "Read",
  ]);

  let data = "";
  let sent = false;
  let submitted = false;
  child.stdout.setEncoding("utf8");

  for await (const chunk of child.stdout) {
    data += chunk.toString();
    if (chunk.includes("\x1b[6n")) child.stdin.write("\x1b[1;1R");

    if (!sent && data.includes("❯")) {
      sent = true;
      child.stdin.write("/delegated-work");
    }

    if (!submitted && data.includes("/delegated-work")) {
      submitted = true;
      child.stdin.write("\r");
    }

    if (data.includes("Skip") && data.includes("Next")) break;
  }

  if (!data.includes("Skip") || !data.includes("Next")) {
    throw new Error("The fixture task did not open in the terminal.");
  }

  await page.addStyleTag({
    path: require.resolve("@xterm/xterm/css/xterm.css"),
  });

  await page.addScriptTag({ path: require.resolve("@xterm/xterm") });

  const clip = await page.evaluate(
    async ({ columns, rows, data, theme }) => {
      const bg = theme === "dark" ? "#1c1c1c" : "#fff";
      document.body.style.cssText = "margin:0;background:" + bg;

      const Xterm = (window as unknown as { Terminal: typeof Terminal })
        .Terminal;

      const term = new Xterm({
        cols: columns,
        rows,
        fontFamily: "Menlo, monospace",
        fontSize: 15,
        scrollback: 0,
        theme: {
          background: bg,
          foreground: theme === "dark" ? "#eee" : "#161616",
        },
      });

      term.open(document.body);
      await new Promise<void>((r) => term.write(data, r));
      await document.fonts.ready;

      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );

      const box = document
        .querySelector(".xterm-rows")
        ?.getBoundingClientRect();

      if (!box) throw new Error("Terminal did not render");

      const lines = Array.from(
        { length: rows },
        (_, i) => term.buffer.active.getLine(i)?.translateToString() ?? "",
      );

      const heading = lines.find((line) => line.includes("Plan the sign-in"));
      const start = (heading?.lastIndexOf("│") ?? -1) + 1;
      if (!start) throw new Error("Could not locate terminal pane");
      const x = (box.width * start) / columns;

      return { x, y: 0, width: box.width - x, height: box.height };
    },
    { columns, rows, data, theme },
  );

  return page.screenshot({ clip });
}
