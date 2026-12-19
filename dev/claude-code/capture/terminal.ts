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
    require.resolve("./terminal.py"),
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

  await page.addStyleTag({
    path: require.resolve("@xterm/xterm/css/xterm.css"),
  });

  await page.addScriptTag({ path: require.resolve("@xterm/xterm") });

  const terminal = await page.evaluateHandle(
    ({ columns, rows, theme }) => {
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

      return term;
    },
    { columns, rows, theme },
  );

  // A terminal redraw can write only the changed characters in a word.
  // Check the painted cells after a full frame, not the raw escape stream.
  const frameEnd = `\x1b[${rows};1H`;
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

    if (!data.includes(frameEnd)) continue;

    const clip = await terminal.evaluate(async (term, chunk) => {
      await new Promise<void>((done) => term.write(chunk, done));
      const { cols: columns, rows } = term;

      const lines = Array.from({ length: rows }, (_, i) =>
        term.buffer.active.getLine(i),
      );

      // The pane divider starts on the first row, above the task title.
      // Count cells because wide characters can span two columns.
      let divider = columns - 1;

      while (divider >= 0 && lines[0]?.getCell(divider)?.getChars() !== "│") {
        divider--;
      }

      if (divider < 0) return;

      const pane = lines.map((line) =>
        line?.translateToString(true, divider + 1).trim(),
      );

      if (
        !pane.some((row) => row?.includes(" Conversation ")) ||
        pane.includes("Loading messages…") ||
        pane.some((row) => row?.includes("Saving request…"))
      ) {
        return;
      }

      const last = lines.findLastIndex(
        (line) => line?.getCell(divider)?.getChars() === "│",
      );

      await document.fonts.ready;

      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );

      const box = document
        .querySelector(".xterm-rows")
        ?.getBoundingClientRect();

      if (!box) throw new Error("Terminal did not render");

      const x = (box.width * (divider + 1)) / columns;
      const height = (box.height * (last + 1)) / rows;

      return { x, y: 0, width: box.width - x, height };
    }, data);

    if (clip) return page.screenshot({ clip });
    data = "";
  }

  throw new Error("The fixture task did not open in the terminal.");
}
