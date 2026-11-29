import { expect, it } from "vitest";

import { settingsSections } from "../../../../core/shared/settings/settings-document.ts";
import { checkRequestedIntegrations } from "./integrations.ts";
import { scopedFeatures } from "./managed-features.ts";
import {
  policySummary,
  requirements,
  resolvePreset,
} from "./managed-policy.ts";

it("requires the task-owned profile and one-time approvals to fit the managed limits", () => {
  expect(resolvePreset(null, "auto", "task")).toMatchObject({
    approvalPolicy: "on-request",
    approvalsReviewer: "auto_review",
    permissions: "task",
  });

  expect(resolvePreset(null, "full-access", "task")).toMatchObject({
    approvalPolicy: "never",
    permissions: ":danger-full-access",
  });

  expect(() =>
    resolvePreset({ allowedApprovalPolicies: ["never"] }, "ask", "task"),
  ).toThrow(/on-request approval policy/);

  expect(() =>
    resolvePreset(
      { allowedPermissionProfiles: { managed: true } },
      "ask",
      "task",
    ),
  ).toThrow(/permission profile/);

  expect(() =>
    resolvePreset(
      { network: { dangerouslyAllowAllUnixSockets: true } },
      "ask",
      "task",
    ),
  ).toThrow(/socket/);

  const features = [
    { name: "code_mode_host", stage: "stable" },
    { name: "future_tool", stage: "beta" },
  ];

  expect(scopedFeatures(features, null)).toMatchObject({
    code_mode_host: true,
    future_tool: false,
    connectors: false,
    collab: false,
    codex_hooks: false,
  });

  expect(() => scopedFeatures(features, { future_tool: true })).toThrow(
    /future_tool/,
  );

  const managed = requirements.parse({
    requirements: {
      allowedSandboxModes: ["read-only"],
      additionalDeveloperInstructions: "private instruction text",
      network: { allowUnixSockets: ["/private/socket"] },
      autoReview: {
        requiredOnModels: ["model-a"],
        ignoreRules: ["provider/model-b"],
      },
      featureRequirements: { future_tool: true, apps: false },
      models: { newThread: { model: "fixture", modelReasoningEffort: "low" } },
    },
  }).requirements;

  const summary = policySummary(managed, features);

  expect(summary).toMatchObject({
    managed: true,
    blocked: [
      { value: "ask", reason: expect.stringContaining("workspace-write") },
      { value: "auto" },
      { value: "full-access" },
    ],
    default_model: { id: "fixture" },
    default_effort: "low",
    notes: expect.arrayContaining([
      { label: "Automatic review", detail: expect.stringContaining("model-a") },
      {
        label: "Automatic review rules",
        detail: expect.stringContaining("provider/model-b"),
      },
      { label: "Instructions", detail: expect.any(String) },
      {
        label: "Saved workspace access",
        detail: expect.stringContaining("saved"),
      },
      { label: "Required features", detail: "future_tool" },
      { label: "Disabled features", detail: "apps" },
      {
        label: "Worker availability",
        detail: expect.stringContaining("future_tool conflicts"),
      },
      {
        label: "Network",
        detail: expect.stringContaining("prevents sandboxed workers"),
      },
    ]),
  });

  expect(JSON.stringify(summary)).not.toContain("private");
});

it("explains what happens to the selected Codex permission profile", () => {
  const policy = policySummary({ allowedSandboxModes: ["read-only"] });

  function warning(permission_profile: string) {
    const sections = settingsSections({
      values: { providers: { codex: { permission_profile } } },
      providers: ["codex"],
      catalogs: [{ provider: "codex", policy }],
    });

    const row = sections
      .flatMap(({ rows }) => rows)
      .find(
        (row) =>
          row.kind === "select" &&
          row.path === "providers.codex.permission_profile",
      );

    if (row?.kind !== "select") {
      throw new Error("Missing Codex permission profile");
    }

    return row.warning;
  }

  expect(warning("ask")).toMatch(/limits this setting to read only/i);

  expect(warning("full-access")).toMatch(
    /danger-full-access.*fail before the worker runs/i,
  );

  expect(warning("read-only")).toBeUndefined();
});

it("checks explicit integration requests beneath the worker launch flags", () => {
  const layer = (type: string, connectors: boolean) => ({
    name: { type },
    config: { features: { connectors } },
  });

  const user = layer("user", true);
  const flags = layer("sessionFlags", false);

  const project = {
    name: { type: "project" },
    config: { features: { apps: false } },
  };

  expect(() => checkRequestedIntegrations([flags, project, user])).toThrow(
    /turn off user integrations/,
  );

  expect(() =>
    checkRequestedIntegrations([flags, layer("project", false), user]),
  ).not.toThrow();

  expect(() =>
    checkRequestedIntegrations([{ ...user, disabledReason: "untrusted" }]),
  ).not.toThrow();
});
