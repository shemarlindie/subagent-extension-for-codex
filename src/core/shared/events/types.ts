import type { ActivityPresentation } from "../providers/activity/presentation-contract.ts";
import type { EventEnvelope, EventPayloadMap } from "./event-contract.ts";
import type { EventView } from "./event-types.ts";

/** A durable event with the typed or opaque view built at its boundary. */
export interface Event extends EventEnvelope {
  view: EventView;
  /** Validated normalized presentation extracted from the provider payload. */
  presentation?: ActivityPresentation;
}

export type ChildAgentOrigin = NonNullable<
  EventPayloadMap["agent.message"]["agent_origin"]
>;

export type DecodedEvent = Event;
