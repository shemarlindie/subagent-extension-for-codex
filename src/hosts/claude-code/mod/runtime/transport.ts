import { CONNECTION } from "../../../../panel/app/state/connection.ts";
import type {
  PanelData,
  SaveResult,
  Transport,
  TransportEvents,
} from "../../../../panel/app/state/types.ts";
import { decodePanelToolResult } from "../../../../panel/transports/event-decoding.ts";
import { userToolName } from "../../../../panel/transports/user-tools.ts";
import { Bridge } from "./bridge.ts";
import type { Host } from "./host.ts";

/** Connects the panel's controller to the service and this session. */
export class ModTransport implements Transport {
  readonly embedded = true;
  private events?: TransportEvents;
  private bridge: Bridge;

  constructor(private host: Host) {
    this.bridge = new Bridge(host);
  }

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

  async tool<T>(
    name: string,
    args: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    const result = await this.bridge.call(userToolName(name), args, signal);

    return decodePanelToolResult<T>(name, result, this.events?.timing);
  }

  send(message: string) {
    return this.host.submit(message);
  }

  /** The mod has no file downloads. Exports save through the service. */
  saveFile(): Promise<SaveResult> {
    return Promise.resolve("unsupported");
  }

  dispose() {
    this.bridge.dispose();
  }
}
