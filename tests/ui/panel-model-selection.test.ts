// @vitest-environment jsdom
import {
  assert,
  configureModelDefaults,
  enterTask,
  pasteText,
  screen,
  selectOption,
  setupDelegate,
  startedTask,
  test,
  waitFor,
  within,
} from "./panel-test-support.ts";

type Panel = Awaited<ReturnType<typeof setupDelegate>>;

const startCalls = ({ transport }: Panel) =>
  transport.calls.filter((call) => call.name === "start_task");

/**
 * Starting is blocked with `message` and sends nothing until `effort` is
 * chosen. Returns the arguments of the single start that follows.
 */
async function startAfterChoosingEffort(
  panel: Panel,
  message: RegExp,
  effort: string,
) {
  await panel.user.click(screen.getByRole("button", { name: "Start task" }));
  await screen.findByText(message);
  assert.equal(startCalls(panel).length, 0);
  await selectOption(panel.user, "Reasoning", effort);
  await panel.user.click(screen.getByRole("button", { name: "Start task" }));

  return (await startedTask(panel.transport)).args;
}

test("discovered model metadata offers suggestions, and an unsupported inherited effort starts on the default", async (t) => {
  const panel = await setupDelegate(t, (transport) =>
    configureModelDefaults(
      transport,
      {
        "models.providers.claude.model": "limited-model",
        "models.providers.claude.reasoning_effort": "high",
      },
      [
        { value: "default", displayName: "Default", description: "" },
        {
          value: "limited-model",
          displayName: "Limited model",
          description: "SDK model",
          supportedEffortLevels: ["low"],
        },
      ],
    ),
  );

  const { user } = panel;

  await screen.findByRole("dialog");
  const model = screen.getByLabelText<HTMLInputElement>("Model");
  assert.equal(model.placeholder, "limited-model");
  await user.click(model);

  // Each provider lists its models under its name, its Default included, as
  // the composer lists them.
  const claude = within(await screen.findByRole("group", { name: "Claude" }));
  claude.getByRole("option", { name: /^Default/ });
  const suggestion = claude.getByRole("option", { name: /Limited model/ });

  assert.match(suggestion.textContent ?? "", /limited-model/);
  assert.match(suggestion.textContent ?? "", /SDK model/);

  // A provider's company lists all of its models, its Default included.
  await user.type(model, "anthropic");
  assert.equal(screen.getAllByRole("option").length, 2);
  assert.equal(screen.queryByRole("group", { name: "Fixture" }), null);
  await user.clear(model);

  // An ID both providers list keeps the provider it's chosen under.
  await user.click(
    within(screen.getByRole("group", { name: "Fixture" })).getByRole("option", {
      name: /Limited model/,
    }),
  );

  assert.equal(model.value, "fixture:limited-model");
  // Blank still inherits the default provider's model.
  screen.getByText(/Runs on Fixture\. Leave blank to use limited-model\./);

  // The tagged model's own metadata limits reasoning.
  await user.click(screen.getByRole("combobox", { name: "Reasoning" }));
  await screen.findByRole("option", { name: "high (unsupported by fixture)" });
  await user.keyboard("{Escape}");
  await user.clear(model);
  await user.keyboard("{Escape}");
  await enterTask(user, "Check discovered metadata");
  await user.click(screen.getByRole("button", { name: "Start task" }));

  // The start skips the saved High, as the model can't run it.
  assert.equal(
    (await startedTask(panel.transport)).args.reasoning_effort,
    "default",
  );
});

test("runtime default model metadata blocks unsupported effort and permits native default reasoning", async (t) => {
  const panel = await setupDelegate(t, (transport) =>
    configureModelDefaults(transport, {}, [
      {
        value: "default",
        displayName: "Runtime default",
        description: "",
        supportsEffort: false,
      },
    ]),
  );

  const { user } = panel;

  await screen.findByRole("dialog");
  await enterTask(user, "Check native default metadata");
  assert.equal(screen.getByLabelText<HTMLInputElement>("Model").value, "");
  await selectOption(user, "Reasoning", "high (unsupported by claude)");

  const args = await startAfterChoosingEffort(
    panel,
    /Choose a reasoning option supported by claude model default/,
    "Default",
  );

  assert.equal(args.model, "");
  assert.equal(args.reasoning_effort, "default");
});

