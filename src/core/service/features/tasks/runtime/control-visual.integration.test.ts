import assert from "node:assert/strict";
import { rm, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test } from "vitest";

import { ATTACHMENT_LIMITS } from "../../../../shared/attachments/model.ts";
import { chatItems } from "../../../../shared/tasks/conversation/chat.ts";
import type { RunContext } from "../../providers/types.ts";
import { pollMessages } from "../conversation/message-poll.ts";
import { input, setup, TestProvider, until } from "./control-test-harness.ts";

test("a worker shows staged files as numbered visuals, whose published copies Chat and the parent read and a later staged edit leaves alone", async () => {
  const provider = new TestProvider();
  const run = provider.run.bind(provider);
  let context: RunContext | undefined;
  let finish = () => {};
  const gate = new Promise<void>((resolve) => (finish = resolve));

  provider.run = async (ctx, prompt) => {
    context = ctx;
    await gate;

    return run(ctx, prompt);
  };

  const { c, store, repo } = await setup(provider);

  try {
    const task = await c.start("alice", input(repo));
    await until(() => !!context);
    assert.ok(context);
    const ctx = context;
    const { staging } = ctx.visuals;
    const staged = (name: string) => join(staging, name);

    await writeFile(staged("chart.svg"), "<svg>1</svg>");
    await writeFile(staged("cards.html"), "<div></div>");
    assert.equal(ctx.visualShown("Chart", "chart.svg"), 1);
    assert.equal(ctx.visualShown("Cards", staged("cards.html")), 2);

    const cursor = store.lastEventId(task.id);
    await writeFile(staged("chart.svg"), "<svg>2</svg>");
    assert.equal(ctx.visualShown("Chart, fixed", "chart.svg", 1), 1);

    // A refused call records nothing, so Chat below has no visual 3.
    await writeFile(staged("notes.txt"), "notes");
    await writeFile(staged("broken.png"), "not a PNG");
    await writeFile(staged("huge.png"), "");
    await truncate(staged("huge.png"), ATTACHMENT_LIMITS.messageBytes + 1);
    await writeFile(join(repo, "outside.svg"), "<svg/>");

    for (const [path, error, replaces] of [
      [
        "chart.svg",
        /There is no visual 3. This task has shown visuals 1 to 2./,
        3,
      ],
      ["missing.svg", /There is no file at missing.svg./],
      [join(repo, "outside.svg"), /The file must be in .*staging/],
      ["notes.txt", /must be an .html, .svg, .png or .jpg file/],
      ["broken.png", /isn't a whole PNG image/],
      ["huge.png", /over the 50 MB limit/],
    ] as const) {
      assert.throws(() => ctx.visualShown("Gone", path, replaces), error);
    }

    assert.equal(store.get(task.id, "alice").visuals, 2);

    const visuals = (after = 0) =>
      chatItems(
        store.get(task.id, "alice"),
        store.chatEvents(task.id, after),
      ).flatMap((item) =>
        item.kind === "visual" && item.event_id > after
          ? [[item.id, item.title, item.file, item.mime_type]]
          : [],
      );

    assert.deepEqual(visuals(), [
      ["visual_1", "Chart, fixed", "1-2.svg", "image/svg+xml"],
      ["visual_2", "Cards", "2-1.html", "text/html"],
    ]);

    // A later read gets the new version alone, for the panel to put in place.
    assert.deepEqual(visuals(cursor), [
      ["visual_1", "Chart, fixed", "1-2.svg", "image/svg+xml"],
    ]);

    // Each version keeps the staged file as it was shown.
    await writeFile(staged("chart.svg"), "<svg>3</svg>");
    const page = (file: string) => c.visuals.page(task.id, file);
    assert.equal((await page("1-1.svg")).content, "<svg>1</svg>");
    assert.equal((await page("1-2.svg")).content, "<svg>2</svg>");
    await assert.rejects(page("3-1.svg"), /no visual with that file/);
    await rm(c.visuals.path(task.id, "2-1.html"));
    await assert.rejects(page("2-1.html"), /missing or changed/);

    // The parent reads a line and the published file for each visual, which a new
    // version moves to the end.
    const read = await pollMessages(
      store,
      c.drafts,
      c.visuals,
      "alice",
      task.id,
      0,
      0,
    );

    assert.deepEqual(
      read.messages
        .filter((m) => m.kind === "visual")
        .map((m) => [m.id, m.text, m.path]),
      [
        [
          "visual_2",
          "[Visual 2 shown in the panel: Cards]",
          c.visuals.path(task.id, "2-1.html"),
        ],
        [
          "visual_1",
          "[Visual 1 shown in the panel: Chart, fixed]",
          c.visuals.path(task.id, "1-2.svg"),
        ],
      ],
    );
  } finally {
    finish();
    await c.close();
  }
});
