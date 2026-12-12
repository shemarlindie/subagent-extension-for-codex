import { execFileSync } from "node:child_process";
import { readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Page } from "@playwright/test";

import { openManageProjects, startTask } from "./console-actions.ts";
import { createRepository, expect, test, visibleBox } from "./fixtures.ts";

/** Call the console's project and task tools with the browser's login. */
function consoleTools(page: Page, origin: string) {
  const headers = { Origin: origin, "X-Subagent-Extension-For-Codex": "1" };

  return async (tool: string, data: Record<string, unknown>) => {
    const response = await page.request.post("/api/tools/" + tool, {
      headers,
      data,
    });

    await expect(response).toBeOK();

    return (await response.json()).result;
  };
}

async function createProjectWorktree(page: Page, title: string) {
  await page.getByRole("button", { name: "More ways to start a task" }).click();
  await page.getByRole("menuitem", { name: /Advanced task/ }).click();

  await page
    .getByLabel("Description", { exact: true })
    .fill(`${title} [fixture:change]`);

  await page.getByRole("combobox", { name: "Workspace", exact: true }).click();
  await page.getByRole("option", { name: /worktree/i }).click();
  await page.getByRole("button", { name: "Start task", exact: true }).click();

  await expect(
    page.getByRole("region", { name: "Chat history" }),
  ).toContainText("Fixture session turn: 1.");
}

test("rename a project and remove its approval while retaining task history and worktree", async ({
  consolePage: page,
  consoleService,
  repository,
}) => {
  const title = "Retain project work";
  const projectName = `Browser-${"project".repeat(20)}`;
  await createProjectWorktree(page, title);
  const worktrees = join(consoleService.directory, "worktrees");
  const retainedWorktrees = await readdir(worktrees);
  expect(retainedWorktrees).toHaveLength(1);

  await openManageProjects(page);
  const project = page.getByRole("listitem").filter({ hasText: repository });

  await project
    .getByRole("button", { name: "Edit project name: repository" })
    .click();

  await project
    .getByRole("textbox", { name: "Project name", exact: true })
    .fill(projectName);

  await project
    .getByRole("textbox", { name: "Project name", exact: true })
    .press("Enter");

  const renamed = project.getByRole("button", {
    name: `Edit project name: ${projectName}`,
  });

  await expect(renamed).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");

  await expect(
    project.getByRole("button", { name: "Edit project name: repository" }),
  ).toBeVisible();

  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(renamed).toBeVisible();
  await page.reload();

  await expect(
    project.getByRole("button", { name: `Edit project name: ${projectName}` }),
  ).toBeVisible();

  const actions = project.getByRole("button", {
    name: `Actions for ${projectName}`,
    exact: true,
  });

  await actions.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();

  await expect(
    menu.getByRole("menuitem", { name: "Codex folder trust…" }),
  ).toHaveCount(0);

  const remove = menu.getByRole("menuitem", { name: "Remove project" });
  await remove.click();

  const confirmation = page.getByRole("dialog", {
    name: "Remove project?",
    exact: true,
  });

  await page.setViewportSize({ width: 360, height: 800 });

  await expect
    .poll(() =>
      confirmation.evaluate(
        (dialog) => dialog.scrollWidth - dialog.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(1);

  await expect(confirmation).toContainText(
    "Your folder, task data and provider sessions stay.",
  );

  await expect(confirmation).not.toContainText(
    /delete|through an approved parent folder/i,
  );

  const removeData = confirmation.getByRole("switch", {
    name: "Also remove extension task data",
  });

  await removeData.check();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(actions).toBeFocused();
  await actions.press("Enter");
  await remove.click();
  await expect(removeData).not.toBeChecked();

  await confirmation
    .getByRole("button", { name: "Remove project", exact: true })
    .click();

  await expect(confirmation).toBeHidden();
  await expect(project).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });

  // The toast shortens long names. Undo restores the project's full name.
  await page
    .getByRole("dialog", { name: /^Removed project “Browser-project/ })
    .getByRole("button", { name: "Undo", exact: true })
    .click();

  await expect(renamed).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(project).toHaveCount(0);
  await page.reload();
  await expect(project).toHaveCount(0);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();

  await expect(
    page.getByRole("combobox", { name: "Project scope", exact: true }),
  ).toContainText("All projects");

  await page
    .getByRole("complementary", { name: "Delegated tasks" })
    .getByRole("button", { name: new RegExp(title) })
    .click();

  await expect(
    page.getByRole("region", { name: "Chat history" }),
  ).toContainText("Fixture session turn: 1.");

  const approvalNotice = page.locator(".task-header .notice");

  for (const width of [1280, 420]) {
    await page.setViewportSize({ width, height: 800 });

    await expect(approvalNotice).toHaveText(
      "Add this project again before starting another turn. You can still view its task history.",
    );

    const bounds = await approvalNotice.evaluate((notice) => {
      const inspector = notice.closest("#detail");
      const tabs = inspector?.querySelector('[role="tablist"]');
      if (!inspector || !tabs) throw new Error("The inspector has no tabs");
      const tabBox = tabs.getBoundingClientRect();
      const tabStyle = getComputedStyle(tabs);
      const box = notice.getBoundingClientRect();
      const detailBox = inspector.getBoundingClientRect();

      return {
        left: box.left,
        right: box.right,
        contentLeft: tabBox.left + parseFloat(tabStyle.paddingLeft),
        contentRight: tabBox.right - parseFloat(tabStyle.paddingRight),
        detailLeft: detailBox.left,
        detailRight: detailBox.right,
        overflows:
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      };
    });

    expect(Math.abs(bounds.left - bounds.contentLeft)).toBeLessThanOrEqual(1);
    expect(Math.abs(bounds.right - bounds.contentRight)).toBeLessThanOrEqual(1);
    expect(bounds.left).toBeGreaterThan(bounds.detailLeft);
    expect(bounds.right).toBeLessThan(bounds.detailRight);
    expect(bounds.overflows).toBe(false);
  }

  await page.getByRole("tab", { name: "Changes" }).click();

  await expect(page.getByRole("tabpanel", { name: "Changes" })).toContainText(
    "Generated for task",
  );

  expect(await readdir(worktrees)).toEqual(retainedWorktrees);

  expect(
    execFileSync("git", ["-C", repository, "branch", "--list", "agent/*"], {
      encoding: "utf8",
    }).trim(),
  ).not.toBe("");
});

