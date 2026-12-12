import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { describe, test, type TestContext } from "vitest";

import { isServiceVariable } from "../../../src/core/service/platform/service/environment.ts";
import {
  challengeHeader,
  healthProof,
} from "../../../src/core/service/platform/service/health-proof.ts";
import { waitForListening } from "../../support/helpers.ts";

const exec = promisify(execFile);
let codex = process.env.CODEX_BIN;

if (!codex && process.platform !== "win32") {
  try {
    codex = execFileSync("which", ["codex"]).toString().trim();
  } catch {}
}

let claude: string | undefined;

if (process.platform !== "win32") {
  try {
    claude = execFileSync("which", ["claude"]).toString().trim();
  } catch {}
}

// Exercise the real packaging and CLI with a tiny build and isolated state.
async function fixture(t: TestContext) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "dev-plugin-")));
  t.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const checkout = join(root, "checkout");
  const data = join(root, "data");
  const codexHome = join(root, "codex-home");
  const claudeConfig = join(root, "claude-config");

  for (const directory of [data, codexHome, claudeConfig]) {
    await mkdir(directory);
  }

  for (const file of [
    "scripts/dev-plugin.mjs",
    "scripts/dev-plugin-service.mjs",
    "scripts/assemble-release.mjs",
    ".agents/plugins/marketplace.json",
    "plugins/codex/package.json",
    "plugins/codex/plugin.json",
    "plugins/claude-code/package.json",
    "plugins/claude-code/hooks/hooks.json",
    "plugins/claude-code/.mcp.json",
    "plugins/claude-code/.claude-plugin/plugin.json",
    "README.md",
    "LICENSE",
    "src/core/service/platform/service/environment.ts",
    "src/core/service/platform/service/health-proof.ts",
  ]) {
    const target = join(checkout, file);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(file, target);
  }

  for (const directory of ["migrations", "assets", "skills"]) {
    await mkdir(join(checkout, directory));
  }

  const { name, version } = JSON.parse(await readFile("package.json", "utf8"));

  await writeFile(
    join(checkout, "package.json"),
    JSON.stringify({
      name,
      version,
      type: "module",
      scripts: { build: "node build.mjs" },
    }),
  );

  await writeFile(
    join(checkout, "build.mjs"),
    `import { mkdirSync, rmSync, writeFileSync } from "node:fs";
if (process.env.BUILD_FAIL) process.exit(1);
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
for (const file of ["main.js", "stdio.js", "claude-code-stdio.js", "mod-bridge.js", "mod.js", "app.html", process.env.BUILD_ID]) {
  writeFileSync("dist/" + file, "");
}
`,
  );

  const env: NodeJS.ProcessEnv = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !isServiceVariable(key)),
    ),
    CODEX_HOME: codexHome,
    CODEX_BIN: codex,
    CLAUDE_CONFIG_DIR: claudeConfig,
    SUBAGENT_PLATFORM_DATA: data,
  };

  return {
    data,
    run: (args: string, extra: Record<string, string> = {}) =>
      exec(process.execPath, ["scripts/dev-plugin.mjs", ...args.split(" ")], {
        cwd: checkout,
        env: { ...env, ...extra },
      }),
    codex: (...args: string[]) => exec(codex ?? "codex", args, { env }),
    claude: (...args: string[]) => exec(claude ?? "claude", args, { env }),
    installed: () =>
      readdir(
        join(codexHome, "plugins/cache/shemarlindie", name, version, "dist"),
      ),
  };
}

describe.skipIf(!codex || process.platform === "win32")(
  "dev plugin script",
  () => {
    test("updates a same-version build and uninstalls repeatedly", async (t) => {
      const { run, installed, codex } = await fixture(t);
      await run("install", { BUILD_ID: "old" });
      await run("update", { BUILD_ID: "new" });
      const files = await installed();
      assert.ok(files.includes("new"));
      assert.ok(!files.includes("old"));

      await run("uninstall");
      await run("uninstall");
      await assert.rejects(installed());
      const { stdout } = await codex("plugin", "marketplace", "list", "--json");
      assert.deepEqual(JSON.parse(stdout).marketplaces, []);
    });

    test("a failed build preserves the installation", async (t) => {
      const { run, installed } = await fixture(t);
      await run("install", { BUILD_ID: "old" });
      await assert.rejects(run("update", { BUILD_FAIL: "1" }));
      assert.ok((await installed()).includes("old"));
    });

    test("requires consent to stop a plugin service and leaves development services alone", async (t) => {
      const { data, run } = await fixture(t);
      const token = "dev-plugin-test-token-not-a-real-credential";
      let launcher = "stdio";
      let drains = 0;

      const server = createServer((req, res) => {
        res.setHeader("Content-Type", "application/json");

        if (req.url === "/health") {
          res.end(
            JSON.stringify({
              service: "subagent-extension-for-codex",
              status: "ok",
              launcher,
              proof: healthProof(token, String(req.headers[challengeHeader])),
            }),
          );
        } else if (req.method === "POST" && req.url === "/api/service/drain") {
          assert.equal(req.headers.authorization, "Bearer " + token);
          drains++;

          res
            .writeHead(202)
            .end(JSON.stringify({ status: "draining", running: 0 }));
        } else {
          res.writeHead(404).end();
        }
      });

      await waitForListening(server.listen(0, "127.0.0.1"));

      t.onTestFinished(
        () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      );

      const origin =
        "http://127.0.0.1:" + (server.address() as AddressInfo).port;

      await writeFile(
        join(data, "service.json"),
        JSON.stringify({
          origin,
          pid: process.pid,
          startedAt: "fixture",
        }),
      );

      await writeFile(join(data, "admin-token"), token);

      await run("uninstall");
      assert.equal(drains, 0);
      await run("uninstall --stop-service");
      assert.equal(drains, 1);

      launcher = "foreground";

      await assert.rejects(
        run("uninstall --stop-service"),
        /wasn't started by the plugin/,
      );

      assert.equal(drains, 1);
    });
  },
);

describe.skipIf(!claude || process.platform === "win32")(
  "dev plugin script in Claude Code",
  () => {
    test("updates a same-version build and uninstalls repeatedly", async (t) => {
      const { run, claude } = await fixture(t);
      const id = "subagent-platform@shemarlindie";

      const installed = async () =>
        (
          JSON.parse((await claude("plugin", "list", "--json")).stdout) as {
            id: string;
            readFromFolder?: string;
            installPath: string;
          }[]
        ).find((plugin) => plugin.id === id);

      const host = "--host claude-code";
      await run(`install ${host}`, { BUILD_ID: "old" });
      await run(`update ${host}`, { BUILD_ID: "new" });

      const plugin = await installed();
      assert.ok(plugin);

      // Claude Code reads a local marketplace's plugin from its folder.
      const files = await readdir(
        join(plugin.readFromFolder ?? plugin.installPath, "dist"),
      );

      assert.ok(files.includes("new"));
      assert.ok(!files.includes("old"));

      await run(`uninstall ${host}`);
      await run(`uninstall ${host}`);
      assert.equal(await installed(), undefined);
    });
  },
);
