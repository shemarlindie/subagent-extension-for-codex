import type { ClaudeCli } from "../../src/providers/claude/service/configuration/executable.ts";

/** The fake Claude Code path tests pass to the SDK; nothing runs it. */
export const fakeClaudePath = "/test/bin/claude";

/** A supported Claude Code CLI, so provider tests don't depend on the host's installation. */
export const readyClaudeCli: Pick<ClaudeCli, "status" | "executable"> = {
  status: async () => ({
    ready: true,
    details: {
      executable: fakeClaudePath,
      version: "2.1.324",
      supported_versions: "2.1.324+",
    },
  }),
  executable: async () => fakeClaudePath,
};