test("remove project task data, worktrees and agent sessions while preserving checkout files across reload", async ({
  consolePage: page,
  consoleService,
  repository,
}) => {
  const title = "Remove project work";
  const checkoutFile = join(repository, "local-notes.md");
  await writeFile(checkoutFile, "Keep my checkout notes\n");
  await createProjectWorktree(page, title);
  const worktrees = join(consoleService.directory, "worktrees");
  const savedWorktrees = await readdir(worktrees);
  expect(savedWorktrees).toHaveLength(1);
  const [taskId] = savedWorktrees;
  if (!taskId) throw new Error("No worktree was saved");

  await openManageProjects(page);
  const project = page.getByRole("listitem").filter({ hasText: repository });

  await project
    .getByRole("button", { name: "Actions for repository", exact: true })
    .click();

  await page.getByRole("menuitem", { name: "Remove project" }).click();

  const confirmation = page.getByRole("dialog", {
    name: "Remove project?",
    exact: true,
  });

  await confirmation
    .getByRole("switch", { name: "Also remove extension task data" })
    .check();

  const details = confirmation.getByRole("region", {
    name: "Removal details",
  });

  await expect(details).toContainText(title);
  await expect(details).toContainText(taskId);

  await expect(details).toContainText(
    "Worktree folder and all contents, including uncommitted files:",
  );

  await expect(details).toContainText(join(worktrees, taskId));
  await expect(details).toContainText(`Local Git branch: agent/${taskId}`);

  await expect(
    details.getByRole("list", { name: "Will remain" }),
  ).toContainText("Provider session");

  await confirmation
    .getByRole("switch", { name: "Also delete the agent tasks" })
    .check();

  await expect(details).toContainText("Session transcript:");

  await expect(
    details.getByRole("list", { name: "Will remain" }),
  ).not.toContainText("Provider session");

  await confirmation
    .getByRole("button", { name: "Remove project and tasks", exact: true })
    .click();

  await expect(confirmation).toBeHidden();
  await expect(project).toHaveCount(0);
  await page.reload();
  await expect(project).toHaveCount(0);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();

  await expect(
    page.getByRole("combobox", { name: "Project scope", exact: true }),
  ).toContainText("All projects");

  await expect(
    page
      .getByRole("complementary", { name: "Delegated tasks" })
      .getByRole("button", { name: new RegExp(title) }),
  ).toHaveCount(0);

  expect(await readdir(worktrees)).toHaveLength(0);

  expect(
    execFileSync("git", ["-C", repository, "branch", "--list", "agent/*"], {
      encoding: "utf8",
    }).trim(),
  ).toBe("");

  expect(await readFile(checkoutFile, "utf8")).toBe("Keep my checkout notes\n");

  // Reapproval exposes any task records that were accidentally only hidden by scope.
  await openManageProjects(page);
  await page.getByRole("button", { name: "Add project", exact: true }).click();
  await page.getByLabel("Folder path").fill(repository);

  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  await expect(project).toHaveCount(1);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();

  await page
    .getByRole("combobox", { name: "Project scope", exact: true })
    .click();

  await page.getByRole("option").filter({ hasText: repository }).click();

  await expect(
    page
      .getByRole("complementary", { name: "Delegated tasks" })
      .getByRole("button", { name: new RegExp(title) }),
  ).toHaveCount(0);
});

