import { fixtureModels } from "../../dev/service/fixture-provider-metadata.ts";
import {
  askForApproval,
  openManageProjects,
  startTask,
} from "./console-actions.ts";
import { expect, test } from "./fixtures.ts";
import { CONSOLE_TOKEN } from "./server.ts";

test("sign in and explicitly register a project through the console", async ({
  page,
  repository,
}) => {
  await page.goto("/");
  await page.getByLabel("Console token").fill(CONSOLE_TOKEN);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await openManageProjects(page);
  await page.getByRole("button", { name: "Add project", exact: true }).click();
  await page.getByLabel("Folder path").fill(repository);

  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();

  await page
    .getByRole("combobox", { name: "Project scope", exact: true })
    .click();

  await page.getByRole("option").filter({ hasText: repository }).click();
  await page.reload();

  await expect(
    page.getByRole("combobox", { name: "Project scope", exact: true }),
  ).toContainText("repository");

  await expect(
    page.getByRole("button", { name: "New task", exact: true }),
  ).toBeEnabled();
});

test("reload keeps New task open until an existing task is selected", async ({
  consolePage: page,
}) => {
  const title = "Existing task before composing";
  await startTask(page, title);
  const history = page.getByRole("region", { name: "Chat history" });
  await expect(history).toContainText("Fixture session turn: 1.");

  await page.getByRole("button", { name: "New task", exact: true }).click();

  await expect(
    page.getByRole("combobox", { name: "Profile: Implementer", exact: true }),
  ).toBeVisible();

  await expect(
    page.getByRole("textbox", { name: "Task message" }),
  ).toBeVisible();

  await page.reload();

  const taskList = page.getByRole("complementary", { name: "Delegated tasks" });

  const existingTask = taskList.getByRole("button", {
    name: new RegExp(title),
  });

  await expect(existingTask).toBeVisible();

  await expect(page.getByRole("textbox", { name: "Task message" })).toHaveValue(
    "",
  );

  await expect(history).toHaveCount(0);

  await existingTask.click();
  await expect(history).toContainText("Fixture session turn: 1.");
  await page.reload();
  await expect(history).toContainText("Fixture session turn: 1.");

  await expect(page.getByRole("textbox", { name: "Task message" })).toHaveCount(
    0,
  );
});

test("reload restores composer messages and successful submissions clear them", async ({
  consolePage: page,
}) => {
  const title = "Task with an unsent reply";
  await startTask(page, title);
  const history = page.getByRole("region", { name: "Chat history" });
  await expect(history).toContainText("Fixture session turn: 1.");

  const reply = page.getByRole("textbox", { name: "Message", exact: true });
  const unsentReply = "Keep this reply across refresh";
  await reply.fill(unsentReply);
  await page.reload();
  await expect(reply).toHaveValue(unsentReply);

  await page.getByRole("button", { name: "New task", exact: true }).click();
  const taskMessage = page.getByRole("textbox", { name: "Task message" });
  const newMessage = "Keep this new task across refresh";
  await taskMessage.fill(newMessage);
  await page.reload();
  await expect(taskMessage).toHaveValue(newMessage);

  await page.getByRole("button", { name: "Start task", exact: true }).click();
  await expect(history).toContainText(newMessage);
  await expect(history).toContainText("Fixture session turn: 1.");
  await expect(reply).toHaveValue("");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await page.reload();
  await expect(taskMessage).toHaveValue("");

  await page
    .getByRole("complementary", { name: "Delegated tasks" })
    .getByRole("button", { name: new RegExp(title) })
    .click();

  // The restored draft appears before Chat loads, and the composer ignores
  // Enter until it does.
  await expect(history).toContainText(title);
  await expect(reply).toHaveValue(unsentReply);
  await reply.press("Enter");
  await expect(history).toContainText("Fixture session turn: 2.");
  await expect(reply).toHaveValue("");
  await page.reload();
  await expect(history).toContainText(unsentReply);
  await expect(reply).toHaveValue("");
});

test("Details clamps a long description until the reader opens it", async ({
  consolePage: page,
}) => {
  const description = Array.from(
    { length: 12 },
    (_, line) =>
      `Line ${line + 1} of a description too long to fit the preview.`,
  ).join("\n");

  await startTask(page, description);
  await page.getByRole("tab", { name: "Details" }).click();

  const text = page.locator(".task-description");

  const clipped = () =>
    text.evaluate((element) => element.scrollHeight > element.clientHeight);

  const more = page.getByRole("button", { name: "Show more", exact: true });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  expect(await clipped()).toBe(true);

  // The button keeps focus as it opens and closes the text, including while
  // the height animates.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await more.press("Enter");
  const less = page.getByRole("button", { name: "Show less", exact: true });
  await expect(less).toBeFocused();
  await expect.poll(clipped).toBe(false);
  expect(await text.innerText()).toBe(description);
  await less.press("Enter");
  await expect(more).toBeFocused();
});

