import { z } from "zod";

import type { EventPayloadMap } from "../../../../core/shared/events/event-contract.ts";
import type { NativeItem } from "../runtime/native-history.ts";

const failure = z.object({ type: z.string() });

/**
 * Tool fields for a finished image generation. A saved image becomes the
 * row's input path, which the panel reads from Codex's own file, so the
 * item's base64 `result` is never stored. Any other outcome is an error
 * stating the failure.
 */
export function imageGenerationFields(
  item: NativeItem,
): Partial<EventPayloadMap["tool.completed"]> {
  if (item.status === "completed" && typeof item.savedPath === "string") {
    return { input: { path: item.savedPath }, generated_image: true };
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
