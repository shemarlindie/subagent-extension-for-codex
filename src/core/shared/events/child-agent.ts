import type { EventPayloadMap } from "./event-contract.ts";

export type ChildLifecycle = NonNullable<
  EventPayloadMap["tool.started"]["child_lifecycle"]
>;

/** A native child without a name still has a recognizable thread identity. */
export function childAgentName(thread: string, name?: string) {
  return name || "Child " + thread.slice(-8);
}

const verbs = {
  started: "Started",
  completed: "Finished",
  interrupted: "Interrupted",
};

/** A child's start, finish or interruption, as the tool row Activity marks. */
export function childLifecycleTool(
  id: string,
  lifecycle: ChildLifecycle,
  input: Record<string, unknown>,
): EventPayloadMap["tool.started"] {
  const { thread_id, kind, name } = lifecycle;

  return {
    id,
    child_lifecycle: lifecycle,
    name: `${verbs[kind]} ${childAgentName(thread_id, name)}`,
    input,
  };
}
