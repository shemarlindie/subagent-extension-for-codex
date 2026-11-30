import { expect, it } from "vitest";

import { settingsSections } from "../../../../core/shared/settings/settings-document.ts";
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
    { name: "multi_agent", stage: "stable" },
    { name: "future_tool", stage: "beta" },
    { name: "tool_call_mcp_elicitation", stage: "stable" },
  ];

  expect(scopedFeatures(features, null, false)).toMatchObject({
    code_mode_host: true,
    future_tool: false,
    connectors: false,
    collab: false,
    codex_hooks: false,
  });

  expect(() => scopedFeatures(features, { multi_agent: true }, false)).toThrow(
    /requires child agents/,
  );

  expect(
    scopedFeatures(features, { multi_agent: true }, false, true),
  ).toMatchObject({ multi_agent: true, collab: true });

  expect(() => scopedFeatures(features, { future_tool: true }, true)).toThrow(
    /future_tool/,
  );

  expect(() =>
    scopedFeatures(features, { tool_call_mcp_elicitation: false }, true),
  ).toThrow(/one-time MCP confirmations/);

  const managed = requirements.parse({
    requirements: {
      allowedSandboxModes: ["read-only"],
      allowedWebSearchModes: ["cached"],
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
      { label: "Allowed web search modes", detail: "cached" },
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

it("shows the managed child-agent value independently of the saved preference", () => {
  function childRow(
    subagents: boolean,
    featureRequirements: Record<string, boolean> = {},
    agentsEnabled?: boolean,
  ) {
    const policy = policySummary(
      { featureRequirements },
      undefined,
      agentsEnabled,
    );

    const sections = settingsSections({
      values: { providers: { codex: { subagents } } },
      providers: ["codex"],
      catalogs: [{ provider: "codex", policy }],
    });

    const row = sections
      .flatMap(({ rows }) => rows)
      .find(
        (row) =>
          row.kind === "switch" && row.path === "providers.codex.subagents",
      );

    if (row?.kind !== "switch") {
      throw new Error("Missing Allow subagents switch");
    }

    return row;
  }

  expect(childRow(false).lockedValue).toBeUndefined();

  expect(childRow(false, { collab: true })).toMatchObject({
    lockedValue: true,
    help: expect.arrayContaining([
      expect.stringContaining("Required by policy."),
      expect.stringContaining("delegate work"),
    ]),
  });

  expect(childRow(true, { multi_agent_v2: false })).toMatchObject({
    lockedValue: false,
    help: expect.arrayContaining([
      expect.stringContaining("Disabled by policy."),
    ]),
  });

  expect(childRow(false, { collab: true }, false)).toMatchObject({
    lockedValue: true,
    warning: expect.stringContaining("override it in a project"),
  });

  const conflicting = { multi_agent: true, multi_agent_v2: false };
  const { lockedValue, warning: conflict } = childRow(true, conflicting);
  expect(lockedValue).toBe(false);
  expect(conflict).toMatch(/administrator/i);
  expect(() => scopedFeatures([], conflicting, false, true)).toThrow(conflict);

  expect(
    policySummary({ featureRequirements: conflicting }, [])?.notes,
  ).not.toContainEqual({
    label: "Worker availability",
    detail: conflict,
  });
});
