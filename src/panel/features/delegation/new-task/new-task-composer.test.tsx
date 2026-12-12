// @vitest-environment jsdom
import assert from "node:assert/strict";

import { Tooltip } from "@base-ui/react/tooltip";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, onTestFinished, test, vi } from "vitest";

import type { ModelChoice } from "../../../../core/shared/providers/types.ts";
import { withSetting } from "../../../../core/shared/settings/settings-schema.ts";
import { roles } from "../../../../core/shared/tasks/model.ts";
import { ControllerContext } from "../../../app/state/controller-context.tsx";
import { defaults } from "../../../app/state/controller-test-harness.ts";
import { Controller } from "../../../app/state/controller.ts";
import type {
  NewTaskState,
  Snapshot,
  Transport,
} from "../../../app/state/types.ts";
import type { DelegateValues } from "../delegate-values.ts";
import { ProjectWorkerReads } from "../project-worker-reads.ts";
import { newTaskSessionId } from "./new-task-values.ts";
import { NewTaskView } from "./new-task-view.tsx";

const readyDefaults = withSetting(
  defaults,
  "providers.claude.permission_mode",
  "acceptEdits",
);

const ready: NewTaskState = {
  scope: 0,
  request: 1,
  statuses: {
    context: "ready",
    settings: "ready",
    projects: "ready",
    workers: "ready",
  },
  defaults: readyDefaults,
};

function setup(
  newTask: NewTaskState = ready,
  overrides: Partial<Snapshot> = {},
  draft?: Partial<DelegateValues>,
) {
  onTestFinished(cleanup);

  const controller = new Controller(
    { embedded: true, dispose() {} } as unknown as Transport,
    { hidden: () => false, wide: () => false },
  );

  onTestFinished(() => controller.dispose());

  if (draft) {
    controller.session.update("newTask", newTaskSessionId(), { draft });
  }

  const workers = overrides.workers ?? [
    { provider: "claude", profiles: [...roles], capabilities: {} },
  ];

  const state: Snapshot = {
    ...controller.getSnapshot(),
    connected: true,
    scopeKnown: true,
    repository: "/repo",
    projects: [{ repository: "/repo", kind: "repository" }],
    projectsLoaded: true,
    workers,
    // The project reads what the panel does.
    projectWorkers: { "/repo": workers },
    workersLoaded: true,
    newTask,
    ...overrides,
  };

  vi.spyOn(controller, "getSnapshot").mockReturnValue(state);

  const start = vi
    .spyOn(controller.newTasks, "start")
    .mockResolvedValue(undefined);

  const retry = vi.spyOn(controller.newTasks, "retry").mockReturnValue();
  const back = vi.spyOn(controller.selection, "back").mockReturnValue();

  const saveProfileSetting = vi
    .spyOn(controller.newTasks, "saveProfileSetting")
    .mockResolvedValue(undefined);

  vi.spyOn(controller.newTasks, "savedDefaults").mockReturnValue(
    newTask.defaults,
  );

  const view = render(
    <ControllerContext.Provider value={controller}>
      <Tooltip.Provider>
        <NewTaskView newTask={newTask} />
      </Tooltip.Provider>
    </ControllerContext.Provider>,
  );

  return {
    controller,
    view,
    user: userEvent.setup(),
    start,
    retry,
    back,
    saveProfileSetting,
  };
}

test("opening the composer or choosing a project reads its latest workers", async () => {
  const load = vi.spyOn(ProjectWorkerReads.prototype, "load");
  onTestFinished(() => load.mockRestore());

  const workers = [
    { provider: "claude", profiles: [...roles], capabilities: {} },
  ];

  // Both projects' workers are already shown.
  const { view, user } = setup(
    ready,
    {
      repository: undefined,
      projects: [
        { repository: "/repo", kind: "repository" },
        { repository: "/docs", kind: "repository" },
      ],
      workers,
      projectWorkers: { "/repo": workers, "/docs": workers },
    },
    { repository: "/repo" },
  );

  expect(load).toHaveBeenCalledWith("/repo");
  expect(load).not.toHaveBeenCalledWith("/docs");

  await user.click(view.getByRole("combobox", { name: /^Project/ }));
  await user.click(await view.findByRole("option", { name: /^docs/ }));

  await waitFor(() => expect(load).toHaveBeenCalledWith("/docs"));
});