test("linked worktrees share one project while new tasks target the chosen checkout", async ({
  consolePage: page,
  consoleService,
  repository,
}) => {
  const linked = join(consoleService.directory, "linked");
  const branch = "feature/restore-project-selection-after-restart-macos";

  execFileSync("git", [
    "-C",
    repository,
    "worktree",
    "add",
    "-qb",
    branch,
    linked,
  ]);

  const call = consoleTools(page, consoleService.origin);
  await startTask(page, "Review main");
  const list = page.getByRole("complementary", { name: "Delegated tasks" });
  const main = list.getByRole("button", { name: /^Review main/ });
  await expect(main).toBeVisible();

  await page.getByRole("button", { name: "New task", exact: true }).click();
  const picker = page.getByRole("combobox", { name: /^Checkout:/ });
  await picker.click();
  const option = page.getByRole("option", { name: new RegExp(branch) });
  await expect(option).toHaveCount(0);
  await page.getByRole("option", { name: "1 linked worktree" }).click();
  await option.click();

  await picker.click();
  await expect(option).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");

  await page
    .getByRole("textbox", { name: "Task message" })
    .fill("Review sidebar");

  await page.getByRole("button", { name: "Start task", exact: true }).click();

  const row = list.getByRole("button", {
    name: new RegExp("^Review sidebar.*" + branch),
  });

  await expect(row).toHaveAccessibleName(
    new RegExp("Completed Checkout " + branch + "$"),
  );

  const chip = row.locator(".row-checkout");
  await page.mouse.move(0, 0);
  const atRest = await visibleBox(chip);
  const title = await visibleBox(row.locator(".row-title"));
  expect(atRest.y).toBeGreaterThanOrEqual(title.y + title.height);
  await chip.hover();
  expect(await visibleBox(chip)).toEqual(atRest);
  const tooltip = page.getByRole("tooltip");

  await expect(tooltip).toContainText(branch);
  await expect(tooltip).toContainText(linked);
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();
  await expect(main).toBeVisible();

  const exact = await call("app_list_tasks", {
    repository: linked,
    read_completed: "all",
  });

  expect(exact.tasks.map((t: { title: string }) => t.title)).toEqual([
    "Review sidebar",
  ]);

  await openManageProjects(page);
  const saved = page.getByRole("list", { name: "Saved projects" });
  await expect(saved.getByRole("listitem")).toHaveCount(1);
  await expect(saved).toContainText(repository);
  const links = saved.getByRole("button", { name: "1 linked worktree" });
  await expect(saved).not.toContainText(linked);
  await links.click();
  await expect(saved).toContainText(linked);
  await expect(saved).toContainText(branch);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();

  execFileSync("git", ["-C", repository, "worktree", "remove", linked]);
  await page.getByRole("combobox", { name: "Project scope" }).click();
  await page.getByRole("option", { name: "All projects" }).click();
  await page.reload();
  await page.getByRole("radio", { name: /^All, 2/ }).click();

  await expect(
    list.getByRole("button", { name: /^repository 2 tasks/ }),
  ).toBeVisible();

  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Pin", exact: true }).click();
  const project = row.getByText("repository", { exact: true });
  await expect(project).toBeVisible();
  const { y } = await visibleBox(project);
  expect((await visibleBox(chip)).y).toBeCloseTo(y, 0);

  // The tooltip on the second line must leave the row actions reachable.
  await chip.hover();
  await expect(tooltip).toContainText(branch);
  await list.getByRole("button", { name: "Unpin task" }).click();
  await expect(project).toHaveCount(0);

  await row.click();
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await message.fill("Keep this draft");
  await message.press("Enter");

  await expect(
    page.getByRole("button", { name: "Send", exact: true }),
  ).toBeDisabled();

  await expect(message).toHaveValue("Keep this draft");

  await call("app_set_tasks_archived", {
    task_ids: [exact.tasks[0].id],
    archived: true,
  });

  await openManageProjects(page);

  await page
    .getByRole("button", { name: /View archived tasks in repository/ })
    .click();

  const archived = page.getByRole("list", { name: "Archived tasks" });
  await expect(archived).toContainText(branch);
  await expect(archived).toContainText(linked);
});

