import { z } from "zod";

import type { RunContext } from "../../../../core/service/features/providers/types.ts";
import { logError } from "../../../../core/service/platform/logging/logger.ts";
import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import type { NativeItem } from "../runtime/native-history.ts";

const failure = z.object({ type: z.string() });

/**
 * Tool fields for a finished image generation, and a saved image shown in
 * Chat as a visual. The row's input path names Codex's own file, so the
 * item's base64 `result` is never stored. Any other outcome is an error
 * stating the failure.
 */
export function imageGenerationFields(
  ctx: Pick<RunContext, "fileShown">,
  item: NativeItem,
): Partial<EventPayloadMap["tool.completed"]> {
  if (item.status === "completed" && typeof item.savedPath === "string") {
    try {
      ctx.fileShown("Generated image", item.savedPath);
    } catch (error) {
      logError("codex.generated_image_unshown", error);
    }

    return { input: { path: item.savedPath } };
  }

  const limited =
    failure.safeParse(item.failure).data?.type === "usageLimitExceeded";

  return {
    error: true,
    content: limited
      ? "The image generation usage limit was reached."
      : "Image generation failed.",
  };
}
