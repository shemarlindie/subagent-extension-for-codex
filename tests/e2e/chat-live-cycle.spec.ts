import { LIVE_CONVERSATION_PERIOD_MS } from "../../dev/panel/scenarios/live-conversation.ts";
import { installChatCycle } from "./chat-cycle-test-harness.ts";
import { scrollChatUp, startTask } from "./console-actions.ts";
import { expect, requiredAttribute, test, visibleBox } from "./fixtures.ts";

test.use({ reducedMotion: "no-preference" });

for (const width of [1280, 420]) {
  test(`cycling replies keep their geometry through handoff at ${width}px`, async ({
    consolePage: page,
    repository,
    inProcessService,
  }) => {
    await startTask(page, "Check cycling conversation geometry");
    const history = page.getByRole("region", { name: "Chat history" });
    await expect(history).toContainText("Fixture session turn: 1.");

    const taskId = await requiredAttribute(
      page.getByRole("region", { name: "Selected task" }),
      "data-task",
    );

    const cycle = await installChatCycle(
      page,
      repository,
      taskId,
      inProcessService.announceChange,
    );

    await page.setViewportSize({ width, height: 800 });
    await page.reload();
    const working = page.locator(".chat-working");
    await expect(history).not.toHaveAttribute("aria-busy", "true");

    for (const [streamingAt, storedAt] of [
      [8999, 9000],
      [24999, 25000],
    ] as const) {
      await test.step(`streamed reply at ${streamingAt} becomes stored`, async () => {
        cycle.refresh(streamingAt);
        const { draft } = cycle.snapshot;
        if (!draft) throw new Error("No reply is streaming");
        const id = draft.message_id;
        const message = history.locator(`[data-message="${id}"]`);
        await expect(message).toHaveCount(1);
        await expect(message).toHaveAttribute("aria-busy", "true");

        // The fixture supplies the final text before the row finishes opening,
        // and on narrow panels the task view slides in after the reload.
        // Measure the settled box before checking the draft-to-saved handoff.
        await expect
          .poll(() =>
            message.evaluate((element) => {
              for (
                let box: Element | null = element;
                box;
                box = box.parentElement
              ) {
                const moving = box
                  .getAnimations()
                  .some(
                    (animation) =>
                      animation.playState === "running" &&
                      animation.effect instanceof KeyframeEffect &&
                      animation.effect
                        .getKeyframes()
                        .some(
                          (frame) =>
                            frame.height !== undefined ||
                            frame.transform !== undefined,
                        ),
                  );

                if (moving) return true;
              }

              return false;
            }),
          )
          .toBe(false);

        await expect
          .poll(() =>
            history.evaluate(
              (element) =>
                element.scrollHeight - element.scrollTop - element.clientHeight,
            ),
          )
          .toBeLessThanOrEqual(1);

        const before = await message.boundingBox();
        expect(before).not.toBeNull();
        const streamed = await message.elementHandle();
        expect(streamed).not.toBeNull();
        cycle.refresh(storedAt);
        await expect(message).toHaveCount(1);
        await expect(message).not.toHaveAttribute("aria-busy", "true");

        expect(
          await message.evaluate(
            (element, original) => element === original,
            streamed,
          ),
        ).toBe(true);

        await streamed.dispose();

        await expect
          .poll(
            async () => {
              const after = await message.boundingBox();
              if (!after || !before) return Infinity;

              return Math.max(
                ...(["x", "y", "width", "height"] as const).map((key) =>
                  Math.abs(after[key] - before[key]),
                ),
              );
            },
            {
              message: `Reply ${id} should keep its box when the stored message replaces its draft`,
            },
          )
          .toBeLessThanOrEqual(1);
      });
    }

    // Two completed turns give the reader enough history to scroll away from
    // the end. Activity then changes without adding conversation rows.
    const laterTurn = 2 * LIVE_CONVERSATION_PERIOD_MS;
    await page.setViewportSize({ width, height: 640 });
    cycle.refresh(laterTurn + 9500);

    await expect(
      history.locator('[data-message="msg_cycle_2_first"]'),
    ).toHaveCount(1);

    await expect(working).toHaveText("Thinking…");

    await expect
      .poll(() =>
        history.evaluate(
          (element) =>
            element.scrollHeight - element.scrollTop - element.clientHeight,
        ),
      )
      .toBeLessThanOrEqual(1);

    await scrollChatUp(page, 250);

    await expect(
      page.getByRole("button", {
        name: "Scroll to latest message",
        exact: true,
      }),
    ).toBeVisible();

    const anchorId = await history.evaluate((element) => {
      const frame = element.getBoundingClientRect();

      const visible = [...element.querySelectorAll("[data-message]")].find(
        (row) => {
          const box = row.getBoundingClientRect();

          return box.bottom > frame.top + 20 && box.top < frame.bottom;
        },
      );

      if (!visible) {
        throw new Error("No visible message to anchor the reading position");
      }

      return visible.getAttribute("data-message");
    });

    const anchor = history.locator(`[data-message="${anchorId}"]`);
    const start = await visibleBox(anchor);
    const { height } = await visibleBox(working);

    for (const [elapsed, label] of [
      [laterTurn + 12_000, /Running Bash/],
      [laterTurn + 16_000, "Compacting context"],
      [laterTurn + 18_000, "Thinking…"],
    ] as const) {
      cycle.refresh(elapsed);
      await expect(working).toHaveText(label);
      await expect(working).toBeInViewport({ ratio: 1 });
      expect((await visibleBox(working)).height).toBe(height);
      const current = await visibleBox(anchor);
      expect(Math.abs(current.y - start.y)).toBeLessThanOrEqual(1);
    }
  });
}
