// Install/update this checkout's plugin in a host, or uninstall it:
//   npm run dev:plugin -- install|update|uninstall [--host codex|claude-code] [--stop-service]
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { offerDrain } from "./dev-plugin-service.mjs";

const usage =
  "Usage: npm run dev:plugin -- install|update|uninstall [--host codex|claude-code] [--stop-service]";

let parsed;

try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      host: { type: "string", default: "codex" },
      "stop-service": { type: "boolean", default: false },
    },
  });
} catch {
  console.error(usage);
  process.exit(1);
}

const {
  positionals: [operation, ...extra],
  values: { host, "stop-service": stopRequested },
} = parsed;

if (
  !["install", "update", "uninstall"].includes(operation) ||
  extra.length ||
  !["codex", "claude-code"].includes(host)
) {
  console.error(usage);
  process.exit(1);
}

const marketplace = JSON.parse(
  readFileSync(".agents/plugins/marketplace.json", "utf8"),
).name;

const release = resolve("release", host);

// Under npm, its own script runs through this Node, as in prepare-release.mjs.
const npmCli = process.env.npm_execpath;
const npm = npmCli?.endsWith(".js") ? [process.execPath, npmCli] : ["npm"];

function run(command, args) {
  const { status, error } = spawnSync(command, args, { stdio: "inherit" });

  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

/** Runs a removal. Only the error `absent` recognizes, for nothing to remove, is harmless. */
function remove(command, args, absent) {
  const { status, error, stderr } = spawnSync(command, args, {
    stdio: ["inherit", "inherit", "pipe"],
    encoding: "utf8",
  });

  if (error) throw error;

  if (status !== 0 && !(status === 1 && absent(stderr))) {
    process.stderr.write(stderr);
    process.exit(status ?? 1);
  }
}

/** Each host's CLI steps and messages. */
const hosts = {
  codex() {
    const { name } = JSON.parse(
      readFileSync("plugins/codex/package.json", "utf8"),
    );

    const plugin = `${name}@${marketplace}`;
    const codex = process.env.CODEX_BIN || "codex";

    return {
      plugin,
      // Don't list first: Codex's list command fails when a local source is missing.
      uninstall() {
        run(codex, ["plugin", "remove", plugin]);

        // Codex can print warnings before the error, such as for a CODEX_HOME
        // under /tmp on Linux.
        remove(
          codex,
          ["plugin", "marketplace", "remove", marketplace],
          (stderr) =>
            stderr.trim().split("\n").at(-1) ===
            `Error: marketplace \`${marketplace}\` is not configured or installed`,
        );
      },
      install() {
        run(codex, ["plugin", "marketplace", "add", release]);
        run(codex, ["plugin", "add", plugin]);
      },
      uninstalled: `To return to the published plugin:
  codex plugin marketplace add shemarlindie/subagent-extension-for-codex
  codex plugin add ${plugin}`,
      installed:
        "Reopen the panel and restart Codex for the new proxy and skills.",
    };
  },
  "claude-code"() {
    const { name } = JSON.parse(
      readFileSync("plugins/claude-code/.claude-plugin/plugin.json", "utf8"),
    );

    const plugin = `${name}@${marketplace}`;

    return {
      plugin,
      uninstall() {
        remove("claude", ["plugin", "uninstall", plugin], (stderr) =>
          stderr.includes(`Plugin "${plugin}" not found in installed plugins`),
        );

        remove(
          "claude",
          ["plugin", "marketplace", "remove", marketplace],
          (stderr) => stderr.includes(`Marketplace '${marketplace}' not found`),
        );
      },
      install() {
        run("claude", ["plugin", "marketplace", "add", release]);
        run("claude", ["plugin", "install", plugin]);
      },
      uninstalled: "",
      installed:
        "Restart your Claude Code sessions, then enter /delegated-work.",
    };
  },
};

const target = hosts[host]();
const removing = operation === "uninstall";

// Build before removing anything, so a failed build preserves the installation.
if (!removing) {
  run(npm[0], [...npm.slice(1), "run", "build"]);
  run(process.execPath, ["scripts/assemble-release.mjs", "--host", host]);
}

// Reset the source too, allowing a switch from the published marketplace.
target.uninstall();

if (removing) {
  console.log(
    `Uninstalled ${target.plugin}. Task data is kept.\n${target.uninstalled}`.trim(),
  );
} else {
  target.install();

  console.log(`Installed ${target.plugin} from release/${host}.
${target.installed}
Same-version backend changes need the running service to stop first.`);
}

if (
  !(await offerDrain(
    removing
      ? "Also stop the running service?"
      : "Restart the running service for the new build?",
    stopRequested,
  ))
) {
  console.error(
    `${target.plugin} is ${removing ? "uninstalled" : "installed"}, but the service wasn't drained.`,
  );

  process.exit(1);
}
