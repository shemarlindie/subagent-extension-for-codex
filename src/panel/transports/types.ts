import type { DraftUpdate } from "../../core/shared/tasks/conversation/drafts.ts";
import type { ObservePanelTiming } from "../../core/shared/tasks/panel-timing.ts";
import type { ConnectionLabel } from "../app/state/connection.ts";
import type { PanelData } from "../app/state/types.ts";

export type HostState = {
  locale?: string;
  timeZone?: string;
  canSend: boolean;
  canShare: boolean;
  canExpand: boolean;
  /** The host opens files by path in its own viewer. */
  canOpenFiles: boolean;
  displayMode: "inline" | "fullscreen" | "pip";
};

/**
 * How a save went. A host without file downloads is `unsupported`. A host
 * error is `declined`, and includes a cancelled dialog.
 */
export type SaveResult = "saved" | "unsupported" | "declined";

export type TransportEvents = {
  timing?: ObservePanelTiming;
  scope(data: PanelData): void;
  status(text: ConnectionLabel): void;
  login(): void;
  host(state: HostState): void;
  teardown(): void;
  /** A streamed change to a running task's draft. */
  draft(update: DraftUpdate): void;
  /** The service's current revision, an opaque token that changes with its data. */
  revision(value: string): void;
};

export interface Transport {
  /** Offers manual retry after automatic recovery fails. */
  readonly manualReconnect?: boolean;
  embedded: boolean;
  connect(events: TransportEvents): Promise<void>;
  /** The chat to resolve until a scope arrives. Defaults to all chats. */
  initialConversation?(): Promise<string>;
  /** `signal` ends the call here. The service may still run it. */
  tool<T>(
    name: string,
    args?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T>;
  /** Subscribes to revision and draft events. Other transports use update waits. */
  watch?(): void;
  dispose(): void;
  /** Sends a user message to the host chat, which may queue it during an active turn. */
  send?(message: string): Promise<void>;
  share?(data: Record<string, unknown>): Promise<void>;
  expand?(): Promise<void>;
  /** Opens an external link through the host, which may block new windows. */
  openLink?(url: string): Promise<void>;
  /** Opens an absolute path in the host's viewer, when the host can. */
  openFile?(path: string): Promise<void>;
  /** Saves a file through the host or browser. */
  saveFile(file: File): Promise<SaveResult>;
  login?(token: string): Promise<void>;
}
