import {
  execFile,
  execFileSync,
  spawn,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import { once } from "node:events";
import {
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { json } from "node:stream/consumers";
import { promisify } from "node:util";

import type { ProjectEdits } from "../../panel/host/host-helpers.ts";

export type FixtureCall = {
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  edits?: ProjectEdits;
  error?: string;
};

export type Session = {
  plugin: string;
  log: FixtureCall[];
  start: (command: string, args: string[]) => ChildProcessWithoutNullStreams;
};

export const cli = process.env.SUBAGENT_PLATFORM_CLAUDE_PATH || "claude";

/** Build just the other revision's mod. Both sides use this checkout's fixture server. */
export function baseBundle(dir: string) {
  execFileSync(process.execPath, [resolve("scripts/build-mod.mjs")], {
    cwd: dir,
  });

  return join(dir, "dist/mod.js");
}

/** Only offer files from the disposable project, never paths from the host settings. */
async function pickerFiles(cwd: string, preset: unknown) {
  if (preset === undefined || preset === "native") return;
  if (preset === "cancel") return [];

  const brief = join(cwd, "rollout.md");

  await writeFile(
    brief,
    "# Rollout plan\n\nCheck sign-in before enabling the new flow.",
  );

  if (preset === "single") return [brief];
  if (preset === "partial") return [brief, join(cwd, "missing.md")];
  if (preset !== "multiple") throw new Error("Unknown filePicker preset.");

  const image = "rollout-plan.png";
  const path = join(cwd, image);

  await copyFile(
    join(import.meta.dirname, "../../panel/scenarios/attachment-files", image),
    path,
  );

  return [brief, path];
}

/** Run only the fixture plugin. A request for a model is a capture error. */
export async function withSession<T>(
  theme: string,
  bundle: string | undefined,
  capture: (session: Session) => Promise<T>,
  fixtures: { host?: Record<string, unknown>; task?: string } = {},
  preview?: {
    time?: () => { elapsed: number; epoch: number };
    closed: Promise<void>;
    onCall: (call: FixtureCall) => void;
  },
) {
  const home = await mkdtemp(join(await realpath(tmpdir()), "mod-capture-"));
  const cwd = join(home, "project");
  const plugin = join(home, "plugin");
  const config = join(home, ".claude");
  const calls = { model: false };

  const log: FixtureCall[] = [];
  const endpoint = "/" + crypto.randomUUID();

  const mock = createServer((req, res) => {
    if (req.method === "GET" && req.url === endpoint && preview?.time) {
      res.end(JSON.stringify(preview.time()));

      return;
    }

    if (req.method === "POST" && req.url === endpoint) {
      void json(req)
        .then((value) => {
          const call = value as FixtureCall;
          if (preview) preview.onCall(call);
          else log.push(call);
          res.writeHead(204).end();
        })
        .catch(() => res.writeHead(400).end());

      return;
    }

    if (req.url?.includes("/messages")) calls.model = true;
    res.writeHead(400).end();
  });

  let child: ChildProcessWithoutNullStreams | undefined;

  try {
    await promisify(execFile)(process.execPath, [
      "scripts/dev-mod.mjs",
      "--capture",
      plugin,
      ...(bundle ? [bundle] : []),
    ]);

    await mkdir(cwd);
    await mkdir(config);

    await writeFile(
      join(config, ".claude.json"),
      JSON.stringify({
        hasCompletedOnboarding: true,
        theme,
        projects: {
          [cwd]: {
            hasTrustDialogAccepted: true,
            hasCompletedProjectOnboarding: true,
            projectOnboardingSeenCount: 5,
          },
        },
        customApiKeyResponses: { approved: ["fixture"] },
      }),
    );

    mock.listen(0, "127.0.0.1");
    await once(mock, "listening");
    const addr = mock.address();

    if (!addr || typeof addr === "string") {
      throw new Error("No fixture endpoint");
    }

    const origin = `http://127.0.0.1:${addr.port}`;

    const env = {
      MOD_CAPTURE: JSON.stringify({
        ...fixtures,
        files: await pickerFiles(cwd, fixtures.host?.filePicker),
        log: origin + endpoint,
        clock: !!preview?.time,
      }),
      PATH: process.env.PATH,
      HOME: home,
      // The fixture server can exit before it removes its own temporary files.
      TMPDIR: home,
      TEMP: home,
      TMP: home,
      CLAUDE_CONFIG_DIR: config,
      ANTHROPIC_API_KEY: "fixture",
      ANTHROPIC_BASE_URL: origin,
      CLAUDE_CODE_ENTRYPOINT: "subagent-platform",
      CLAUDE_CODE_ENABLE_MODS: "1",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      CLAUDE_CODE_DISABLE_CLAUDE_AI_MCP: "1",
      DISABLE_AUTOUPDATER: "1",
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
      TZ: "UTC",
      LANG: "en_US.UTF-8",
    };

    const running = capture({
      plugin,
      log,
      start(command, args) {
        child = spawn(command, args, {
          cwd,
          env,
          timeout: preview ? undefined : 120000,
        });

        child.on("error", (err) => child?.stdout.destroy(err));
        child.stderr.resume();

        return child;
      },
    });

    // The tab can close while the CLI is still starting.
    const result = await (preview
      ? Promise.race([running, preview.closed])
      : running);

    if (calls.model) {
      throw new Error("Unexpected model request from fixture");
    }

    return result;
  } finally {
    if (child?.pid && child.exitCode === null && !child.signalCode) {
      const exit = once(child, "exit");
      child.kill();
      const force = setTimeout(() => child?.kill("SIGKILL"), 2000);
      await exit;
      clearTimeout(force);
    }

    mock.close();
    mock.closeAllConnections();
    await rm(home, { recursive: true, force: true });
  }
}
