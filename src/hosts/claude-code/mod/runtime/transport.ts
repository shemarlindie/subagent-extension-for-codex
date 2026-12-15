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
  offline = false;
  readonly manualReconnect = true;
  private events?: TransportEvents;
  /** The host may accept an open request before it can display the pane. */
  private paused: PromiseWithResolvers<void> | undefined =
    Promise.withResolvers<void>();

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

  async initialConversation() {
    while (this.paused) await this.paused.promise;

    return this.host.sessionId();
  }

  /** Defaults to the current session. Only the latest request can change scope or report a failure. */
  async showContext(
    args?: { task_id: string } | { conversation_id: string },
    current?: () => boolean,
  ) {
    const request = ++this.scopeRequest;

    try {
      args ??= { conversation_id: await this.host.sessionId() };
      if (request !== this.scopeRequest) return false;

      const data = await this.tool<PanelData>("get_panel_context", args);
      if (request !== this.scopeRequest) return false;

      if (current && !current()) return false;
      this.events?.scope(data);

      return true;
    } catch (error) {
      if (request !== this.scopeRequest) return false;
      throw error;
    }
  }

  get visible() {
    return !this.paused;
  }

  setVisible(visible: boolean) {
    if (visible) {
      this.paused?.resolve();
      this.paused = undefined;
    } else {
      this.paused ??= Promise.withResolvers<void>();
    }
  }

  async tool<T>(
    name: string,
    args: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    if (signal?.aborted) throw new Error("The call was cancelled.");

    if (
      this.offline &&
      !["get_panel_context", "app_wait_for_updates", "browse_files"].includes(
        name,
      )
    ) {
      throw Error("Reconnect before trying again.");
    }

    const reply = this.host.callPanelTool(userToolName(name), args);
    const result = await untilAborted(reply, signal);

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
function untilAborted<T>(call: Promise<T>, signal?: AbortSignal) {
  if (!signal) return call;

  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new Error("The call was cancelled."));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });

    call
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}
