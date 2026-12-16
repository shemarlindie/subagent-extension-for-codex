import { fixtureProviderCapabilities } from "../../dev/service/fixture-provider-metadata.ts";
import { folderChoice } from "../../src/core/shared/projects/folder-trust.ts";
import { codexFolderTrust } from "../../src/providers/codex/service/configuration/folder-trust.ts";
import { codexTaskPolicy } from "../../src/providers/codex/service/configuration/task-policy.ts";
import { codexDefinition } from "../../src/providers/codex/shared/definition.ts";
import {
  loadProjectSettings,
  storedOptions,
} from "../../src/providers/codex/shared/settings.ts";
import {
  openAdvancedTask,
  openManageProjects,
  send,
} from "./console-actions.ts";
import { expect, test } from "./fixtures.ts";
import { startConsoleService } from "./server.ts";

test.use({
  inProcessService: async ({ fixtureProvider }, use) => {
    const projects: Record<string, { trust_level: string }> = {};
    let version = 0;

    const service = await startConsoleService({
      ...codexDefinition,
      models: async () => fixtureProvider.modelChoices ?? [],
      capabilities: fixtureProviderCapabilities,
      taskPolicy: codexTaskPolicy,
      folderTrust: codexFolderTrust(async (operation) =>
        operation({
          async request(method, params) {
            if (method === "config/read") {
              return {
                layers: [
                  {
                    name: { type: "user" },
                    version: String(version),
                    config: { projects },
                  },
                ],
              };
            }

            expect(method).toBe("config/value/write");
            expect(params.expectedVersion).toBe(String(version));

            const path = JSON.parse(
              String(params.keyPath).slice(
                "projects.".length,
                -".trust_level".length,
              ),
            ) as string;

            projects[path] = { trust_level: folderChoice.parse(params.value) };
            version++;

            return { status: "ok" };
          },
        }),
      ),
      async run({ task, input, signal }) {
        if (task.turn === 2) {
          await input("Read", {}, signal, {
            description: "Hold this turn while the user changes folder trust.",
            approveLabel: "Finish this turn",
          });
        }

        const options = storedOptions.parse(task.provider_options?.codex);
        const enabled = loadProjectSettings(options, task.turn);

        return {
          reply: `Turn ${task.turn}: settings ${enabled ? "on" : "off"}.`,
        };
      },
    });

    try {
      await use(service);
    } finally {
      await service.close();
    }
  },
});

