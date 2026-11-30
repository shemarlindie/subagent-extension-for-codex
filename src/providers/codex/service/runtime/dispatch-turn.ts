import { z } from "zod";

import { RunError } from "../../../../core/service/features/providers/run-error.ts";
import type { WorkspaceSkill } from "../configuration/workspace-skills.ts";
import {
  AppServerClient,
  ConnectionLost,
  NativeRequestError,
} from "./app-server-client.ts";
import { commandRefusal, skillInput, textInput } from "./commands.ts";
import {
  listTurns,
  nativeTurn,
  trackedTurn,
  type NativeTurn,
} from "./native-history.ts";
import { conflict } from "./open-thread.ts";
import { within } from "./protocol-timeout.ts";
import type { ExecutionState } from "./task-server.ts";

export interface Submission {
  text: string;
  command?: string;
  /** A loaded thread keeps its original skill policy across socket reconnects. */
  skills?: WorkspaceSkill[];
}

/** A compact request acknowledges submission without returning its turn ID. */
export async function dispatchTurn(
  client: AppServerClient,
  thread: { id: string; continuing: boolean },
  state: ExecutionState,
  submission: Submission,
  signal: AbortSignal,
  save: (state: ExecutionState) => void,
  compactStarted: Promise<NativeTurn>,
) {
  const threadId = thread.id;

  if (
    thread.continuing &&
    (await listTurns(client, threadId)).some(
      (turn) => turn.status === "inProgress",
    )
  ) {
    throw new RunError("session_busy", conflict);
  }

  const { text: prompt, command } = submission;
  const compact = command === "compact";

  const refusal = command && commandRefusal(command, compact, prompt);
  if (refusal) throw new RunError("start_rejected", refusal);

  const input =
    command && !compact
      ? skillInput(command, prompt, submission.skills ?? [])
      : textInput(prompt);

  if (compact) state.manualCompact = true;
  signal.throwIfAborted();
  state.dispatched = true;
  state.dispatchedAt = Date.now();
  save(state);

  try {
    if (compact) {
      await client.request("thread/compact/start", { threadId });

      return await within(
        Promise.race([
          compactStarted,
          client.disconnected.then((error) => {
            throw error;
          }),
        ]),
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
      state.dispatched = false;
      save(state);
      throw new RunError("start_rejected", error.message);
    }

    throw error;
  }
}

export async function reconcileTurn(
  client: AppServerClient,
  threadId: string,
  state: ExecutionState,
) {
  const { found: tracked, turns } = await trackedTurn(
    client,
    threadId,
    state,
  ).catch((error) => {
    if (error instanceof ConnectionLost) throw error;
    throw new RunError(
      "turn_reconciliation_held",
      error instanceof Error
        ? error.message
        : "Codex could not read the original turn.",
    );
  });

  if (!tracked) {
    throw new RunError(
      "turn_reconciliation_held",
      "Codex has not confirmed the original turn.",
    );
  }

  if (
    turns.some((turn) => turn.id !== tracked.id && turn.status === "inProgress")
  ) {
    throw new RunError("turn_reconciliation_held", conflict);
  }

  return tracked;
}
