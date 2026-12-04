import assert from "node:assert/strict";

import { test } from "vitest";

import type { Worker } from "../../app/state/types.ts";
import {
  delegateInitialValues,
  delegateTarget,
  type DelegateFormDialog,
} from "./delegate-initial-values.ts";

const workers: Worker[] = [
  {
    provider: "claude",
    profiles: ["reviewer", "implementer"],
    capabilities: {},
  },
];

const scope = {
  workers,
  scopeKnown: true,
  repository: "/repo",
  revision: "main",
};

const loading: DelegateFormDialog = {
  kind: "delegate-loading",
  scope: 1,
  request: 1,
  statuses: {
    context: "ready",
    settings: "loading",
    projects: "ready",
    workers: "ready",
  },
};

test("settings-dependent values stay blank while settings load", () => {
  const values = delegateInitialValues({
    dialog: loading,
    scope,
    draft: { runtime: 12, cost: "not a number" },
  });

  assert.equal(values.repository, "/repo");
  assert.equal(values.revision, "");
  assert.equal(values.workspace_strategy, "");
  assert.equal(values.profile, "");
  assert.equal(values.runtimeMode, "");
  assert.equal(values.costMode, "");
  assert.equal(values.reasoning_effort, "");
  // A saved draft's amounts show until settings supply theirs.
  assert.equal(values.runtime, 12);
  assert.equal(values.cost, "");
});

test("a loading dialog targets the panel scope only once it is known", () => {
  assert.deepEqual(delegateTarget(loading, scope), {
    repository: "/repo",
    revision: "main",
  });

  assert.deepEqual(delegateTarget(loading, { ...scope, scopeKnown: false }), {
    repository: undefined,
    revision: "HEAD",
  });
});