test("a draft for an unavailable checkout waits for an explicit replacement", async () => {
  const { view, user, start } = setup(
    ready,
    {},
    { repository: "/removed", description: "Review" },
  );

  const send = view.getByRole("button", { name: "Start task" });
  assert.ok(send.matches(":disabled"));
  await user.click(view.getByRole("combobox", { name: /^Checkout/ }));
  await user.click(await view.findByRole("option", { name: /^repo/ }));
  await user.click(send);
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(start.mock.calls[0]?.[0].repository).toBe("/repo");
});

test("a tagged model waits for its project's workers before starting", async () => {
  const load = vi
    .spyOn(ProjectWorkerReads.prototype, "load")
    .mockResolvedValue();

  onTestFinished(() => load.mockRestore());

  // The tag names Codex, but only the project's workers say whether Codex is
  // enabled there. Until they load, the task would fall back to Claude.
  const { view, user, start } = setup(
    ready,
    { workers: claudeAndCodex, projectWorkers: {} },
    { profile: "implementer", model: "codex:gpt-x" },
  );

  await user.type(
    view.getByRole("textbox", { name: "Task message" }),
    "Ship it{Enter}",
  );

  assert.equal(start.mock.calls.length, 0);
});

test("Enter starts while a file loads", async () => {
  const { controller, view, start } = setup(
    ready,
    {},
    { description: "Fix it" },
  );

  act(() =>
    controller.session.update("newTask", newTaskSessionId(), {
      files: [{ id: 1, name: "Spec.pdf", size: 8 }],
    }),
  );

  fireEvent.keyDown(view.getByRole("textbox"), { key: "Enter" });
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
});

test("Shift+Enter adds a line instead of sending", async () => {
  const { view, user, start } = setup();
  const message = view.getByRole("textbox", { name: "Task message" });

  await user.type(message, "First{Shift>}{Enter}{/Shift}Second");

  assert.equal((message as HTMLTextAreaElement).value, "First\nSecond");
  assert.equal(start.mock.calls.length, 0);
});

test("an excluded model saved for the provider reads as the default", async () => {
  const { view } = setup(
    {
      ...ready,
      defaults: withSetting(
        readyDefaults,
        "models.providers.claude.model",
        "claude-sonnet-5-5",
      ),
    },
    {
      workers: [
        {
          provider: "claude",
          profiles: [...roles],
          capabilities: {},
          policy: {
            managed: true,
            blocked: [],
            available_models: ["haiku"],
            available_models_match: "prefix",
            notes: [],
          },
        },
      ],
    },
  );

  assert.ok(await view.findByRole("button", { name: /^Edit Default model/ }));
});

test("a tagged model the policy allows shows by name", async () => {
  const { view, user } = setup(
    ready,
    {
      workers: [
        {
          provider: "claude",
          profiles: [...roles],
          capabilities: {},
          models: [{ value: "haiku", displayName: "Haiku", description: "" }],
          policy: {
            managed: true,
            blocked: [],
            available_models: ["haiku"],
            available_models_match: "prefix",
            notes: [],
          },
        },
      ],
    },
    { profile: "implementer", model: "claude:haiku" },
  );

  await user.click(
    await view.findByRole("button", { name: "Hide profile settings" }),
  );

  assert.ok(view.getByRole("button", { name: /^Edit Haiku · / }));
});