test("unknown model metadata keeps generic reasoning choices and accepts custom model IDs", async (t) => {
  const { transport, user } = await setupDelegate(t, (transport) =>
    configureModelDefaults(transport, {}, [
      {
        value: "no-effort",
        displayName: "No effort",
        description: "",
        supportsEffort: false,
      },
    ]),
  );

  await screen.findByRole("dialog");
  await enterTask(user, "Use custom model ID");
  await pasteText(user, screen.getByLabelText("Model"), "custom-model");
  assert.ok(screen.getByText(/Reasoning support for this model is unknown/));
  await selectOption(user, "Reasoning", "high");
  await user.click(screen.getByRole("button", { name: "Start task" }));

  const call = await startedTask(transport);

  assert.equal(call.args.model, "custom-model");
  assert.equal(call.args.reasoning_effort, "high");
});

test("model selection retains unsupported effort on Claude and blocks submission until corrected", async (t) => {
  const panel = await setupDelegate(t);
  const { user } = panel;
  await screen.findByRole("dialog");
  await enterTask(user, "Investigate effort selection");
  const model = screen.getByLabelText("Model");
  await pasteText(user, model, "fixture:fixture-model");
  await selectOption(user, "Reasoning", "none");
  // Clearing the model returns the task to the profile's provider.
  await user.clear(model);

  assert.match(
    screen.getByRole("combobox", { name: "Reasoning" }).textContent ?? "",
    /none \(unsupported by claude\)/,
  );

  const args = await startAfterChoosingEffort(
    panel,
    /Choose a reasoning option supported by claude/,
    "high",
  );

  assert.equal(args.reasoning_effort, "high");
});

test("model selection updates role and provider defaults while preserving explicit drafts", async (t) => {
  const { transport, user } = await setupDelegate(t, (transport) =>
    configureModelDefaults(transport, {
      "models.providers.fixture.model": "fixture-model",
      "models.providers.fixture.reasoning_effort": "low",
      "models.providers.claude.model": "claude-model",
      "models.providers.claude.reasoning_effort": "medium",
      "models.profiles.reviewer.model": "review-model",
      "models.profiles.reviewer.reasoning_effort": "max",
    }),
  );

  await screen.findByRole("dialog");
  const field = screen.getByLabelText<HTMLInputElement>("Model");
  assert.equal(field.placeholder, "review-model");

  assert.match(
    screen.getByRole("combobox", { name: "Reasoning" }).textContent ?? "",
    /Default \(max\)/,
  );

  await pasteText(user, field, "explicit-model");
  await selectOption(user, "Profile", "Researcher");
  assert.equal(field.placeholder, "claude-model");
  assert.equal(field.value, "explicit-model");

  assert.match(
    screen.getByRole("combobox", { name: "Reasoning" }).textContent ?? "",
    /Default \(medium\)/,
  );

  // A model tagged with another provider moves the task there.
  await user.clear(field);
  await pasteText(user, field, "fixture:explicit-model");
  screen.getByText(/Runs on Fixture/);

  assert.match(
    screen.getByRole("combobox", { name: "Reasoning" }).textContent ?? "",
    /Default \(low\)/,
  );

  await selectOption(user, "Reasoning", "high");
  await selectOption(user, "Profile", "Reviewer");
  assert.equal(field.placeholder, "review-model");
  assert.equal(field.value, "fixture:explicit-model");

  assert.equal(
    screen.getByRole("combobox", { name: "Reasoning" }).textContent,
    "high",
  );

  await enterTask(user, "Preserve explicit selections");
  await user.click(screen.getByRole("button", { name: "Start task" }));

  const call = await startedTask(transport);

  assert.equal(call.args.provider, "fixture");
  assert.equal(call.args.model, "explicit-model");
  assert.equal(call.args.reasoning_effort, "high");
});

test("Start waits for the project's workers, which say whether the model's provider is enabled", async (t) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));

  const panel = await setupDelegate(t, (transport) => {
    configureModelDefaults(transport, {
      "models.profiles.reviewer.model": "fixture:fixture-model",
    });

    // The project's read waits until the test releases it.
    const { tool } = transport;

    transport.tool = async <T>(
      name: string,
      args: Record<string, unknown> = {},
    ) => {
      if (name === "list_workers" && args.repository) await held;

      return tool.call(transport, name, args) as Promise<T>;
    };
  });

  await screen.findByRole("dialog");
  await enterTask(panel.user, "Wait for the project's workers");

  const start = screen.getByRole<HTMLButtonElement>("button", {
    name: "Start task",
  });

  assert.equal(start.disabled, true);

  // Once they load, the blank model runs on the provider of the profile's.
  release();
  await waitFor(() => assert.equal(start.disabled, false));
  await panel.user.click(start);
  const { args } = await startedTask(panel.transport);
  assert.equal(args.provider, "fixture");
  assert.equal(args.model, "");
});