test("create a task, answer input, approve a tool, and continue after reload", async ({
  consolePage: page,
}) => {
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await askForApproval(page);

  await page
    .getByRole("textbox", { name: "Task message" })
    .fill(
      "Review input routing [fixture:question] [fixture:permission tool=Bash]",
    );

  await page.getByRole("button", { name: "Start task", exact: true }).click();

  await expect(
    page.getByText("Which fixture path should be used? (1/1)", { exact: true }),
  ).toBeVisible();

  await page
    .getByRole("textbox", { name: "Which fixture path should be used? (1/1)" })
    .fill("Use the integration path");

  await page.getByRole("button", { name: "Respond", exact: true }).click();

  await page
    .getByRole("button", {
      name: "Allow the fixture Bash request",
      exact: true,
    })
    .click();

  await expect(
    page
      .getByRole("region", { name: "Chat history" })
      .getByText(/Fixture session turn: 1\./),
  ).toBeVisible();

  await expect(
    page
      .getByRole("region", { name: "Chat history" })
      .getByText(/Fixture Bash request approved; no real tool ran\./),
  ).toBeVisible();

  await page.reload();

  await expect(
    page
      .getByRole("region", { name: "Chat history" })
      .getByText(/Fixture session turn: 1\./),
  ).toBeVisible();

  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Continue the review");

  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");

  await expect(
    page
      .getByRole("region", { name: "Chat history" })
      .getByText(/Fixture session turn: 2\./),
  ).toBeVisible();

  await expect(
    page
      .getByRole("region", { name: "Chat history" })
      .getByText(/In-memory session retained 1 earlier turn/),
  ).toBeVisible();
});

