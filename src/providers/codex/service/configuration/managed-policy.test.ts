import { expect, it } from "vitest";

import { restrictedApprovals } from "../runtime/approval-policy.ts";
import { checkRequestedIntegrations } from "./integrations.ts";
import {
  managedApprovals,
  policySummary,
  scopedFeatures,
} from "./managed-policy.ts";

it("requires the task-owned profile and one-time approvals to fit the managed limits", () => {
  const state = {
    permissions: "delegated-fixture",
    model: "fixture",
    home: "/fixture",
    approvalPolicy: restrictedApprovals,
    approvalsReviewer: "user",
  };

  expect(managedApprovals({ allowedApprovalPolicies: ["never"] }, state)).toBe(
    "never",
  );

  expect(() =>
    managedApprovals({ allowedPermissionProfiles: { managed: true } }, state),
  ).toThrow(/scoped permission profile/);

  expect(() =>
    managedApprovals(
      { network: { dangerouslyAllowAllUnixSockets: true } },
      state,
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
    blocked: [{ value: "workspace-write" }],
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
