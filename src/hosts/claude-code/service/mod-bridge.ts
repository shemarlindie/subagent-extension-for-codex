import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

import { connectService } from "../../../core/service/platform/service/launcher.ts";
import {
  hostDirectoryHeaders,
  serviceTimeout,
} from "../../../core/service/platform/service/proxy-call.ts";
import {
  holdPresence,
  serviceClient,
} from "../../../core/service/platform/service/service-client.ts";
import { claudeCodeHost } from "./host.ts";

/** One tool call from the mod, as a line of JSON on stdin. */
type BridgeRequest = {
  id: number;
  name: string;
  args: Record<string, unknown>;
  /** The session's working directory. */
  directory?: string;
};

/**
 * Connects the Claude Code mod to the service. The mod has no network access
 * of its own, so it runs this process and exchanges JSON lines with it. The
 * service token stays here.
 */
const service = serviceClient(async () => {
  const connection = await connectService();
  holdPresence(connection);

  return connection;
});

service.connect().catch(() => {});

const reply = (message: Record<string, unknown>) =>
  process.stdout.write(`${JSON.stringify(message)}\n`);

async function answer({ id, name, args, directory }: BridgeRequest) {
  const started = Date.now();

  try {
    // Only the mod can write to this process, so its user tools keep the
    // user's authority.
    const route = name.startsWith("app_") ? "user-tools" : "tools";

    const response = await service.post(`${route}/${name}`, args, {
      timeout: serviceTimeout(name, args),
      headers: {
        ...hostDirectoryHeaders(directory && pathToFileURL(directory).href),
        "X-Host": claudeCodeHost.id,
      },
    });

    const body = await response.json();

    reply(
      response.ok
        ? { id, result: body.result }
        : {
            id,
            error: body.error ?? "Service request failed",
            send_rejected: body.send_rejected === true,
          },
    );
  } catch (error) {
    reply({
      id,
      error: `Subagent extension service unavailable: ${String(error)}`,
    });

    // Arguments can hold user content, so log only the outcome.
    console.error(
      `Bridge call failed: ${name} after ${Date.now() - started} ms`,
    );
  }
}

const lines = createInterface({ input: process.stdin });

lines.on("line", (line) => void answer(JSON.parse(line) as BridgeRequest));

// The presence stream would otherwise keep this process running after the
// session that started it ends.
lines.on("close", () => process.exit(0));
