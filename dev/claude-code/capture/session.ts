import {
  execFileSync,
  spawn,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export type Size = { width: number; height: number };

export type Session = {
  plugin: string;
  start: (command: string, args: string[]) => ChildProcessWithoutNullStreams;
};

export const cli = process.env.SUBAGENT_PLATFORM_CLAUDE_PATH || "claude";

/** Build just the other revision's mod. Both sides use this checkout's fixture server. */
export async function baseBundle(dir: string, commit: string) {
  const archive = join(dir, "source.tar");

  execFileSync("git", [
    "archive",
    "--output",
    archive,
    commit,
    "src",
    "assets",
    "tsconfig.mod.json",
    "tsconfig.panel.json",
  ]);

  execFileSync("tar", ["-xf", archive, "-C", dir]);

  execFileSync(process.execPath, [resolve("scripts/build-mod.mjs")], {
    cwd: dir,
  });

  return join(dir, "dist/mod.js");
}

/** Run only the fixture plugin. A request for a model is a capture error. */
export async function withSession<T>(
  theme: string,
  bundle: string | undefined,
  capture: (session: Session) => Promise<T>,
) {
  const home = await mkdtemp(join(await realpath(tmpdir()), "mod-capture-"));
  const cwd = join(home, "project");
  const plugin = join(home, "plugin");
  const config = join(home, ".claude");
  const calls = { model: false };

  const mock = createServer((req, res) => {
    if (req.url?.includes("/messages")) calls.model = true;
    res.writeHead(400).end();
  });

  let child: ChildProcessWithoutNullStreams | undefined;

  try {
    execFileSync(process.execPath, [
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

    const env = {
      PATH: process.env.PATH,
      HOME: home,
      CLAUDE_CONFIG_DIR: config,
      ANTHROPIC_API_KEY: "fixture",
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${addr.port}`,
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

    const result = await capture({
      plugin,
      start(command, args) {
        child = spawn(command, args, { cwd, env, timeout: 20000 });
        child.on("error", (err) => child?.stdout.destroy(err));
        child.stderr.resume();

        return child;
      },
    });

    if (calls.model) throw new Error("Unexpected model request from fixture");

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
