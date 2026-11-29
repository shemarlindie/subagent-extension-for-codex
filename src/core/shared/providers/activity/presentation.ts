import type { Event } from "../../events/types.ts";
import type { ActivityPresentation } from "./types.ts";

/** Rendering reads only the presentation supplied by the provider. */
export function activityPresentation(event: Event): ActivityPresentation {
  return event.presentation ?? {};
}