test("a draft's blocked mode shows and sends as the fallback", async () => {
  const { view, user, start } = setup(
    ready,
    {
      workers: [
        {
          provider: "claude",
          profiles: [...roles],
          capabilities: {},
          policy: {
            managed: true,
            blocked: [
              {
                value: "auto",
                fallback: "default",
                reason: "Disabled by managed policy",
              },
            ],
            notes: [],
          },
        },
      ],
    },
    { profile: "implementer", permission_mode: "auto" },
  );

  assert.ok(await view.findByRole("button", { name: /^Edit .*Ask/ }));
  await user.click(view.getByRole("textbox"));
  await user.paste("Do it");
  await user.keyboard("{Enter}");

  await waitFor(() =>
    assert.equal(start.mock.calls[0]?.[0].permission_mode, "default"),
  );
});

test("a restored Codex Researcher draft shows and sends its required mode", async () => {
  const composer = setup(
    {
      ...ready,
      defaults: withSetting(readyDefaults, "task.provider", "codex"),
    },
    {
      workers: [{ provider: "codex", profiles: [...roles], capabilities: {} }],
    },
    { profile: "researcher", permission_mode: "full-access" },
  );

  const { view, user, start } = composer;

  await user.click(view.getByRole("button", { name: /^Edit .*Read only$/ }));

  const mode = view.getByRole("combobox", {
    name: "Permission mode: Read only",
  });

  assert.ok(mode.matches(":disabled"));

  await user.tab({ shift: true });

  const reason = "Read only (required by role)";

  const anchor = view.getByRole("group", {
    name: "Permission mode: Read only",
  });

  assert.equal(document.activeElement, anchor);
  assert.equal(anchor.getAttribute("aria-description"), reason);
  assert.equal((await view.findByRole("tooltip")).textContent, reason);

  await user.type(
    view.getByRole("textbox", { name: "Task message" }),
    "Review the change{Enter}",
  );

  await waitFor(() =>
    assert.equal(start.mock.calls[0]?.[0].permission_mode, "read-only"),
  );

  expect(start.mock.calls[0]?.slice(0, 2)).toMatchObject([
    { profile: "researcher" },
    "codex",
  ]);
});

test("the profile's settings collapse into a summary that expands for editing", async () => {
  const { view, user } = setup();

  expect(view.queryByRole("combobox", { name: /^Model/ })).toBeNull();

  const toggle = view.getByRole("button", { name: /^Edit .* · Accept edits$/ });

  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  await user.click(toggle);

  const controls = toggle.getAttribute("aria-controls")?.split(" ") ?? [];

  expect(controls.length).toBeGreaterThan(0);

  for (const id of controls) expect(document.getElementById(id)).not.toBeNull();
  assert.ok(view.getByRole("combobox", { name: /^Model: / }));
  assert.ok(view.getByRole("combobox", { name: "Reasoning: Default" }));

  assert.ok(
    view.getByRole("combobox", { name: "Permission mode: Accept edits" }),
  );

  await user.click(view.getByRole("button", { name: "Hide profile settings" }));

  expect(view.queryByRole("combobox", { name: /^Model/ })).toBeNull();
  expect(toggle.getAttribute("aria-controls")).toBeNull();
  expect(document.activeElement).toBe(toggle);
});

test("the inherited permission names its saved mode and keeps its worker in the draft", async () => {
  const { view, user, controller } = setup();
  await user.click(view.getByRole("button", { name: /^Edit / }));
  await user.click(view.getByRole("combobox", { name: /^Permission mode:/ }));

  await user.click(
    await view.findByRole("option", {
      name: "Use extension setting (Accept edits)",
    }),
  );

  expect(
    controller.session.get("newTask", newTaskSessionId()).draft,
  ).toMatchObject({
    profile: "implementer",
    model: "",
    permission_mode: "inherit",
  });

  await user.click(view.getByRole("button", { name: "Hide profile settings" }));

  assert.ok(
    view.getByRole("button", { name: /· Extension setting \(Accept edits\)$/ }),
  );
});

