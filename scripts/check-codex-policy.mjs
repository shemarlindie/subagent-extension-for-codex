// Qualify the pinned Linux CLI against a local system requirements file.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { minimum } from "../src/providers/codex/service/configuration/executable.ts";

const exec = promisify(execFile);
const docker = (...args) => exec("docker", args, { timeout: 30_000 });
const image = "codex-policy-probe:" + minimum;

const isolated = [
  "--pull=never",
  "--network=none",
  "--cap-drop=ALL",
  "--security-opt=no-new-privileges",
  "--user=65534:65534",
  "--tmpfs=/tmp",
  "--env=HOME=/tmp",
];

const fixture = fileURLToPath(
  new URL("./fixtures/codex-policy/requirements.toml", import.meta.url),
);

/** Read the native account and requirements before closing the stdio transport. */
async function readPolicy(container) {
  const proc = spawn("docker", ["start", "-ai", container], {
    stdio: ["pipe", "pipe", "inherit"],
    timeout: 30_000,
  });

  const exited = new Promise((resolve) => {
    proc.once("error", resolve);
    proc.once("close", resolve);
  });

  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  const send = (message) => proc.stdin.write(JSON.stringify(message) + "\n");

  async function request(id, method, params) {
    send({ id, method, params });

    for (;;) {
      const { value, done } = await lines.next();
      assert.ok(!done, "App-server exited during " + method);
      const message = JSON.parse(value);
      if (message.id !== id) continue;
      assert.ok(!message.error, JSON.stringify(message.error));

      return message.result;
    }
  }

  let policy;
  let exit;

  try {
    await request(1, "initialize", {
      clientInfo: { name: "qualification", version: "1" },
      capabilities: { experimentalApi: true },
    });

    send({ method: "initialized" });

    const { account } = await request(2, "account/read", {
      refreshToken: false,
    });

    assert.equal(account, null, "Expected a signed-out account");

    policy = (await request(3, "configRequirements/read", {})).requirements;
  } finally {
    proc.stdin.end();
    exit = await exited;
  }

  if (exit instanceof Error) throw exit;
  assert.equal(exit, 0, "Docker app-server failed to exit cleanly");

  return policy;
}

const version = await docker(
  "run",
  "--rm",
  ...isolated,
  image,
  "/bin/codex",
  "--version",
);

assert.equal(version.stdout.trim(), "codex-cli " + minimum);
console.log(version.stdout.trim());

for (const systemFile of [false, true]) {
  const { stdout } = await docker(
    "create",
    "-i",
    ...isolated,
    image,
    "/bin/codex",
    "app-server",
    "--stdio",
  );

  const id = stdout.trim();

  try {
    if (systemFile) {
      await docker("cp", fixture, id + ":/etc/codex/requirements.toml");
    }

    const policy = await readPolicy(id);

    if (systemFile) {
      assert.deepEqual(policy.allowedSandboxModes, ["read-only"]);
      assert.deepEqual(policy.allowedApprovalsReviewers, ["user"]);
      assert.equal(policy.featureRequirements.guardian_approval, false);
    } else {
      assert.equal(policy, null);
    }

    console.log(
      systemFile
        ? "System file passed: read-only, user, guardian_approval=false"
        : "Empty policy passed: null requirements",
    );
  } finally {
    await docker("rm", "-f", id);
  }
}
