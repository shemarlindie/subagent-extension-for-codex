// @vitest-environment jsdom
import assert from "node:assert/strict";

import { cleanup, render, waitFor } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { expect, test } from "vitest";

import type { Worker } from "../../providers/types.ts";
import type { DelegateValues } from "../delegate-values.ts";
import { providerOptionDefaults } from "../provider-defaults.ts";
import { ApprovalField } from "./approval-field.tsx";
import { BudgetFields } from "./budget-fields.tsx";

function ProviderFields({ worker }: { worker: Worker }) {
  const form = useForm<DelegateValues>({
    defaultValues: {
      permission_mode: "inherit",
      approval_decider: "user",
      costMode: "limited",
      runtimeMode: "limited",
    },
  });

  return (
    <>
      <ApprovalField
        form={form}
        worker={{
          provider: worker.provider,
          profile: "reviewer",
          info: worker,
        }}
      />
      <BudgetFields form={form} provider={worker} />
    </>
  );
}

test("a blocked mode left in the form becomes the mode that would run", async (t) => {
  t.onTestFinished(cleanup);

  const worker: Worker = {
    provider: "claude",
    profiles: ["reviewer"],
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
  };

  let mode: string | undefined;

  function Form() {
    const form = useForm<DelegateValues>({
      defaultValues: {
        permission_mode: "auto",
        approval_decider: "user",
      },
    });

    mode = form.watch("permission_mode");

    return (
      <ApprovalField
        form={form}
        worker={{
          provider: worker.provider,
          profile: "reviewer",
          info: worker,
        }}
      />
    );
  }

  render(<Form />);

  await waitFor(() => assert.equal(mode, "default"));
});

test("a Codex Reviewer shows its required mode and any policy block", (t) => {
  t.onTestFinished(cleanup);
  const reason = "Managed policy disallows the read-only sandbox.";

  const view = render(
    <ProviderFields
      worker={{
        provider: "codex",
        profiles: ["reviewer"],
        capabilities: {},
        policy: {
          managed: true,
          blocked: [{ value: "read-only", reason }],
          notes: [],
        },
      }}
    />,
  );

  const field = view.getByRole("combobox", { name: "Permission mode" });

  assert.match(field.textContent ?? "", /Read only \(required by role\)/);
  assert.ok(field.matches(":disabled"));
  assert.ok(view.getByText(reason));
});

test("an unfamiliar worker supplies its native permissions and budget presentation", (t) => {
  t.onTestFinished(cleanup);

  const view = render(
    <ProviderFields
      worker={{
        provider: "new-built-in",
        profiles: ["reviewer"],
        capabilities: { cost_budget: true },
        metadata: {
          displayName: "New built-in",
          costBudgetHelp: "Costs are metered before each request.",
          nativePermissions: {
            permissionOption: "mode",
            permissionSetting: "providers.new_built_in.mode",
            approvalDeciderOption: "decider",
            options: [{ value: "inherit", label: "Runtime policy" }],
            help: "Use the provider's own native policy.",
            approvalDecider: true,
            approvalDeciderHelp:
              "Who answers this provider's permission requests.",
          },
        },
      }}
    />,
  );

  assert.match(view.container.textContent ?? "", /Runtime policy/);

  assert.match(
    view.container.textContent ?? "",
    /Use the provider's own native policy/,
  );

  assert.match(
    view.container.textContent ?? "",
    /Who answers this provider's permission requests/,
  );

  assert.match(
    view.container.textContent ?? "",
    /Costs are metered before each request/,
  );
});

test("Use extension setting names the mode a read-only profile runs", (t) => {
  t.onTestFinished(cleanup);

  function Form() {
    const form = useForm<DelegateValues>({
      defaultValues: { permission_mode: "inherit" },
    });

    return (
      <ApprovalField
        form={form}
        worker={{ provider: "claude", profile: "reviewer" }}
        defaults={{}}
      />
    );
  }

  const view = render(<Form />);

  assert.match(
    view.container.textContent ?? "",
    /Use extension setting \(Plan\)/,
  );
});

test("workers without native mode selection do not offer approval delegation", (t) => {
  t.onTestFinished(cleanup);

  const view = render(
    <ProviderFields
      worker={{
        provider: "new-built-in",
        profiles: ["reviewer"],
        capabilities: {},
        metadata: { displayName: "New built-in" },
      }}
    />,
  );

  expect(view.container.querySelector("#approval-decider")).toBeNull();

  assert.match(
    view.container.textContent ?? "",
    /This provider requires No cost limit/,
  );
});

test("provider option defaults read the provider's permission and sandbox settings and the shared decider", () => {
  const nativePermissions = {
    permissionOption: "mode",
    permissionSetting: "providers.new_built_in.mode",
    approvalDeciderOption: "decider",
    sandbox: {
      option: "sandbox",
      setting: "providers.new_built_in.sandbox",
      help: "Sandbox.",
    },
    options: [{ value: "locked", label: "Locked" }],
    help: "Provider permissions.",
    approvalDecider: true,
  };

  const settings = {
    providers: { new_built_in: { mode: "locked", sandbox: true } },
    approvals: { decider: "parent_agent" },
  };

  assert.deepEqual(
    providerOptionDefaults(
      {
        provider: "new-built-in",
        info: { metadata: { displayName: "New built-in", nativePermissions } },
      },
      settings,
    ),
    {
      permission_mode: "locked",
      sandbox: "on",
      approval_decider: "parent_agent",
    },
  );

  // Providers without approval delegation keep the user as decider, and
  // those without a sandbox leave it off.
  assert.deepEqual(
    providerOptionDefaults(
      {
        provider: "new-built-in",
        info: {
          metadata: {
            displayName: "New built-in",
            nativePermissions: {
              ...nativePermissions,
              approvalDecider: false,
              sandbox: undefined,
            },
          },
        },
      },
      settings,
    ),
    { permission_mode: "locked", sandbox: "off", approval_decider: "user" },
  );
});

test("known budget selections stay visible while workers finish loading", (t) => {
  t.onTestFinished(cleanup);

  function Fields() {
    const form = useForm<DelegateValues>({
      defaultValues: {
        workspace_strategy: "worktree",
        costMode: "limited",
        cost: 4,
        runtimeMode: "limited",
        runtime: 20,
      },
    });

    return <BudgetFields form={form} settingsReady workersReady={false} />;
  }

  const view = render(<Fields />);
  const costMode = view.getByRole("switch", { name: "Cost limit" });
  const cost = view.container.querySelector<HTMLInputElement>("#cost");

  assert.equal(costMode.getAttribute("aria-disabled"), "true");
  assert.equal(costMode.getAttribute("aria-busy"), null);
  assert.equal(costMode.getAttribute("aria-checked"), "true");
  assert.equal(cost?.disabled, true);
});
