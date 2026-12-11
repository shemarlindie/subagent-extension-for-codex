import type { Surface } from "claude-code";

/** The plugin's MCP server's answer to the pane, as the text it sent. */
export type ServiceReply = { isError: boolean; text: string };

/** Where the pane's window can move: either end, or a keyed element. */
export type ScrollTarget = "start" | "end" | { key: string };

/** What the mod needs from Claude Code, so only the entry names the engine. */
export type Host = {
  /** The session's working directory. */
  directory: string;
  /** The current session, which `/clear` replaces. */
  sessionId: () => Promise<string>;
  redraw: () => void;
  toast: (text: string) => void;
  log: (text: string) => void;
  /** Sends a prompt to this session as the user's own message. */
  submit: (text: string) => Promise<void>;
  copy: (text: string, surface?: Surface) => Promise<void>;
  scrollTo: (target: ScrollTarget) => Promise<void>;
  /** Focuses an element by its key, while the pane has the keyboard. */
  focus: (key: string) => Promise<void>;
  /** Gives the pane the whole window, or docks it again. */
  setExpanded: (expanded: boolean) => Promise<void>;
  /** A local file's contents in base64. */
  readFile: (path: string) => Promise<string>;
  /** The keys saved across sessions, with how to read, write and remove one. */
  storedKeys: () => Promise<string[]>;
  load: (key: string) => Promise<unknown>;
  save: (key: string, value: unknown) => Promise<void>;
  forget: (key: string) => Promise<void>;
  /** Sends a service tool call through the plugin's MCP server. */
  callService: (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<ServiceReply>;
};
