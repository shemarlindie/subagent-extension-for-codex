import type { Page } from "@playwright/test";

import { scrollChatUp } from "./console-actions.ts";
import { firstReplyTest } from "./first-reply-fixtures.ts";
import { expect, test } from "./fixtures.ts";

/** Whether the page scrolls sideways, which a narrow layout must avoid. */
const overflows = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );

firstReplyTest(
  "narrow panels keep Chat loaded behind the task list",
  async ({ consolePage: page, firstReply }) => {
    await page.setViewportSize({ width: 420, height: 800 });
    const tasks = page.getByRole("complementary", { name: "Delegated tasks" });

    // Header actions move into Panel actions.
    await expect(
      page.getByRole("button", { name: "Settings", exact: true }),
    ).toBeHidden();

    await page.getByRole("button", { name: "Panel actions" }).click();
    await page.getByRole("menuitem", { name: "New task", exact: true }).click();

    await page
      .getByRole("textbox", { name: "Task message" })
      .fill("Check the narrow layout [fixture:reply lines=30]");

    // Enter starts the task once the composer's reads finish.
    await expect(
      page.getByRole("button", { name: "Start task", exact: true }),
    ).toBeEnabled();

    await page.getByRole("textbox", { name: "Task message" }).press("Enter");
    const history = page.getByRole("region", { name: "Chat history" });
    await firstReply.held;
    const request = history.getByText("Check the narrow layout");
    await expect(request).toBeVisible();
    await expect(tasks).toBeHidden();
    expect(await overflows(page)).toBe(false);

    const original = await request.elementHandle();
    const showList = page.getByRole("button", { name: "Show task list" });
    const hideList = page.getByRole("button", { name: "Hide task list" });
    await showList.click();
    await expect(tasks).toBeVisible();
    await expect(history).toBeHidden();
    expect(await overflows(page)).toBe(false);

    const taskRow = tasks.getByRole("button", {
      name: /Check the narrow layout/,
    });

    await expect(taskRow).toHaveAttribute("aria-current", "true");

    // Returning to Chat holds the last message seen until the reader catches up.
    firstReply.release();
    await expect(taskRow).toContainText("Completed");
    await expect(taskRow).toContainText("Unread");
    await taskRow.click();

    await expect(history).toBeVisible();
    expect(await original.evaluate((node) => node.isConnected)).toBe(true);
    await expect(tasks).toBeHidden();

    await expect(history).toContainText("Fixture session turn: 1.");
    const last = history.getByText("Fixture reply line 30.");

    const unread = page.getByRole("button", {
      name: "Scroll to unread messages",
    });

    await expect(unread).toBeVisible();
    await expect(request).toBeInViewport();
    await expect(last).not.toBeInViewport();
    await unread.click();
    await expect(last).toBeInViewport();

    // Mobile navigation must leave the desktop collapse preference alone.
    await page.setViewportSize({ width: 1000, height: 800 });
    await expect(tasks).toBeVisible();
    await expect(taskRow).not.toContainText("Unread");
    await hideList.click();
    await expect(tasks).toBeHidden();
    await page.setViewportSize({ width: 420, height: 800 });

    // Without a new reply, opening the list keeps Chat pinned.
    await showList.click();
    await hideList.click();
    await expect(last).toBeInViewport();

    await expect(
      page.getByRole("button", { name: "Scroll to latest message" }),
    ).toBeHidden();

    await scrollChatUp(page, 300);
    const readingPosition = () => history.evaluate((node) => node.scrollTop);
    const top = await readingPosition();
    expect(top).toBeGreaterThan(0);
    await showList.click();
    await expect(tasks).toBeVisible();
    await hideList.click();
    await expect(history).toBeVisible();
    expect(await readingPosition()).toBe(top);
    await page.setViewportSize({ width: 1000, height: 800 });
    await expect(tasks).toBeHidden();
  },
);

test("keyboard users can search, open a task and move between its tabs", async ({
  consolePage: page,
}) => {
  for (const title of ["Keyboard target", "Another task"]) {
    await page.getByRole("button", { name: "New task", exact: true }).click();
    await page.getByRole("textbox", { name: "Task message" }).fill(title);

    await expect(
      page.getByRole("button", { name: "Start task", exact: true }),
    ).toBeEnabled();

    await page.getByRole("textbox", { name: "Task message" }).press("Enter");

    await expect(
      page.getByRole("region", { name: "Chat history" }),
    ).toContainText("Fixture session turn: 1.");
  }

  // The slash key focuses search from outside a text field.
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await page.getByRole("region", { name: "Chat history" }).focus();
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await page.keyboard.type("keyboard");
  const tasks = page.getByRole("complementary", { name: "Delegated tasks" });
  const target = tasks.getByRole("button", { name: /Keyboard target/ });

  await expect(tasks.getByRole("button", { name: /Another task/ })).toHaveCount(
    0,
  );

  // Tab reaches the remaining row, and Enter opens it.
  for (let stop = 0; stop < 10; stop++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((row) => row === document.activeElement)) break;
  }

  await expect(target).toBeFocused();

  await page.keyboard.press("Enter");

  await expect(
    page.getByRole("heading", { name: /Keyboard target/ }),
  ).toBeVisible();

  // Arrow keys move between the task's tabs.
  const chat = page.getByRole("tab", { name: "Chat", exact: true });
  await chat.focus();
  await page.keyboard.press("ArrowRight");

  await expect(
    page.getByRole("tab", { name: "Activity", exact: true }),
  ).toBeFocused();

  await page.keyboard.press("Enter");

  await expect(
    page.getByRole("tab", { name: "Activity", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
});
