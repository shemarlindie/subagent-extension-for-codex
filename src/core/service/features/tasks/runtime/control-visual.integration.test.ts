import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { rm, symlink, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { test } from "vitest";

import { ATTACHMENT_LIMITS } from "../../../../shared/attachments/model.ts";
import { eventPayload } from "../../../../shared/events/payload.ts";
import { chatItems } from "../../../../shared/tasks/conversation/chat.ts";
import type { RunContext } from "../../providers/types.ts";
import { pollMessages } from "../conversation/message-poll.ts";
import { input, setup, TestProvider, until } from "./control-test-harness.ts";

/** Runs `check` with a started task's worker context, held mid-turn. */
async function withWorker(
  check: (
    run: Awaited<ReturnType<typeof setup>> & {
      ctx: RunContext;
      taskId: string;
      staged: (name: string) => string;
      /** The published file the task's nth `agent.visual` event recorded. */
      file: (index: number) => string;
    },
  ) => Promise<void>,
) {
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

  const harness = await setup(provider);
  const { c, store, repo } = harness;

  try {
    const task = await c.start("alice", input(repo));
    await until(() => !!context);
    assert.ok(context);
    const ctx = context;

    await check({
      ...harness,
      ctx,
      taskId: task.id,
      staged: (name) => join(ctx.visuals.staging, name),
      file: (index) => {
        const event = store.eventsOfTypes(task.id, ["agent.visual"])[index];
        const data = event && eventPayload(event, "agent.visual");
        assert.ok(data && "file" in data, `No visual file ${index}.`);

        return data.file;
      },
    });
  } finally {
    finish();
    await c.close();
  }
}

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

test("a worker shows staged files as numbered visuals, whose published copies Chat and the parent read and a later staged edit leaves alone", () =>
  withWorker(async ({ c, store, repo, ctx, taskId, staged, file }) => {
    await writeFile(staged("chart.svg"), "<svg>1</svg>");
    await writeFile(staged("cards.html"), "<div></div>");
    assert.equal(ctx.visualShown("Chart", "chart.svg"), 1);
    assert.equal(ctx.visualShown("Cards", staged("cards.html")), 2);

    const cursor = store.lastEventId(taskId);
    await writeFile(staged("chart.svg"), "<svg>2</svg>");
    assert.equal(ctx.visualShown("Chart, fixed", "chart.svg", 1), 1);

    // Each file is named for its source and version, with a unique suffix.
    const [chart1, cards, chart2] = [file(0), file(1), file(2)];
    assert.match(chart1, new RegExp(`^chart--v1--${uuid}\\.svg$`));
    assert.match(cards, new RegExp(`^cards--v1--${uuid}\\.html$`));
    assert.match(chart2, new RegExp(`^chart--v2--${uuid}\\.svg$`));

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

    assert.equal(store.get(taskId, "alice").visuals, 2);

    const visuals = (after = 0) =>
      chatItems(
        store.get(taskId, "alice"),
        store.chatEvents(taskId, after),
      ).flatMap((item) =>
        item.kind === "visual" && item.event_id > after
          ? [[item.id, item.title, item.file, item.mime_type]]
          : [],
      );

    assert.deepEqual(visuals(), [
      ["visual_1", "Chart, fixed", chart2, "image/svg+xml"],
      ["visual_2", "Cards", cards, "text/html"],
    ]);

    // A later read gets the new version alone, for the panel to put in place.
    assert.deepEqual(visuals(cursor), [
      ["visual_1", "Chart, fixed", chart2, "image/svg+xml"],
    ]);

    // Each version keeps the staged file as it was shown.
    await writeFile(staged("chart.svg"), "<svg>3</svg>");
    const page = (name: string) => c.visuals.page(taskId, name);
    assert.equal((await page(chart1)).content, "<svg>1</svg>");
    assert.equal((await page(chart2)).content, "<svg>2</svg>");
    await assert.rejects(page("chart.svg"), /no visual with that file/);
    await rm(c.visuals.path(taskId, cards));
    await assert.rejects(page(cards), /missing or changed/);

    // The parent reads a line and the published file for each visual, which a
    // new version moves to the end.
    const read = await pollMessages(
      store,
      c.drafts,
      c.visuals,
      "alice",
      taskId,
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
          c.visuals.path(taskId, cards),
        ],
        [
          "visual_1",
          "[Visual 1 shown in the panel: Chart, fixed]",
          c.visuals.path(taskId, chart2),
        ],
      ],
    );
  }));

