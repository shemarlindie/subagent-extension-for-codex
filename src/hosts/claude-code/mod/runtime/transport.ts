import { SendRejectedError } from "../../../../core/shared/tasks/conversation/send-errors.ts";
import { CONNECTION } from "../../../../panel/app/state/connection.ts";
import type {
  PanelData,
  SaveResult,
  Transport,
  TransportEvents,
} from "../../../../panel/app/state/types.ts";
import { decodePanelToolResult } from "../../../../panel/transports/event-decoding.ts";
import { userToolName } from "../../../../panel/transports/user-tools.ts";
import type { Host, ServiceReply } from "./host.ts";

/** What the MCP server's `panel_call` tool answers, as JSON. */
type PanelReply = { result?: unknown; error?: string; send_rejected?: boolean };

/** Connects the panel's controller to the service and this session. */
export class ModTransport implements Transport {
  readonly embedded = true;
  private events?: TransportEvents;
  /** Settles once a closed pane opens again. Absent while it is open. */
  private reopened?: Promise<void>;
  private reopen?: () => void;

  constructor(
    private host: Pick<Host, "callService" | "sessionId" | "submit">,
  ) {}

  async connect(events: TransportEvents) {
    this.events = events;
    const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();

    events.host({
      locale,
      timeZone,
      displayMode: "fullscreen",
      canExpand: false,
      canSend: true,
      canShare: false,
      canOpenFiles: false,
    });

    await this.rescope();
    events.status(CONNECTION.connected);
  }

  /** Scopes the panel to the current session, which `/clear` replaces. */
  async rescope() {
    await this.showContext({ conversation_id: await this.host.sessionId() });
  }

  /** Shows a task in its own scope, which can be another session's. */
  async showTask(id: string) {
    await this.showContext({ task_id: id });
  }

  private async showContext(args: Record<string, unknown>) {
    this.events?.scope(await this.tool<PanelData>("get_panel_context", args));
  }

  /**
   * A closed pane holds its next update wait until it opens again, so it
   * keeps no read open. A wait already sent runs out on its own.
   */
  setShown(shown: boolean) {
    if (!shown) {
      this.reopened ??= new Promise((resolve) => (this.reopen = resolve));

      return;
    }

    this.reopen?.();
    this.reopened = undefined;
    this.reopen = undefined;
  }

  async tool<T>(
    name: string,
    args: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    if (name === "app_wait_for_updates") await this.reopened;

    const reply = this.host.callService(userToolName(name), args);

    const result = readReply(
      await (signal ? untilAborted(reply, signal) : reply),
    );

    return decodePanelToolResult<T>(name, result, this.events?.timing);
  }

  send(message: string) {
    return this.host.submit(message);
  }

  /** The mod has no file downloads. Exports save through the service. */
  saveFile(): Promise<SaveResult> {
    return Promise.resolve("unsupported");
  }

  /** Calls hold nothing open, so a closed panel has nothing to end. */
  dispose() {}
}

/** The tool's result, or its error thrown as the panel expects. */
function readReply({ isError, text }: ServiceReply) {
  // The tool's refusal and a dead server answer in plain text.
  if (isError) throw new Error(text || "Could not reach the service.");
  const { result, error, send_rejected } = JSON.parse(text) as PanelReply;
  if (error === undefined) return result;

  throw new (send_rejected ? SendRejectedError : Error)(error);
}

/** Settles as the call does, or rejects once the signal aborts. */
function untilAborted<T>(call: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new Error("The call was cancelled."));
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort, { once: true });

    call
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}