test("review recorded worktree edits and retain them after removing the worktree", async ({
  consolePage: page,
}) => {
  await page.getByRole("button", { name: "More ways to start a task" }).click();
  await page.getByRole("menuitem", { name: /Advanced task/ }).click();

  await page
    .getByLabel("Description", { exact: true })
    .fill("Review a recorded change [fixture:change]");

  await page.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await page.getByRole("option", { name: /worktree/i }).click();
  await page.getByRole("button", { name: "Start task", exact: true }).click();

  await expect(
    page
      .getByRole("region", { name: "Chat history" })
      .getByText(/Fixture session turn: 1\./),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Changes" }).click();

  await expect(
    page.getByText(/^fixture-scenario-.*-turn-1\.md$/),
  ).toBeVisible();

  await expect(page.getByRole("tabpanel", { name: "Changes" })).toContainText(
    "Generated for task",
  );

  await page
    .getByRole("button", { name: /^Preview fixture-scenario-/ })
    .click();

  const preview = page.getByRole("dialog");
  await expect(preview).toContainText("Generated for task");
  await preview.getByRole("button", { name: "Close", exact: true }).click();

  await page
    .getByRole("button", { name: "Remove worktree", exact: true })
    .click();

  const confirmation = page.getByRole("dialog");
  await expect(confirmation).toBeVisible();

  await confirmation
    .getByRole("button", { name: "Discard changes and remove" })
    .click();

  await expect(confirmation).toHaveCount(0);

  await expect(
    page.getByRole("button", { name: "Delete local branch", exact: true }),
  ).toBeEnabled();

  await page
    .getByRole("button", { name: "Delete local branch", exact: true })
    .click();

  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete local branch", exact: true })
    .click();

  await expect(page.getByRole("dialog")).toHaveCount(0);

  await expect(
    page.getByRole("button", { name: "Delete local branch", exact: true }),
  ).toHaveCount(0);

  await expect(
    page.getByText(/^fixture-scenario-.*-turn-1\.md$/),
  ).toBeVisible();

  await page.reload();

  await expect(
    page.getByText(/^fixture-scenario-.*-turn-1\.md$/),
  ).toBeVisible();

  await expect(page.getByRole("tabpanel", { name: "Changes" })).toContainText(
    "Generated for task",
  );
});

test("a failed turn keeps its history and accepts a successful follow-up", async ({
  consolePage: page,
}) => {
  await page.getByRole("button", { name: "New task", exact: true }).click();

  await page
    .getByRole("textbox", { name: "Task message" })
    .fill("Check failure recovery [fixture:fail stage=before-reply]");

  await page.getByRole("button", { name: "Start task", exact: true }).click();
  const history = page.getByRole("region", { name: "Chat history" });
  await expect(history).toContainText("Fixture failure at before-reply");
  await page.reload();
  await expect(history).toContainText("Fixture failure at before-reply");

  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Retry the review without the failure");

  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .press("Enter");

  await expect(history).toContainText("Fixture session turn: 2.");
  await expect(history).toContainText("Fixture failure at before-reply");
});

test("archive a completed task, restore it, and explicitly delete it", async ({
  consolePage: page,
  repository,
}) => {
  const title = "Review archive lifecycle";
  // An older task listed below, which takes focus after a keyboard archive.
  const neighbour = "Review archive focus";

  for (const task of [neighbour, title]) {
    await page.getByRole("button", { name: "New task", exact: true }).click();
    await page.getByRole("textbox", { name: "Task message" }).fill(task);

    // Once the composer's reads finish, Enter starts the task and typing focus
    // stays in Chat's composer.
    await expect(
      page.getByRole("button", { name: "Start task", exact: true }),
    ).toBeEnabled();

    await page.getByRole("textbox", { name: "Task message" }).press("Enter");

    await expect(
      page.getByRole("textbox", { name: "Message", exact: true }),
    ).toBeFocused();

    await expect(
      page.getByRole("region", { name: "Chat history" }),
    ).toContainText("Fixture session turn: 1.");
  }

  const taskList = page.getByRole("complementary", { name: "Delegated tasks" });
  const row = taskList.getByRole("button", { name: new RegExp(title) });

  const archive = row
    .locator("..")
    .getByRole("button", { name: "Archive task" });

  const neighbourRow = taskList.getByRole("button", {
    name: new RegExp(neighbour),
  });

  await row.hover();
  await expect(archive).toHaveCSS("opacity", "1");
  await row.click();
  await expect(row).toHaveAttribute("aria-current", "true");
  await page.getByRole("region", { name: "Chat history" }).hover();
  await expect(archive).toHaveCSS("opacity", "0");
  await row.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(row).toBeFocused();
  await expect(archive).toHaveCSS("opacity", "1");
  await page.keyboard.press("Tab");
  await expect(archive).toBeFocused();
  // A refused archive brings the row back. Focus stays where the user left it.
  const refuse = Promise.withResolvers<void>();

  await page.route(
    "**/api/tools/app_set_tasks_archived",
    async (route) => {
      await refuse.promise;

      await route.fulfill({
        status: 500,
        json: { error: "Archive unavailable." },
      });
    },
    { times: 1 },
  );

  try {
    await page.keyboard.press("Enter");
    await expect(neighbourRow).toBeFocused();
    await neighbourRow.blur();
  } finally {
    refuse.resolve();
  }

  await expect(page.getByRole("alert")).toContainText("Archive unavailable.");
  await expect(row).toBeVisible();
  await expect(row).not.toBeFocused();
  await archive.focus();
  // Focus moves on as the row leaves, before the service answers.
  const release = Promise.withResolvers<void>();

  await page.route(
    "**/api/tools/app_set_tasks_archived",
    async (route) => {
      await release.promise;
      await route.continue();
    },
    { times: 1 },
  );

  try {
    await page.keyboard.press("Enter");
    await expect(row).toHaveCount(0);
    await expect(neighbourRow).toBeFocused();
  } finally {
    release.resolve();
  }

  // Archiving offers Undo, which reopens the task it closed.
  const toast = page.getByRole("dialog", { name: `Archived “${title}”` });
  await toast.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(row).toBeVisible();

  await expect(
    page.getByRole("button", { name: `Edit task title: ${title}` }),
  ).toBeVisible();

  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(row).toHaveCount(0);

  // Settings keeps its own undo, so the shortcut leaves the archive alone.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.keyboard.press("ControlOrMeta+z");
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(row).toHaveCount(0);

  // Archive takes the pointer over an unread row's hidden dot. Archiving the
  // last listed task leaves focus on the list's count.
  await neighbourRow.click({ button: "right" });

  await page
    .getByRole("menuitem", { name: "Mark unread", exact: true })
    .click();

  await expect(neighbourRow).toHaveAttribute("data-unread", "");
  await neighbourRow.hover();

  await neighbourRow
    .locator("..")
    .getByRole("button", { name: "Archive task" })
    .click();

  await expect(neighbourRow).toHaveCount(0);
  await expect(taskList.locator(".list-count")).toBeFocused();

  await page.reload();

  await expect(
    taskList.getByRole("button", { name: new RegExp(title) }),
  ).toHaveCount(0);

  await openManageProjects(page);
  const project = page.getByRole("listitem").filter({ hasText: repository });
  await project.getByRole("button", { name: /View archived tasks/ }).click();

  await expect(
    page.getByRole("list", { name: "Archived tasks" }),
  ).toContainText(title);

  await page
    .getByRole("button", { name: "Unarchive all", exact: true })
    .click();

  await expect(
    page.getByText(
      "Tasks you archive in any chat in this project appear here.",
      { exact: true },
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await taskList.getByRole("button", { name: new RegExp(title) }).click();
  await page.getByRole("button", { name: "Task actions" }).click();

  await page
    .getByRole("menuitem", { name: "Delete task", exact: true })
    .click();

  const confirmation = page.getByRole("dialog", {
    name: "Delete task?",
    exact: true,
  });

  await confirmation
    .getByRole("button", { name: "Cancel", exact: true })
    .click();

  await expect(
    taskList.getByRole("button", { name: new RegExp(title) }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Task actions" }).click();

  await page
    .getByRole("menuitem", { name: "Delete task", exact: true })
    .click();

  await confirmation
    .getByRole("button", { name: "Delete task", exact: true })
    .click();

  await expect(confirmation).toHaveCount(0);
  await page.reload();

  await expect(
    taskList.getByRole("button", { name: new RegExp(title) }),
  ).toHaveCount(0);
});

test("save task defaults and reload the settings from the service", async ({
  consolePage: page,
}) => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();

  const prefix = page.getByRole("textbox", {
    name: "Worktree branch prefix",
    exact: true,
  });

  await expect(prefix).toHaveValue("agent/");
  await prefix.fill("browser/");

  await page
    .getByRole("button", { name: "Save 1 change", exact: true })
    .click();

  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();

  await page.reload();
  await expect(prefix).toHaveValue("browser/");
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await page.getByRole("button", { name: "New task", exact: true }).click();

  await page
    .getByRole("textbox", { name: "Task message" })
    .fill("Keep a task draft while changing settings");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await prefix.fill("agent/");

  await page
    .getByRole("button", { name: "Save 1 change", exact: true })
    .click();

  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();

  await page.getByRole("button", { name: "Tasks", exact: true }).click();

  await expect(page.getByRole("textbox", { name: "Task message" })).toHaveValue(
    "Keep a task draft while changing settings",
  );

  // A reasoning choice saves the profile's default, which undo puts back.
  await page.getByRole("button", { name: /^Edit / }).click();
  const reasoning = page.getByRole("combobox", { name: /^Reasoning/ });
  const saved = (await reasoning.textContent()) ?? "";
  await reasoning.click();
  await page.getByRole("option", { name: "High", exact: true }).click();
  await expect(reasoning).toContainText("High");
  await page.keyboard.press("ControlOrMeta+z");

  await expect(
    page.getByRole("dialog", { name: /^Undid: Set the Implementer profile/ }),
  ).toBeVisible();

  await expect(reasoning).toHaveText(saved);
  await page.reload();
  await page.getByRole("button", { name: /^Edit / }).click();
  await expect(reasoning).toHaveText(saved);
});

test.describe("when the worker lists its own Default model", () => {
  test.use({
    fixtureProvider: {
      turnDelayMs: 0,
      replyPaceMs: 0,
      modelChoices: [
        { value: "default", displayName: "Default", description: "" },
        ...fixtureModels,
      ],
    },
  });

  test("a provider's Default names the provider", async ({
    consolePage: page,
  }) => {
    await page.getByRole("button", { name: "New task", exact: true }).click();
    await page.getByRole("button", { name: /^Edit / }).click();
    await page.getByRole("combobox", { name: /^Model/ }).click();

    await page
      .getByRole("group", { name: "Fixture" })
      .getByRole("option", { name: "Default", exact: true })
      .click();

    await expect(
      page.getByRole("combobox", { name: "Model: Fixture Default" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Hide profile settings" }).click();

    await expect(
      page.getByRole("button", { name: /^Edit Fixture Default · / }),
    ).toBeVisible();

    await page.keyboard.press("ControlOrMeta+z");

    await expect(
      page.getByRole("dialog", {
        name: "Undid: Set the Implementer profile's model to “Fixture Default”",
      }),
    ).toBeVisible();
  });
});