for (const advanced of [false, true]) {
  test(`the ${advanced ? "advanced form" : "composer"} keeps its draft on trust dismissal and starts with the chosen trust`, async ({
    consolePage: page,
    repository,
    consoleService,
  }) => {
    const message = "Check project settings";

    if (advanced) {
      await openAdvancedTask(page, message);
    } else {
      await page.getByRole("button", { name: "New task", exact: true }).click();
      await page.getByRole("textbox", { name: "Task message" }).fill(message);
    }

    const start = page.getByRole("button", { name: "Start task", exact: true });

    const draft = page.getByRole("textbox", {
      name: advanced ? "Description" : "Task message",
      exact: true,
    });

    await start.click();

    const prompt = page.getByRole("dialog", {
      name: "Trust this folder in Codex?",
    });

    await expect(prompt).toContainText(repository);

    if (!advanced) {
      await expect(prompt).toHaveAccessibleDescription(
        "Trusted folder settings can run code automatically. Your choice also applies to other sessions using the same Codex home.",
      );
    }

    const cancel = prompt.getByRole("button", { name: "Cancel" });
    await expect(cancel).toBeFocused();
    if (advanced) await cancel.click();
    else await page.keyboard.press("Escape");
    await expect(prompt).toHaveCount(0);
    await expect(draft).toHaveValue(message);
    await expect(advanced ? start : draft).toBeFocused();
    await start.click();

    if (advanced) {
      // A second user changes trust while the form still shows the first read.
      const concurrent = await page.request.post(
        "/api/tools/app_write_folder_trust",
        {
          data: {
            provider: "codex",
            repository,
            version: "0",
            choice: "trusted",
          },
          headers: {
            Origin: consoleService.origin,
            "X-Subagent-Extension-For-Codex": "1",
          },
        },
      );

      await expect(concurrent).toBeOK();

      await prompt
        .getByRole("button", { name: "Keep untrusted and start" })
        .click();

      await expect(prompt.getByRole("alert")).toContainText(
        "configuration changed",
      );

      await expect(prompt).toContainText("Current status: trusted");
      await expect(page.locator("#description")).toHaveValue(message);
    }

    await prompt
      .getByRole("button", {
        name: advanced ? "Keep untrusted and start" : "Trust folder and start",
        exact: true,
      })
      .click();

    await expect(
      page.getByRole("region", { name: "Chat history" }),
    ).toContainText(
      advanced ? "Turn 1: settings off." : "Turn 1: settings on.",
    );

    if (!advanced) {
      await openManageProjects(page);
      const menu = page.getByRole("button", { name: "Actions for repository" });
      await menu.click();

      await expect(page.getByRole("menuitem").last()).toHaveText(
        "Remove project",
      );

      await page.getByRole("menuitem", { name: "Codex folder trust…" }).click();

      const manage = page.getByRole("dialog", {
        name: "Codex folder trust",
        exact: true,
      });

      await expect(manage).toContainText("Current status: trusted");
      await manage.getByRole("button", { name: "Mark untrusted" }).click();
      await expect(menu).toBeFocused();
      await menu.press("Enter");
      await page.getByRole("menuitem", { name: "Codex folder trust…" }).click();
      await expect(manage).toContainText("Current status: untrusted");
    }
  });
}

test("an undecided chat task can dismiss the notice or trust the folder for its next turn", async ({
  consolePage: page,
  consoleService,
  repository,
}) => {
  const start = async (description: string) => {
    const response = await page.request.post("/api/tools/start_task", {
      data: {
        repository,
        description,
        provider: "codex",
        workspace_strategy: "current_repo",
      },
      headers: {
        Origin: consoleService.origin,
        "X-Subagent-Extension-For-Codex": "1",
      },
    });

    await expect(response).toBeOK();
    const { result } = await response.json();

    await page.goto(
      "/?" +
        new URLSearchParams({
          dw_project: repository,
          dw_task: result.id,
          dw_tab: "chat",
        }),
    );

    await expect(
      page.getByRole("region", { name: "Chat history" }),
    ).toContainText("Turn 1: settings off.");
  };

  await start("Dismiss the folder notice");

  await page
    .locator(".task-folder-trust")
    .getByRole("button", { name: "Dismiss", exact: true })
    .press("Enter");

  await expect(
    page.getByRole("textbox", { name: "Message", exact: true }),
  ).toBeFocused();

  await page.reload();

  await expect(
    page.getByRole("region", { name: "Chat history" }),
  ).toContainText("Turn 1: settings off.");

  await expect(
    page.getByRole("button", { name: "Trust folder", exact: true }),
  ).toHaveCount(0);

  await start("Enable project settings");
  await send(page, "Hold this turn");
  const finish = page.getByRole("button", { name: "Finish this turn" });
  await expect(finish).toBeVisible();

  await page
    .getByRole("button", { name: "Trust folder", exact: true })
    .press("Enter");

  const divider = page.getByText(
    "Folder trusted · Project settings apply next turn",
  );

  await expect(divider).toBeVisible();
  await finish.click();
  const history = page.getByRole("region", { name: "Chat history" });
  await expect(history).toContainText("Turn 2: settings off.");
  await page.reload();
  await expect(divider).toBeVisible();

  await expect(
    page.getByRole("button", { name: "Trust folder", exact: true }),
  ).toHaveCount(0);

  await send(page, "Check project settings again");
  await expect(history).toContainText("Turn 3: settings on.");
});
