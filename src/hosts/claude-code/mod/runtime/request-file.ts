import type { Task } from "../../../../panel/features/tasks/types.ts";
import type { Host } from "./host.ts";
import type { LocalState } from "./local-state.ts";

// The plugin data folder is shared. Renew a long-open review before another
// session can mistake its file for one left behind by a crash.
const DAY = 24 * 60 * 60 * 1000;
const REQUEST_FOLDER = "requests";
const REQUEST_FILE = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\.json$/;

/** Sweep only old request copies. Other sessions can be reviewing the same task. */
export async function removeStaleRequests(
  host: Pick<Host, "listDataFiles" | "removeFile">,
) {
  const cutoff = Date.now() - DAY;
  const files = await host.listDataFiles(REQUEST_FOLDER).catch(() => []);

  await Promise.all(
    files
      .filter(
        ({ name, mtimeMs }) => mtimeMs < cutoff && REQUEST_FILE.test(name),
      )
      .map(({ path }) => host.removeFile(path).catch(() => undefined)),
  );
}

/** The selected task's oversized request. Only this pane owns its copy. */
export class RequestFile {
  private current?: {
    id: string;
    written: Promise<string>;
    renewal: ReturnType<typeof setTimeout>;
  };

  constructor(
    private host: Pick<Host, "writeDataFile" | "removeFile" | "redraw">,
    private local: LocalState,
  ) {}

  load({ id, tool, input }: NonNullable<Task["pending_input"]>) {
    this.retain(id);

    return this.local.load("request-file", () => {
      const written = this.host.writeDataFile(
        `${REQUEST_FOLDER}/${crypto.randomUUID()}.json`,
        JSON.stringify({ tool, input }, null, 2),
      );

      const renewal = setTimeout(() => {
        void this.clear();
        this.host.redraw();
      }, DAY / 2);

      this.current = { id, written, renewal };

      return written;
    });
  }

  /** The request can change or disappear when somebody else answers. */
  retain(id?: string) {
    if (this.current && this.current.id !== id) void this.clear();
  }

  /** Invalidate the link immediately, even when the write is still in flight. */
  async clear(id?: string) {
    const file = this.current;
    if (!file || (id !== undefined && file.id !== id)) return;
    this.current = undefined;
    clearTimeout(file.renewal);
    this.local.forget("request-file");

    await file.written.then(this.host.removeFile).catch(() => undefined);
  }
}