test("Use extension setting names the fallback for a saved mode policy blocks", () => {
  const { view } = setup(
    ready,
    {
      workers: [
        {
          provider: "claude",
          profiles: [...roles],
          capabilities: {},
          policy: {
            managed: true,
            blocked: [
              {
                value: "acceptEdits",
                fallback: "default",
                reason: "Turned off",
              },
            ],
            notes: [],
          },
        },
      ],
    },
    { profile: "implementer", permission_mode: "inherit" },
  );

  assert.ok(
    view.getByRole("button", {
      name: /· Extension setting \(Ask for approval\)$/,
    }),
  );
});

test("reasoning choices save to the profile, and choosing a profile restores its saved settings", async () => {
  const { view, user, start, saveProfileSetting } = setup({
    ...ready,
    defaults: withSetting(
      withSetting(
        defaults,
        "models.providers.claude.reasoning_effort",
        "medium",
      ),
      "models.profiles.researcher.reasoning_effort",
      "low",
    ),
  });

  await user.click(view.getByRole("button", { name: /^Edit / }));
  await user.click(view.getByRole("combobox", { name: /^Reasoning/ }));
  await user.click(await view.findByRole("option", { name: "High" }));

  expect(saveProfileSetting.mock.calls).toEqual([
    ["implementer", "reasoning_effort", "high"],
  ]);

  await user.click(
    view.getByRole("combobox", { name: "Profile: Implementer" }),
  );

  await user.click(await view.findByRole("option", { name: "Researcher" }));

  // Default clears the profile's setting, so it names the provider's.
  await user.click(view.getByRole("combobox", { name: /^Reasoning: Low/ }));

  assert.ok(await view.findByRole("option", { name: "Default (medium)" }));
  await user.keyboard("{Escape}");

  await user.type(
    view.getByRole("textbox", { name: "Task message" }),
    "Ship it{Enter}",
  );

  await waitFor(() => assert.equal(start.mock.calls.length, 1));

  expect(start.mock.calls[0]?.slice(0, 2)).toMatchObject([
    { model: "", reasoning_effort: "low", profile: "researcher" },
    "claude",
  ]);
});

test("undoing a profile choice restores the default saved when its save started", async () => {
  const { controller, view, user, saveProfileSetting } = setup();
  const held = Promise.withResolvers<string | undefined>();
  saveProfileSetting.mockReturnValueOnce(held.promise);

  const choose = async (name: string) => {
    await user.click(view.getByRole("combobox", { name: /^Reasoning/ }));
    await user.click(await view.findByRole("option", { name }));
  };

  await user.click(view.getByRole("button", { name: /^Edit / }));
  await choose("High");
  await choose("Low");
  held.resolve("The settings file is read-only.");
  await waitFor(() => assert.equal(saveProfileSetting.mock.calls.length, 2));
  await controller.undo.undo();

  expect(saveProfileSetting.mock.calls.at(-1)).toEqual([
    "implementer",
    "reasoning_effort",
    "default",
  ]);
});

/** Claude and Codex workers that each list one model. */
const claudeAndCodex = [
  { provider: "claude", value: "opus", displayName: "Opus" },
  { provider: "codex", value: "gpt-x", displayName: "GPT X" },
].map(({ provider, value, displayName }) => ({
  provider,
  profiles: ["implementer", "researcher"],
  capabilities: {},
  models: [{ value, displayName, description: "" }],
}));

test("redo after undoing a model pick shows the redone model", async () => {
  const { controller, view, user } = setup(
    {
      ...ready,
      defaults: withSetting(
        readyDefaults,
        "models.profiles.implementer.model",
        "opus",
      ),
    },
    { workers: claudeAndCodex },
  );

  await user.click(view.getByRole("button", { name: /^Edit / }));
  await user.click(view.getByRole("combobox", { name: /^Model:/ }));
  await user.click(await view.findByRole("option", { name: "GPT X" }));
  await view.findByRole("combobox", { name: "Model: GPT X" });

  await controller.undo.undo();
  await view.findByRole("combobox", { name: "Model: Opus" });
  await controller.undo.redo();
  await view.findByRole("combobox", { name: "Model: GPT X" });
});

