// Opens a dev host link, runs --click and --wait steps in order, and saves a
// 2x PNG of the panel or a --target in it:
// npm run panel:screenshot -- "<link>" [--click <selector>] [--wait <selector>]
//   [--target <selector>] [--pad <px>] --out <file.png>
// Selectors are Playwright selectors in the panel. See
// docs/ui-verification.md#screenshot-command.
import { parseArgs } from "node:util";

import { withPanel } from "./panel-video.ts";

const { values, positionals, tokens } = parseArgs({
  allowPositionals: true,
  tokens: true,
  options: {
    click: { type: "string", multiple: true },
    wait: { type: "string", multiple: true },
    target: { type: "string" },
    pad: { type: "string", default: "0" },
    out: { type: "string" },
  },
});

const [link] = positionals;
const { out, target } = values;
const pad = Number(values.pad);

if (!link || positionals.length > 1 || !out) {
  throw new Error(
    'Usage: npm run panel:screenshot -- "<link>" [--click <selector>] [--wait <selector>] [--target <selector>] [--pad <px>] --out <file.png>',
  );
}

// Accepts a full dev host URL or just its path and query.
const url = new URL(link, "http://127.0.0.1");

const steps = tokens.flatMap((token) =>
  token.kind === "option" && (token.name === "click" || token.name === "wait")
    ? [{ action: token.name, selector: token.value }]
    : [],
);

await withPanel(
  `${url.pathname}${url.search}`,
  async ({ page, panel, click, waitForAnimations, screenshot }) => {
    try {
      for (const { action, selector } of steps) {
        const element = panel.locator(selector);

        if (action === "click") await click(element);
        else await element.waitFor();
      }

      await waitForAnimations();

      await screenshot(out, {
        target: target === undefined ? undefined : panel.locator(target),
        pad,
      });
    } catch (error) {
      const failure = out.replace(/(\.png)?$/i, "-failure.png");
      await page.screenshot({ path: failure, fullPage: true });
      console.error(`Saved the page at the failure to ${failure}`);

      throw error;
    }
  },
);
