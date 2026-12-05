/**
 * Events that give the user something new to read in a task: worker messages
 * and replies, a turn's end, a task failure and a question or permission
 * request. The user's own messages never make a task unread.
 */
export const READ_EVENTS = [
  "agent.message",
  "agent.reply",
  "agent.visual",
  "task.turn_ended",
  "task.failed",
  "agent.input_required",
];

/** Whether a task has something unread, and the newest event the user had read. */
export type ReadState = { unread: boolean; through: number };