test("typing on a closed model chip picks a model", async () => {
  const { view, user } = setup(ready, { workers: claudeAndCodex });

  await user.click(view.getByRole("button", { name: /^Edit / }));
  view.getByRole("combobox", { name: /^Model:/ }).focus();
  await user.keyboard("G");
  await view.findByRole("combobox", { name: "Model: GPT X" });
});

type ComposerView = ReturnType<typeof setup>;

/** Picks `name` from the composer chip whose label starts with `chip`. */
async function pick({ view, user }: ComposerView, chip: string, name: string) {
  await user.click(
    view.getByRole("combobox", { name: new RegExp(`^${chip}:`) }),
  );

  await user.click(await view.findByRole("option", { name }));
}

const modelChip = ({ view }: ComposerView) =>
  view.getByRole("combobox", { name: /^Model:/ }).getAttribute("aria-label");

test.for([
  {
    name: "a bare saved default returns to the default provider",
    saved: { implementer: "default" },
    workers: claudeAndCodex,
    choice: "GPT X",
    provider: "claude",
    profile: "implementer",
  },
  {
    name: "a saved model whose provider is off keeps the enabled provider",
    saved: { implementer: "codex:gpt-x" },
    workers: claudeAndCodex.slice(0, 1),
    choice: "Opus",
    provider: "claude",
    profile: "implementer",
  },
  {
    name: "a profile switched since the pick keeps its draft",
    saved: { implementer: "opus", researcher: "codex:gpt-x" },
    workers: claudeAndCodex,
    choice: "GPT X",
    between: (composer: ComposerView) =>
      pick(composer, "Profile", "Researcher"),
    provider: "codex",
    profile: "researcher",
  },
])(
  "undoing a model pick: $name",
  async ({ saved, workers, choice, between, provider, profile }) => {
    const defaults = Object.entries(saved).reduce(
      (values, [profile, model]) =>
        withSetting(values, `models.profiles.${profile}.model`, model),
      readyDefaults,
    );

    const composer = setup({ ...ready, defaults }, { workers });
    const { controller, view, user, start, saveProfileSetting } = composer;

    await user.click(view.getByRole("button", { name: /^Edit / }));
    let shown = modelChip(composer);
    await pick(composer, "Model", choice);
    await view.findByRole("combobox", { name: `Model: ${choice}` });

    if (between) {
      await between(composer);
      shown = modelChip(composer);
    }

    // Undo saves the profile's previous model and shows the draft as it was.
    await controller.undo.undo();

    await waitFor(() =>
      expect(saveProfileSetting.mock.calls.at(-1)).toEqual([
        "implementer",
        "model",
        saved.implementer,
      ]),
    );

    await view.findByRole("combobox", { name: shown ?? "" });

    await user.type(
      view.getByRole("textbox", { name: "Task message" }),
      "Ship it{Enter}",
    );

    await waitFor(() => assert.equal(start.mock.calls.length, 1));

    expect(start.mock.calls[0]?.slice(0, 2)).toMatchObject([
      { profile },
      provider,
    ]);
  },
);

test("undoing a model pick restores the reasoning the new model reset", async () => {
  const workers = claudeAndCodex.map((worker) => ({
    ...worker,
    models: worker.models.map((model) => ({
      ...model,
      supportedEffortLevels: (worker.provider === "claude"
        ? ["low", "high"]
        : ["low"]) satisfies ModelChoice["supportedEffortLevels"],
    })),
  }));

  const composer = setup(ready, { workers });
  const { controller, view, user } = composer;

  await user.click(view.getByRole("button", { name: /^Edit / }));
  await pick(composer, "Reasoning", "High");
  await pick(composer, "Model", "GPT X");
  await view.findByRole("combobox", { name: "Reasoning: Default" });

  await controller.undo.undo();
  await view.findByRole("combobox", { name: "Reasoning: High" });
});

