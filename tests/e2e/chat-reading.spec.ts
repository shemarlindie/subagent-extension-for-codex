import { writeFile } from "node:fs/promises";

import type { Locator, Page } from "@playwright/test";

import type { Task } from "../../src/core/shared/tasks/model.ts";
import { scrollChatUp, send, startTask } from "./console-actions.ts";
import { expect, test, waitForMotionToFinish } from "./fixtures.ts";
import { streamingTest } from "./streaming-fixtures.ts";

test.use({ reducedMotion: "no-preference" });

/** How far Chat's scroll position is from its end, in pixels. */
const distanceFromEnd = (history: Locator) =>
  history.evaluate(
    (element) =>
      element.scrollHeight - element.scrollTop - element.clientHeight,
  );

/**
 * The paragraph nearest the middle of Chat, by its index, with its offset from
 * Chat's top. Streamed rows ease their height, so the middle can fall between
 * paragraphs.
 */
const middleParagraph = (history: Locator) =>
  history.evaluate((element) => {
    const frame = element.getBoundingClientRect();
    const paragraphs = [...element.querySelectorAll("p")];
    const middle = frame.top + frame.height / 2;

    const distance = (paragraph: Element) => {
      const box = paragraph.getBoundingClientRect();

      return Math.max(box.top - middle, middle - box.bottom, 0);
    };

    let index = -1;
    let nearest: Element | undefined;

    for (const [i, paragraph] of paragraphs.entries()) {
      if (!nearest || distance(paragraph) < distance(nearest)) {
        index = i;
        nearest = paragraph;
      }
    }

    if (!nearest) throw new Error("No paragraph in Chat");

    return {
      index,
      offset: nearest.getBoundingClientRect().top - frame.top,
    };
  });

/** A paragraph's current offset from Chat's top. */
const paragraphOffset = (history: Locator, index: number) =>
  history.evaluate((element, index) => {
    const paragraph = element.querySelectorAll("p")[index];
    if (!paragraph) throw new Error("The anchor paragraph is gone");

    return (
      paragraph.getBoundingClientRect().top -
      element.getBoundingClientRect().top
    );
  }, index);

type RowMotionEnd = { type: string; streaming: boolean };

/** Records opacity-only arrival fades, excluding height transitions that can retarget. */
const recordRowMotion = (page: Page) =>
  page.evaluate(() => {
    const endings: RowMotionEnd[] = [];
    const animate = Element.prototype.animate;

    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);

      const frames =
        animation.effect instanceof KeyframeEffect
          ? animation.effect.getKeyframes()
          : [];

      if (
        this.hasAttribute("data-chat-item") &&
        frames.length &&
        frames.every(
          (frame) =>
            frame.opacity !== undefined &&
            frame.height === undefined &&
            frame.transform === undefined,
        )
      ) {
        const streaming = this.getAttribute("data-streaming") === "true";

        for (const type of ["finish", "cancel"]) {
          animation.addEventListener(type, () =>
            endings.push({ type, streaming }),
          );
        }
      }

      return animation;
    };

    Object.assign(window, { rowMotion: endings });
  });

const rowMotion = (page: Page, streamingOnly = false) =>
  page.evaluate(
    (streamingOnly) =>
      (window as unknown as { rowMotion: RowMotionEnd[] }).rowMotion
        .filter((ending) => !streamingOnly || ending.streaming)
        .map((ending) => ending.type),
    streamingOnly,
  );

/**
 * Samples the first Chat row's offset each frame and records its largest
 * downward step. Every earlier message moves with it.
 */