test("a replacement gets a new file after an earlier version's file is lost", () =>
  withWorker(async ({ c, ctx, taskId, staged, file }) => {
    await writeFile(staged("chart.svg"), "<svg>1</svg>");
    ctx.visualShown("Chart", "chart.svg");
    await writeFile(staged("chart.svg"), "<svg>2</svg>");
    ctx.visualShown("Chart", "chart.svg", 1);

    const v2 = file(1);
    await rm(c.visuals.path(taskId, v2));
    await writeFile(staged("chart.svg"), "<svg>3</svg>");
    assert.equal(ctx.visualShown("Chart", "chart.svg", 1), 1);

    const v3 = file(2);
    assert.match(v3, new RegExp(`^chart--v3--${uuid}\\.svg$`));
    const page = (name: string) => c.visuals.page(taskId, name);
    assert.equal((await page(v3)).content, "<svg>3</svg>");
    await assert.rejects(page(v2), /missing or changed/);
  }));

// The smallest whole PNG and GIF the service accepts, with room for a label.
const png = (label: string) =>
  Buffer.from(
    `\x89PNG\r\n\x1a\n\0\0\0\rIHDR${label}IEND\xaeB\x60\x82`,
    "latin1",
  );

const gif = Buffer.from("GIF89a-frames-;", "latin1");

test("each image a worker views keeps its own copy, which opens after the source changes or goes", () =>
  withWorker(async ({ c, store, ctx, taskId }) => {
    const { workspace } = ctx.task;
    assert.ok(workspace);
    const design = join(workspace, "design.png");

    const upload = {
      source: "upload" as const,
      name: "shot.gif",
      summary: "A screenshot.",
      data: gif.toString("base64"),
    };

    const { attachments } = c;

    attachments.save(
      taskId,
      await attachments.prepare(taskId, workspace, [upload], "msg_1"),
    );

    const view = (path: string) => {
      const viewed_image = ctx.imageViewed(path);
      const tool = { name: "View image", input: { path }, viewed_image };
      ctx.emit("tool.completed", tool);
      assert.ok(viewed_image, `${path} has no copy.`);

      return viewed_image;
    };

    await writeFile(design, png("one"));
    const first = view(design);
    await writeFile(design, png("two"));
    const second = view(design);
    const attached = view(attachments.filePath(taskId, "msg_1", 1));
    await rm(design);

    for (const [viewed, type, bytes] of [
      [first, "image/png", png("one")],
      [second, "image/png", png("two")],
      [attached, "image/gif", gif],
    ] as const) {
      const page = await c.visuals.page(taskId, viewed.file);
      assert.equal(page.mime_type, type);
      assert.equal(page.content, bytes.toString("base64"));
    }

    // Chat names each view's file or attachment, and leaves paths to Activity.
    const items = chatItems(
      store.get(taskId, "alice"),
      store.chatEvents(taskId),
    ).filter((item) => item.kind === "image");

    assert.deepEqual(
      items.map(({ name, file }) => [name, file]),
      [
        ["design.png", first.file],
        ["design.png", second.file],
        ["shot.gif", attached.file],
      ],
    );

    assert.equal(JSON.stringify(items).includes(workspace), false);
  }));

test("a viewed file that is missing, not an image, too large or outside the task gets no copy", () =>
  withWorker(async ({ c, ctx, dir, taskId }) => {
    const { workspace } = ctx.task;
    assert.ok(workspace);
    const outside = join(dir, "outside.png");
    await writeFile(outside, png("outside"));
    await symlink(outside, join(workspace, "link.png"));
    await writeFile(join(workspace, "broken.png"), "not a PNG");
    await writeFile(join(workspace, "huge.png"), "");

    await truncate(
      join(workspace, "huge.png"),
      ATTACHMENT_LIMITS.messageBytes + 1,
    );

    for (const path of [
      outside,
      ...["link.png", "broken.png", "huge.png", "missing.png"].map((name) =>
        join(workspace, name),
      ),
    ]) {
      assert.equal(ctx.imageViewed(path), undefined, path);
    }

    assert.equal(existsSync(c.visuals.folders(taskId).published), false);
  }));