test.for([
  { model: undefined, runs: /^Edit Opus 5\.5 · High reasoning · / },
  { model: "sonnet", runs: /^Edit Sonnet 5\.5 · Low reasoning · / },
])(
  "the composer names the model that runs and its own default reasoning ($model)",
  async ({ model, runs }) => {
    const { view } = setup(
      {
        ...ready,
        defaults: model
          ? withSetting(readyDefaults, "models.providers.claude.model", model)
          : readyDefaults,
      },
      {
        workers: [
          {
            provider: "claude",
            profiles: [...roles],
            capabilities: {},
            models: [
              {
                value: "default",
                resolvedModel: "claude-opus-5-5",
                resolvedEffort: "high",
                displayName: "Default",
                description: "",
              },
              {
                value: "opus",
                resolvedModel: "claude-opus-5-5",
                resolvedEffort: "high",
                displayName: "Opus 5.5",
                description: "",
              },
              {
                value: "sonnet",
                resolvedModel: "claude-sonnet-5-5",
                resolvedEffort: "low",
                displayName: "Sonnet 5.5",
                description: "",
              },
            ],
          },
        ],
      },
    );

    assert.ok(await view.findByRole("button", { name: runs }));
  },
);

test("the composer inherits the managed runtime defaults", async () => {
  const { view } = setup(ready, {
    workers: [
      {
        provider: "claude",
        profiles: [...roles],
        capabilities: {},
        models: [
          {
            value: "default",
            resolvedModel: "claude-sonnet-5-5",
            displayName: "Default",
            description: "",
          },
          {
            value: "sonnet",
            resolvedModel: "claude-sonnet-5-5",
            displayName: "Sonnet 5.5",
            description: "",
          },
        ],
        // Without a level read from Claude Code, the running model's own
        // level wins over the top-level one.
        policy: {
          managed: true,
          blocked: [],
          default_model: { id: "claude-sonnet-5-5", name: "Sonnet 5.5" },
          default_effort: "medium",
          model_default_effort: { sonnet: "low" },
          notes: [],
        },
      },
    ],
  });

  assert.ok(
    await view.findByRole("button", {
      name: /^Edit Sonnet 5\.5 · Low reasoning · /,
    }),
  );
});

test("a saved level the model doesn't support reads as Default", async () => {
  const { view } = setup(
    {
      ...ready,
      defaults: withSetting(
        readyDefaults,
        "models.providers.claude.reasoning_effort",
        "high",
      ),
    },
    {
      workers: [
        {
          provider: "claude",
          profiles: [...roles],
          capabilities: {},
          models: [
            {
              value: "default",
              displayName: "Default",
              description: "",
              supportedEffortLevels: ["low", "medium"],
            },
          ],
        },
      ],
    },
  );

  assert.ok(
    await view.findByRole("button", { name: /^Edit [^·]+ · Default · / }),
  );
});

test("a saved level above the managed cap goes out as Default", async () => {
  const { view, user, start } = setup(
    {
      ...ready,
      defaults: withSetting(
        readyDefaults,
        "models.profiles.implementer.reasoning_effort",
        "high",
      ),
    },
    {
      workers: [
        {
          provider: "claude",
          profiles: [...roles],
          capabilities: {},
          policy: {
            managed: true,
            blocked: [],
            max_effort: "medium",
            notes: [],
          },
        },
      ],
    },
  );

  await user.type(
    view.getByRole("textbox", { name: "Task message" }),
    "Ship it{Enter}",
  );

  await waitFor(() => assert.equal(start.mock.calls.length, 1));
  expect(start.mock.calls[0]?.[0].reasoning_effort).toBe("default");
});

