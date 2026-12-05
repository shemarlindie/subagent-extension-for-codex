import { z } from "zod";

import { RunError } from "../../../../core/service/features/providers/run-error.ts";
import { within } from "../../../../core/service/platform/timeout.ts";
import {
  readWorkspaceSkills,
  type WorkspaceSkill,
} from "../configuration/workspace-skills.ts";
import { NativeRequestError } from "./app-server-client.ts";
import { commandRefusal, skillInput, textInput } from "./commands.ts";
import {
  activeTurns,
  nativeTurn,
  sessionConflict,
  type NativeTurn,
} from "./native-history.ts";
import { updateTurn, type ConnectedTurn } from "./turn-context.ts";

export interface Submission {
  text: string;
  command?: string;
}

/** A compact request acknowledges submission without returning its turn ID. */
export async function dispatchTurn(
  run: ConnectedTurn,
  thread: { id: string; continuing: boolean; available?: WorkspaceSkill[] },
  submission: Submission,
  compactStarted: Promise<NativeTurn>,
) {
  const { client, ctx, state } = run;
  const threadId = thread.id;

  if (thread.continuing && (await activeTurns(client, threadId)).length) {
    throw new RunError("session_busy", sessionConflict);
  }

  const { text: prompt, command } = submission;
  const compact = command === "compact";

  const refusal = command && commandRefusal(command, compact, prompt);
  if (refusal) throw new RunError("start_rejected", refusal);

  const input =
    command && !compact
      ? skillInput(
          command,
          prompt,
          thread.available ??
            (await readWorkspaceSkills(client, ctx.task)).available,
        )
      : textInput(prompt);

  ctx.signal.throwIfAborted();

  updateTurn(run, {
    dispatched: true,
    dispatchedAt: Date.now(),
    ...(compact && { manualCompact: true }),
  });

  try {
    if (compact) {
      await client.request("thread/compact/start", { threadId });

      return await within(
        client.untilDisconnect(compactStarted),
        "Codex did not identify the compaction turn.",
      );
    }

    const start = await client.request("turn/start", {
      threadId,
      input,
      clientUserMessageId: state.promptId,
      effort: state.policy.effective?.effort,
    });

    return z.object({ turn: nativeTurn }).parse(start).turn;
  } catch (error) {
    if (error instanceof NativeRequestError) {
      updateTurn(run, { dispatched: false });
      throw new RunError("start_rejected", error.message);
    }

    throw error;
  }
}
