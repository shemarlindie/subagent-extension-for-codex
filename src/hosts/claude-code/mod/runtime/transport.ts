import type { UpdateRead } from "../../../../panel/app/state/panel-view.ts";
import type {
  PanelData,
  SaveResult,
  Transport,
  TransportEvents,
} from "../../../../panel/app/state/types.ts";
import { decodePanelToolResult } from "../../../../panel/transports/event-decoding.ts";
import { userToolName } from "../../../../panel/transports/user-tools.ts";
import type { Host } from "./host.ts";
import type { Previews } from "./previews.ts";

/** Connects the panel's controller to the service and this session. */
export class ModTransport implements Transport {
  readonly embedded = true;
  previews?: Previews;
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
  async showContext(args?: { task_id: string } | { conversation_id: string }) {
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

    // Share the pane's waits and view reads, skipping standalone draft reads.
    const request =
      name === "app_wait_for_updates" && (!args.draft || args.wait_ms)
        ? this.previews?.request()
        : undefined;

    const reply = this.host.callPanelTool(
      userToolName(name),
      request ? { ...args, previews: request.args } : args,
    );

    const result = await untilAborted(reply, signal);

    const read = decodePanelToolResult<T>(name, result, this.events?.timing);
    request?.receive(read as UpdateRead);

    return read;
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
