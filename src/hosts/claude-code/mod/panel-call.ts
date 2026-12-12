import type { EngineInterface } from "claude-code";

import {
  unwrapToolReply,
  type ToolReply,
} from "../../../core/shared/panel/tool-reply.ts";

/** The plugin's MCP server, as Claude Code lists it. */
export const MCP_SERVER = "plugin:subagent-platform:subx";

const paneKey = { plugin: "subagent-platform", key: "paneKey" } as const;
let key: Promise<string> | undefined;

/** Session start and MCP startup can run concurrently. Both need the same key. */
function getKey($: Pick<EngineInterface, "state">) {
  key ??= loadKey($).catch((error: unknown) => {
    key = undefined;
    throw error;
  });

  return key;
}

/** Session state survives a mod reload without writing the key to the transcript. */
async function loadKey($: Pick<EngineInterface, "state">) {
  const { value } = await $.state.get(paneKey);
  if (value) return value;
  const fresh = crypto.randomUUID();
  await $.state.set(paneKey, fresh);

  return fresh;
}

/** A session switch can clear the host's state while the proxy stays alive. */
export async function restorePaneKey($: EngineInterface) {
  try {
    await $.state.set(paneKey, await getKey($));
  } catch {
    $.ui.log("Could not restore the pane key.", { to: "debug" });
  }
}

/** Only the verifier may reach the proxy and other child processes. */
export async function publishPaneVerifier($: EngineInterface) {
  try {
    const bytes = new TextEncoder().encode(await getKey($));
    // Claude Code's encoder type permits shared buffers, which digest rejects.
    const digest = await crypto.subtle.digest("SHA-256", bytes.slice());

    const verifier = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");

    const { deny } = await $.env.set("SUBX_PANE_VERIFIER", verifier);
    if (!deny) return;
  } catch {
    // The ordinary delegation tools can still connect without the pane.
  }

  $.ui.log("Could not enable Delegated Work pane calls.", { to: "debug" });
}

/** Calls the pane's private tool and handles both MCP and service failures. */
export async function callPanelTool(
  $: {
    state: EngineInterface["state"];
    mcp: Pick<EngineInterface["mcp"], "call">;
  },
  name: string,
  args: Record<string, unknown>,
) {
  let reply;

  try {
    reply = await $.mcp.call(MCP_SERVER, "panel_call", {
      name,
      args,
      key: await getKey($),
    });
  } catch {
    // Host errors can include the call arguments.
    throw new Error(
      "Delegated Work can't reach the plugin's server. If this continues, reconnect subx in /mcp or restart Claude Code.",
    );
  }

  const text = reply.content.map((block) => block.text ?? "").join("");
  if (reply.isError) throw new Error(text || "Could not reach the service.");

  return unwrapToolReply(JSON.parse(text) as ToolReply);
}