test("a read-only profile starts in plan mode, and switching profiles resets a chosen mode", async () => {
  const { view, user, start } = setup();

  await user.click(
    view.getByRole("combobox", { name: "Profile: Implementer" }),
  );

  await user.click(await view.findByRole("option", { name: "Reviewer" }));

  assert.ok(view.getByRole("button", { name: /· Plan$/ }));
  await user.click(view.getByRole("button", { name: /^Edit / }));

  await user.click(
    await view.findByRole("combobox", { name: "Permission mode: Plan" }),
  );

  await user.click(
    await view.findByRole("option", { name: "Default — ask for approval" }),
  );

  await user.click(view.getByRole("combobox", { name: "Profile: Reviewer" }));

  await user.click(await view.findByRole("option", { name: "Researcher" }));

  assert.ok(view.getByRole("combobox", { name: "Permission mode: Plan" }));

  await user.type(
    view.getByRole("textbox", { name: "Task message" }),
    "Review it{Enter}",
  );

  await waitFor(() =>
    assert.equal(start.mock.calls[0]?.[0].permission_mode, "plan"),
  );
});

test("a model moves the task to its provider, which uses that worker's saved permissions", async () => {
  const { view, user, start, saveProfileSetting } = setup(
    {
      ...ready,
      defaults: withSetting(readyDefaults, "providers.claude.sandbox", true),
    },
    { workers: claudeAndCodex },
  );

  async function choose(name: string | RegExp) {
    await user.click(view.getByRole("combobox", { name: /^Model:/ }));
    await user.click(await view.findByRole("option", { name }));
  }

  await user.click(view.getByRole("button", { name: /^Edit / }));
  await choose("GPT X");

  await view.findByRole("combobox", { name: "Permission mode: Ask" });

  // The profile saves the model with its provider.
  expect(saveProfileSetting.mock.calls).toEqual([
    ["implementer", "model", "codex:gpt-x"],
  ]);

  // Default returns to the default provider.
  await choose(/^Default/);
  await view.findByRole("combobox", { name: "Permission mode: Accept edits" });

  await user.type(
    view.getByRole("textbox", { name: "Task message" }),
    "Check it{Enter}",
  );

  expect(start.mock.calls[0]?.slice(0, 2)).toMatchObject([
    {
      profile: "implementer",
      model: "",
      permission_mode: "acceptEdits",
      sandbox: "on",
    },
    "claude",
  ]);
});

test("More options hands Advanced the profile and the tagged model that place the task", async () => {
  const composer = setup(ready, { workers: claudeAndCodex });
  const { controller, view, user } = composer;
  const delegate = vi.spyOn(controller, "delegate").mockResolvedValue();

  await user.click(view.getByRole("button", { name: /^Edit / }));
  await pick(composer, "Model", "GPT X");
  await user.click(view.getByRole("button", { name: "More options…" }));

  await waitFor(() =>
    expect(delegate.mock.calls[0]?.[0]).toMatchObject({
      profile: "implementer",
      model: "codex:gpt-x",
    }),
  );
});

test("Escape in an empty composer returns to the task list", async () => {
  const { view, user, back } = setup();

  await user.click(view.getByRole("textbox", { name: "Task message" }));
  await user.keyboard("{Escape}");

  assert.equal(back.mock.calls.length, 1);
});

test("failed reads show the error with a retry", async () => {
  const { view, user, retry } = setup({
    ...ready,
    statuses: { ...ready.statuses, settings: "error" },
    errors: { settings: "Service unavailable" },
  });

  assert.ok(
    view.getByText("Task defaults could not be loaded: Service unavailable"),
  );

  await user.click(view.getByRole("button", { name: "Retry loading" }));
  assert.equal(retry.mock.calls.length, 1);
});