const recordRowShift = (history: Locator) =>
  history.evaluate((element) => {
    const row = element.querySelector("[data-chat-item]");
    if (!row) throw new Error("Chat has no rows");

    const offset = () =>
      row.getBoundingClientRect().top - element.getBoundingClientRect().top;

    const shift = { down: 0, done: false };
    let last = offset();

    const sample = () => {
      const next = offset();
      shift.down = Math.max(shift.down, next - last);
      last = next;
      if (!shift.done) requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
    Object.assign(window, { rowShift: shift });
  });

/** Stops sampling and returns the largest downward step, in pixels. */
const rowShift = (page: Page) =>
  page.evaluate(() => {
    const { rowShift } = window as unknown as {
      rowShift: { down: number; done: boolean };
    };

    rowShift.done = true;

    return rowShift.down;
  });

/**
 * Logs Chat's scroll geometry, scroll button and rows whenever one changes,
 * with the scroll events and reader input around it. A failed test saves the
 * log, so a slow runner shows which event moved Chat away from its end.
 */
const recordChatScroll = (page: Page) =>
  page.evaluate(() => {
    const log: unknown[] = [];
    const start = performance.now();
    let last = "";

    const record = (event: string) => {
      const history = document.querySelector<HTMLElement>(
        '[role="region"][aria-label="Chat history"]',
      );

      const state = history && {
        top: Math.round(history.scrollTop),
        height: history.scrollHeight,
        client: history.clientHeight,
        loading:
          history
            .querySelector(".loading-swap")
            ?.getAttribute("data-loading") ?? undefined,
        button:
          document
            .querySelector(".chat-scroll-latest")
            ?.getAttribute("aria-label") ?? undefined,
        // A trailing ~ marks a reply that is still streaming.
        rows: [
          ...history.querySelectorAll<HTMLElement>("[data-chat-item]"),
        ].map(
          (row) =>
            row.dataset.chatItem +
            (row.dataset.streaming === "true" ? "~" : ""),
        ),
      };

      const signature = JSON.stringify(state);
      if (event === "frame" && signature === last) return;
      last = signature;

      if (log.length < 5000) {
        log.push({
          at: Math.round(performance.now() - start),
          event,
          ...state,
        });
      }
    };

    for (const type of [
      "scroll",
      "scrollend",
      "wheel",
      "keydown",
      "pointerdown",
    ]) {
      document.addEventListener(type, () => record(type), {
        capture: true,
        passive: true,
      });
    }

    const sample = () => {
      record("frame");
      requestAnimationFrame(sample);
    };

    requestAnimationFrame(sample);
    Object.assign(window, { chatScroll: log });
  });

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;

  const log = await page
    .evaluate(() => (window as { chatScroll?: unknown }).chatScroll)
    .catch(() => undefined);

  if (log) {
    await writeFile(
      testInfo.outputPath("chat-scroll.json"),
      JSON.stringify(log, null, 2),
    );
  }
});

