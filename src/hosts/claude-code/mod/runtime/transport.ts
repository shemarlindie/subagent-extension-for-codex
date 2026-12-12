import type {
  PanelData,
  SaveResult,
  Transport,
  TransportEvents,
} from "../../../../panel/app/state/types.ts";
import { decodePanelToolResult } from "../../../../panel/transports/event-decoding.ts";
import { userToolName } from "../../../../panel/transports/user-tools.ts";
import type { Host } from "./host.ts";

/** Connects the panel's controller to the service and this session. */
export class ModTransport implements Transport {
  readonly embedded = true;
  private events?: TransportEvents;
  /** Settles once a closed pane opens again. Absent while it is open. */
  private paused?: PromiseWithResolvers<void>;
  private scopeRequest = 0;

  constructor(
    private host: Pick<Host, "callPanelTool" | "sessionId" | "submit">,
  ) {}

  connect(events: TransportEvents) {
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

    return Promise.resolve();
  }

  initialConversation() {
    return this.host.sessionId();
  }

  /** A switch supplies its session ID. The menu follows the current session. */
  showSession(id?: string) {
    return this.showContext(id ? { conversation_id: id } : undefined);
  }

  /** Shows a task in its own scope, which can be another session's. */
  showTask(id: string) {
    return this.showContext({ task_id: id });
  }

  /** A newer request supersedes both the result and any failure of this one. */
  private async showContext(
    args?: { task_id: string } | { conversation_id: string },
  ) {
    const request = ++this.scopeRequest;

    try {
      args ??= { conversation_id: await this.host.sessionId() };
      if (request !== this.scopeRequest) return false;

      const data = await this.tool<PanelData>("get_panel_context", args);
      if (request !== this.scopeRequest) return false;

      this.events?.scope(data);

      return true;
    } catch (error) {
      if (request !== this.scopeRequest) return false;
      throw error;
    }
  }

  /** Hold the next wait while closed. A wait already sent runs out on its own. */
  setVisible(visible: boolean) {
    if (!visible) {
      this.paused ??= Promise.withResolvers<void>();

      return;
    }

    this.paused?.resolve();
    this.paused = undefined;
  }

  async tool<T>(
    name: string,
    args: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    while (name === "app_wait_for_updates" && this.paused) {
      const { promise } = this.paused;
      await (signal ? untilAborted(promise, signal) : promise);
    }

    if (signal?.aborted) throw new Error("The call was cancelled.");

    const reply = this.host.callPanelTool(userToolName(name), args);

    const result = await (signal ? untilAborted(reply, signal) : reply);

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
