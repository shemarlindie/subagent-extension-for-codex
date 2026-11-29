import { expect, it } from "vitest";

import { checkRequestedIntegrations } from "./integrations.ts";
import {
  policySummary,
  resolvePreset,
  scopedFeatures,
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
  ).toThrow(/selected permission profile/);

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

  expect(() =>
    scopedFeatures(features, { featureRequirements: { future_tool: true } }),
  ).toThrow(/future_tool/);

  expect(
    policySummary({
      allowedSandboxModes: ["read-only"],
      models: { newThread: { model: "fixture", modelReasoningEffort: "low" } },
    }),
  ).toMatchObject({
    managed: true,
    blocked: [{ value: "ask" }, { value: "auto" }, { value: "full-access" }],
    default_model: { id: "fixture" },
    default_effort: "low",
  });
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