test("collapsing the composer retains bottom following or the reader's place", async ({
  consolePage: page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await startTask(page, "Fill the chat [fixture:reply lines=30]");
  const history = page.getByRole("region", { name: "Chat history" });
  await expect(history).toContainText("Fixture reply line 30.");
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  // A tall draft makes the temporary layout clamp exceed the end slack.
  await composer.fill("A draft line\n".repeat(8));
  await expect.poll(() => distanceFromEnd(history)).toBeLessThanOrEqual(2);

  const latest = page.getByRole("button", {
    name: "Scroll to latest message",
    exact: true,
  });

  const composerContainer = page.locator(".chat-composer");

  await page
    .getByRole("button", { name: "Hide composer", exact: true })
    .click();

  await waitForMotionToFinish(composerContainer);
  await expect.poll(() => distanceFromEnd(history)).toBeLessThanOrEqual(2);
  await expect(latest).toBeHidden();

  await page
    .getByRole("button", { name: "Show composer (draft)", exact: true })
    .click();

  await waitForMotionToFinish(composerContainer);
  await expect(composer).toBeVisible();
  await expect.poll(() => distanceFromEnd(history)).toBeLessThanOrEqual(2);
  await expect(latest).toBeHidden();

  await scrollChatUp(page, 600);
  await expect(latest).toBeVisible();
  const anchor = await middleParagraph(history);

  await page
    .getByRole("button", { name: "Hide composer", exact: true })
    .click();

  await waitForMotionToFinish(composerContainer);

  await expect(
    page.getByRole("button", { name: "Show composer (draft)", exact: true }),
  ).toBeVisible();

  await expect(latest).toBeVisible();

  await expect
    .poll(async () =>
      Math.abs((await paragraphOffset(history, anchor.index)) - anchor.offset),
    )
    .toBeLessThanOrEqual(1);

  expect(await distanceFromEnd(history)).toBeGreaterThan(300);
});

test("a long conversation opens at its latest turns and loads earlier ones above the reader", async ({
  consolePage: page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const request = "Start a long conversation";
  await startTask(page, request);
  const history = page.getByRole("region", { name: "Chat history" });
  const turnLine = (turn: number) => `Fixture session turn: ${turn}.`;
  await expect(history).toContainText(turnLine(1));

  // Enough turns for three pages of Chat, at four items a turn.
  for (let turn = 2; turn <= 30; turn++) {
    await send(page, `Next turn ${turn}`);
    await expect(history).toContainText(turnLine(turn));
  }

  await page.reload();
  await expect(history).toContainText(turnLine(30));
  await expect(history).not.toContainText(turnLine(17));

  // New replies still follow while earlier turns remain unloaded.
  await send(page, "Next turn 31");
  await expect(history).toContainText(turnLine(31));
  await expect.poll(() => distanceFromEnd(history)).toBeLessThanOrEqual(2);

  // Hold the first earlier page until the reader is at the top, by the loader.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = false;

  await page.route("**/api/tools/app_wait_for_updates", async (route) => {
    const body = route.request().postDataJSON() as {
      view?: { chat?: { older?: boolean } };
    };

    if (body.view?.chat?.older && !asked) {
      asked = true;
      await held;
    }

    await route.fallback();
  });

  await scrollChatUp(page, 10_000);
  await expect.poll(() => asked).toBe(true);
  await expect(page.getByText("Loading earlier messages…")).toBeInViewport();

  const anchor = await history.evaluate((element) => {
    const top = element.getBoundingClientRect().top;

    const paragraph = [...element.querySelectorAll("p")].find(
      (p) => p.getBoundingClientRect().top >= top,
    );

    if (!paragraph) throw new Error("No paragraph in Chat");

    return {
      text: paragraph.textContent,
      offset: paragraph.getBoundingClientRect().top - top,
    };
  });

  release();
  await expect(history).toContainText(turnLine(5));
  await expect(history).not.toContainText(request);

  const offset = () =>
    history.evaluate((element, text) => {
      const paragraph = [...element.querySelectorAll("p")].find(
        (p) => p.textContent === text,
      );

      if (!paragraph) throw new Error("The anchor paragraph is gone");

      return (
        paragraph.getBoundingClientRect().top -
        element.getBoundingClientRect().top
      );
    }, anchor.text);

  await expect
    .poll(async () => Math.abs((await offset()) - anchor.offset))
    .toBeLessThanOrEqual(1);

  // The last page reaches the request, and the loader goes.
  await scrollChatUp(page, 10_000);
  await expect(history).toContainText(request);
  await expect(page.getByText("Loading earlier messages…")).toBeHidden();
});

test("activity labels reserve one line without moving the conversation", async ({
  consolePage: page,
  inProcessService,
}) => {
  await page.setViewportSize({ width: 760, height: 800 });
  await startTask(page, "Keep the conversation still");
  const history = page.getByRole("region", { name: "Chat history" });
  await expect(history).toContainText("Fixture session turn: 1.");

  // Vary only activity, keeping the real fixture conversation unchanged.
  let activity: string | undefined;

  await page.route("**/api/tools/app_wait_for_updates", async (route) => {
    const response = await route.fetch();

    const body = (await response.json()) as {
      result: { view?: { list: { tasks: Task[] }; activity?: unknown } };
    };

    const { view } = body.result;
    if (!view) return route.fulfill({ response });

    return route.fulfill({
      response,
      json: {
        ...body,
        result: {
          ...body.result,
          view: {
            ...view,
            list: {
              ...view.list,
              tasks: view.list.tasks.map((task) => ({
                ...task,
                status: activity ? "running" : "completed",
                live_activity: activity
                  ? { text: activity, state: "running" }
                  : undefined,
              })),
            },
            ...(view.activity ? { activity: { events: [] } } : {}),
          },
        },
      },
    });
  });

  await page.reload();
  await expect(history).toContainText("Fixture session turn: 1.");
  await expect(history).not.toHaveAttribute("aria-busy", "true");
  await expect.poll(() => distanceFromEnd(history)).toBeLessThanOrEqual(2);
  const working = page.locator(".chat-working");
  await expect(working).toBeEmpty();

  const geometry = () =>
    history.evaluate((element) => {
      const status = element.closest(".chat")?.querySelector(".chat-working");
      const lastMessage = [...element.querySelectorAll("article")].at(-1);
      if (!status || !lastMessage) throw new Error("Chat is missing a row");

      return {
        statusHeight: status.getBoundingClientRect().height,
        messageTop: lastMessage.getBoundingClientRect().top,
        scrollHeight: element.scrollHeight,
        scrollTop: element.scrollTop,
      };
    });

  const idle = await geometry();
  expect(idle.statusHeight).toBeGreaterThan(0);
  const longLabel = `Running npm run verify -- ${"packages/deeply-nested-project/".repeat(3)}`;

  for (const label of ["Thinking", longLabel, undefined]) {
    activity = label;
    inProcessService.announceChange();

    if (label) await expect(working).toHaveText(label);
    else await expect(working).toBeEmpty();

    await expect
      .poll(async () => {
        const current = await geometry();

        return Math.max(
          ...Object.keys(idle).map((key) => {
            const field = key as keyof typeof idle;

            return Math.abs(current[field] - idle[field]);
          }),
        );
      })
      .toBeLessThanOrEqual(1);

    if (label === longLabel) {
      const text = working.locator("span[title]");
      await expect(text).toHaveAttribute("title", longLabel);

      expect(
        await text.evaluate(
          (element) => element.scrollWidth > element.clientWidth,
        ),
      ).toBe(true);
    }
  }
});

streamingTest(
  "streamed replies keep activity visible, follow the end and hold the reader's place",
  async ({ consolePage: page, replyStream }) => {
    await page.setViewportSize({ width: 1280, height: 640 });
    await recordChatScroll(page);
    await page.getByRole("button", { name: "New task", exact: true }).click();

    await page
      .getByRole("textbox", { name: "Task message" })
      .fill("Fill the chat [fixture:reply lines=30]");

    await page.getByRole("button", { name: "Start task", exact: true }).click();
    const history = page.getByRole("region", { name: "Chat history" });
    await expect(history).toContainText("Fixture reply line 30.");
    const streaming = history.locator("[aria-busy=true]");
    const working = page.locator(".chat-working");

    const latest = page.getByRole("button", {
      name: "Scroll to latest message",
      exact: true,
    });

    // At the end, Chat follows a reply as it streams. It glides, so it can trail
    // the end until the reply settles. Checkpoints keep each partial reply
    // observable even on slow CI runners.
    await recordRowMotion(page);
    await scrollChatUp(page, 900);
    await expect(latest).toBeVisible();
    await recordRowShift(history);
    await send(page, "Stream at the end [fixture:reply lines=30]");
    await expect(streaming).toBeVisible();

    await expect(
      page.getByRole("textbox", { name: "Message", exact: true }),
    ).toBeFocused();

    await expect(
      history.getByText("Stream at the end [fixture:reply lines=30]", {
        exact: true,
      }),
    ).toBeInViewport();

    const partial = (await streaming.textContent())?.length ?? 0;
    replyStream.resume(2, 30);

    await expect
      .poll(async () => (await streaming.textContent())?.length)
      .toBeGreaterThan(partial);

    await expect(latest).toBeHidden();
    await expect(working).toBeInViewport({ ratio: 1 });

    // The arrival fade must finish while the reply is still streaming.
    await expect.poll(() => rowMotion(page, true)).toContain("finish");
    await expect(streaming).toBeVisible();

    replyStream.resume(2, 80);
    await expect(history).toContainText("Fixture session turn: 2.");
    await expect(streaming).toHaveCount(0);
    await expect.poll(() => distanceFromEnd(history)).toBeLessThanOrEqual(2);
    await expect(latest).toBeHidden();

    // New messages fade in fully, even while the reply re-renders Chat.
    await expect.poll(() => rowMotion(page)).toContain("finish");
    expect(await rowMotion(page)).not.toContain("cancel");

    // Earlier messages only move up as new ones arrive, without jitter.
    expect(await rowShift(page)).toBeLessThanOrEqual(1);

    // In history, the paragraph being read stays put while the reply grows.
    await send(page, "Stream while reading [fixture:reply lines=30]");
    await expect(streaming).toBeVisible();
    // Leave only after Chat reaches the reply. Leaving earlier skips unseen rows.
    await expect.poll(() => distanceFromEnd(history)).toBeLessThanOrEqual(2);
    await scrollChatUp(page, 900);
    await expect(latest).toBeVisible();
    const anchor = await middleParagraph(history);
    const readingPartial = (await streaming.textContent())?.length ?? 0;

    const moved = async () =>
      Math.abs((await paragraphOffset(history, anchor.index)) - anchor.offset);

    replyStream.resume(3, 30);

    await expect
      .poll(async () => (await streaming.textContent())?.length ?? 0)
      .toBeGreaterThan(readingPartial);

    await expect(working).toBeInViewport({ ratio: 1 });

    replyStream.resume(3, 80);

    await expect(history).toContainText("Fixture session turn: 3.");
    await expect(streaming).toHaveCount(0);
    expect(await moved()).toBeLessThanOrEqual(1);
    expect(await distanceFromEnd(history)).toBeGreaterThan(300);

    // The reply arrived out of view, so the task is unread until the reader returns.
    const unread = page.getByRole("button", {
      name: "Scroll to unread messages",
      exact: true,
    });

    const row = page
      .getByRole("complementary", { name: "Delegated tasks" })
      .getByRole("button", { name: /Fill the chat/ });

    await expect(unread).toBeVisible();
    await expect(row).toContainText("Unread");

    // Chat restores the reading position when its tab returns.
    await page.getByRole("tab", { name: "Activity" }).click();
    await expect(history).toHaveCount(0);
    await page.getByRole("tab", { name: "Chat" }).click();
    await expect(history).toContainText("Fixture session turn: 3.");
    await expect(unread).toBeVisible();
    await expect.poll(moved).toBeLessThanOrEqual(2);

    await unread.click();
    await expect.poll(() => distanceFromEnd(history)).toBeLessThanOrEqual(2);
    await expect(unread).toBeHidden();
    await expect(latest).toBeHidden();
    await expect(row).not.toContainText("Unread");
  },
);
