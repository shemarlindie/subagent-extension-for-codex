import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { extractPackage } from "../tests/support/packed-package.ts";
import { freePort, serviceEnv, stopService } from "../tests/support/service.ts";
import {
  call,
  checkPackage,
  connect,
  exec,
  panel,
  project,
} from "./live-codex-package.mjs";
import {
  children,
  command,
  crash,
  folder,
  model,
  reads,
} from "./live-codex-scenarios.mjs";
import { stopRemainingServers } from "./live-codex-servers.mjs";

const shared = { command, folder, children, crash };
const scenarios = { ...shared, reads };
const selected = process.argv.slice(2);

assert.equal(
  process.env.SUBAGENT_PLATFORM_LIVE_VERIFY,
  "1",
  "Set SUBAGENT_PLATFORM_LIVE_VERIFY=1 to run signed-in qualification.",
);

for (const name of selected) {
  assert.ok(Object.hasOwn(scenarios, name), "Unknown scenario: " + name);
}

const root = await realpath(
  await mkdtemp(join(tmpdir(), "codex-qualification-")),
);

const service = { data: join(root, "data"), port: await freePort() };
let client;
const failures = [];

try {
  const { pkg } = await extractPackage(root);
  const repository = await project(root, true);
  const plain = await project(root, false);

  for (const dir of [repository, plain]) {
    await exec(
      process.execPath,
      [join(pkg, "dist/projects-cli.js"), "register", dir],
      { env: serviceEnv(service), cwd: root },
    );
  }

  client = await connect(pkg, service, root);
  const workers = await call(client, "list_workers", { catalog: "omit" });

  const build = await checkPackage(pkg, service);

  await panel(service, "app_update_settings", {
    set: {
      providers: { codex: { integrations: false, project_config: false } },
    },
  });

  const codex = workers.find((worker) => worker.provider === "codex");
  assert.ok(codex, "The packaged service must offer Codex");
  const { readiness } = codex;
  assert.ok(readiness.ready, readiness.message);
  const version = readiness.details.version;
  console.log("Candidate:", readiness.details.executable, version);

  for (const scenario of selected.length
    ? selected
    : Object.keys(process.platform === "linux" ? scenarios : shared)) {
    const record = {
      scenario,
      platform: process.platform,
      arch: process.arch,
      cli: version,
      plugin: build.version,
      commit: build.commit ?? null,
      built_at: build.built_at,
      dirty: build.dirty ?? null,
      requested_model: model,
      requested_effort: "low",
    };

    try {
      await scenarios[scenario]({ client, service, repository, folder: plain });
      console.log(JSON.stringify({ ...record, outcome: "passed" }));
    } catch (error) {
      console.error(
        JSON.stringify({
          ...record,
          outcome: "failed",
          message: error.message,
        }),
      );

      throw error;
    }
  }
} catch (error) {
  failures.push(error);
}

// Attempt every cleanup step in order so a failing client or service cannot
// strand a detached worker. Preserve service data if cleanup fails.
const cleanupFailures = [];

for (const cleanup of [
  () => client?.close(),
  () =>
    stopService(service).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    }),
  () => stopRemainingServers(service),
]) {
  try {
    await cleanup();
  } catch (error) {
    cleanupFailures.push(error);
  }
}

if (!cleanupFailures.length) {
  await rm(root, { recursive: true, force: true }).catch((error) =>
    cleanupFailures.push(error),
  );
}

if (cleanupFailures.length) {
  throw new AggregateError(
    [...failures, ...cleanupFailures],
    "Qualification cleanup failed. Inspect " + root,
  );
}

if (failures.length) throw failures[0];
