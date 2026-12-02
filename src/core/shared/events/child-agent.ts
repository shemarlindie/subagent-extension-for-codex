/** A native child without a name still has a recognizable thread identity. */
export function childAgentName(thread: string, name?: string) {
  return name || "Child " + thread.slice(-8);
}