test("cleaning up missing registrations leaves their archived tasks accessible", async ({
  consolePage: page,
  consoleService,
  repository,
}) => {
  // Keep the panel from probing the checkout until after it moves.
  await page.goto("about:blank");
  const folder = join(consoleService.directory, "old");
  await createRepository(folder);

  const call = consoleTools(page, consoleService.origin);
  await call("app_register_project", { repository: folder });
  const ids = [];

  for (const path of [folder, repository]) {
    const task = await call("app_start_task", {
      repository: path,
      description: "Review " + path,
      worker_profile: "reviewer",
    });

    ids.push(task.id);
  }

  await expect
    .poll(async () =>
      (await call("app_list_tasks", { read_completed: "all" })).tasks.map(
        (task: { status: string }) => task.status,
      ),
    )
    .toEqual(["completed", "completed"]);

  await call("app_set_tasks_archived", { task_ids: ids, archived: true });
  await rename(folder, join(consoleService.directory, "moved"));
  await page.goto("/");
  await openManageProjects(page);
  const review = page.getByRole("button", { name: "Review…" });
  await review.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Remove missing project?" });
  await expect(dialog).toContainText(folder);
  await dialog.getByRole("button", { name: "Remove missing" }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator("#project-add")).toBeFocused();

  await page
    .getByRole("button", { name: "Other archived tasks", exact: true })
    .click();

  const archived = page.getByRole("list", { name: "Archived tasks" });
  await expect(archived.getByRole("listitem")).toHaveCount(1);
  await expect(archived).toContainText(folder);
  await page.getByRole("button", { name: "Unarchive all" }).click();
  await expect(archived).toBeHidden();
});

test("add a project from the new-task composer, keeping the list scope, and start a task there", async ({
  consolePage: page,
  consoleService,
}) => {
  const added = join(consoleService.directory, "added");
  await createRepository(added);

  const scope = page.getByRole("combobox", {
    name: "Project scope",
    exact: true,
  });

  await scope.click();
  await page.getByRole("option", { name: "All projects" }).click();
  await page.getByRole("button", { name: "New task", exact: true }).click();
  const chip = page.getByRole("combobox", { name: /^Project: / });
  await chip.click();
  await page.getByRole("option", { name: "Add project…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add project" });
  await dialog.getByLabel("Folder path").fill(added);

  await dialog
    .getByRole("button", { name: "Add project", exact: true })
    .click();

  await expect(dialog).toBeHidden();
  await expect(chip).toHaveAccessibleName("Project: added");
  await expect(chip).toBeFocused();
  await expect(scope).toContainText("All projects");

  const message = page.getByRole("textbox", { name: "Task message" });
  await message.fill("Work in the added project");

  await expect(
    page.getByRole("button", { name: "Start task", exact: true }),
  ).toBeEnabled();

  await message.press("Enter");

  // Opening the started task scopes the list to its project.
  await expect(scope).toContainText("added");

  await expect(
    page
      .getByRole("complementary", { name: "Delegated tasks" })
      .getByRole("button", { name: /Work in the added project/ }),
  ).toBeVisible();
});
