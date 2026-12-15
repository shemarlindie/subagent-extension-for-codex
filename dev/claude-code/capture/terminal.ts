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
  let ready = false;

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

    ready = await terminal.evaluate(async (term, chunk) => {
      await new Promise<void>((done) => term.write(chunk, done));
      const buffer = term.buffer.active;

      for (let i = 0; i < term.rows; i++) {
        if (buffer.getLine(i)?.translateToString().includes("decisions")) {
          return true;
        }
      }

      return false;
    }, data);

    data = "";
    if (ready) break;
  }

  if (!ready) throw new Error("The fixture task did not open in the terminal.");

  const clip = await terminal.evaluate(async (term) => {
    const { cols: columns, rows } = term;
    await document.fonts.ready;

    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );

    const box = document.querySelector(".xterm-rows")?.getBoundingClientRect();

    if (!box) throw new Error("Terminal did not render");

    const lines = Array.from({ length: rows }, (_, i) =>
      term.buffer.active.getLine(i),
    );

    const heading = lines.find((line) =>
      line?.translateToString().includes("Plan the sign-in"),
    );

    // The divider stops above the main CLI prompt. Measure cells, since
    // wide characters can span multiple columns.
    let divider = columns - 1;

    while (divider >= 0 && heading?.getCell(divider)?.getChars() !== "│") {
      divider--;
    }

    if (divider < 0) throw new Error("Could not locate terminal pane");

    const last = lines.findLastIndex(
      (line) => line?.getCell(divider)?.getChars() === "│",
    );

    const x = (box.width * (divider + 1)) / columns;
    const height = (box.height * (last + 1)) / rows;

    return { x, y: 0, width: box.width - x, height };
  });

  return page.screenshot({ clip });
}
