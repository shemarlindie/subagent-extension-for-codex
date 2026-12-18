import type {
  PreviewTarget,
  TaskPreviews,
} from "../../../core/shared/tasks/task-previews.ts";
import type {
  DraftRead,
  DraftTarget,
} from "../../features/tasks/chat/drafts/draft-follower.ts";
import { randomId } from "../../shared/utils/random-id.ts";
import { CONNECTION, type ConnectionLabel } from "./connection.ts";
import type { UpdateRead, ViewRequest } from "./panel-view.ts";

export interface PreviewFeed {
  readonly target: PreviewTarget;
  readonly busy: boolean;
  receive(snapshot: TaskPreviews): void;
}

interface UpdateContext {
  closed(): boolean;
  hidden(): boolean;
  tool<T>(
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<T>;
  status(text: ConnectionLabel): void;
  manualReconnect?(): boolean;
  /** While scope is missing, even an idle wait should trigger another lookup. */
  needsScope(): boolean;
  /** The view to ask each wait for, or none while the panel can't use one. */
  viewRequest(): ViewRequest | undefined;
  /**
   * Takes a wait that returned a view or needs a refresh. `request` is the
   * view it asked for, if any.
   */
  receive(read: UpdateRead, request?: ViewRequest): Promise<void>;
  draftTarget(): DraftTarget | undefined;
  /** Applies the target's draft; returns whether it changed. */
  receiveDraft(target: DraftTarget, read: DraftRead): boolean;
}

/** How long one wait holds for a change; the service allows up to 25 s. */
const WAIT_MS = 20000;
/** The least time between waits, so a fast draft renders at most this often. */
const READ_GAP_MS = 100;
/** How long a wait that returned at once with nothing new pauses. */
const IDLE_PAUSE_MS = 1000;
const FIRST_RETRY_MS = 2000;
const MAX_RETRY_MS = 30000;

/**
 * Follows the service on transports that can't stream changes: one wait at a
 * time returns the panel's view when the revision changes or the wait runs
 * out, and the shown draft when that changes, so the panel holds a single
 * long poll. A compact surface can follow revisions without requesting a view.
 */
export class UpdateFollower {
  private previews?: PreviewFeed;
  private following = false;
  private wake?: () => void;
  private revision?: string;
  /** The wait in flight, and the draft task it follows. */
  private held?: { task?: string; abort: AbortController };
  constructor(private context: UpdateContext) {}

  /** Attach a conversation or refresh it after a host event. */
  followPreviews(feed?: PreviewFeed) {
    // A visible pane already follows changes for this conversation.
    if (feed === this.previews && this.revision && !this.context.hidden()) {
      return;
    }

    this.previews = feed;
    this.restart();
    if (feed) this.follow();
  }

  /** Replace a held wait or wake a paused one for an immediate read. */
  restart() {
    this.revision = undefined;
    this.held?.abort.abort();
    this.wake?.();
  }

  /** Whether the resumed poll will read a fresh view. */
  resume() {
    if (this.previews || this.wake) {
      this.restart();

      return true;
    }

    this.retarget();

    return false;
  }

  /**
   * Ends the held wait when the draft target names another task, so the next
   * wait follows it at once. A target that becomes none keeps the wait.
   */
  retarget() {
    const task = this.context.draftTarget()?.task_id;

    if (this.held && task !== undefined && task !== this.held.task) {
      this.held.abort.abort();
    }
  }

  /** Starts following from `revision`, the one the panel last read, if any. */
  follow(revision?: string) {
    if (this.following) {
      // The preview poll may have advanced past the first pane read.
      if (this.previews && this.revision && this.revision !== revision) {
        this.restart();
      }

      return;
    }

    this.following = true;
    this.revision = revision;
    void this.loop().finally(() => (this.following = false));
  }

  private paused() {
    if (!this.context.hidden()) return false;
    if (!this.previews) return true;

    return this.revision !== undefined && !this.previews.busy;
  }

  /** A host event can end any delay early, including a retry. */
  private async pause(ms?: number) {
    let timer: ReturnType<typeof setTimeout> | undefined;

    await new Promise<void>((resolve) => {
      this.wake = resolve;
      if (ms !== undefined) timer = setTimeout(resolve, ms);
    });

    clearTimeout(timer);
    this.wake = undefined;
  }

  private disconnected(retryMs: number) {
    this.context.status(
      retryMs > FIRST_RETRY_MS && this.context.manualReconnect?.()
        ? CONNECTION.failed
        : CONNECTION.reconnecting,
    );
  }

  private async loop() {
    let retryMs = FIRST_RETRY_MS;
    /** The wait the panel ended, which the service may still hold. */
    let replaces: string | undefined;

    while (!this.context.closed()) {
      if (this.paused()) {
        await this.pause();
        continue;
      }

      // A view chosen while a wait holds is picked up on its next return.
      const hidden = this.context.hidden();
      const target = hidden ? undefined : this.context.draftTarget();
      const request = hidden ? undefined : this.context.viewRequest();
      const started = Date.now();
      const id = randomId();
      const abort = new AbortController();
      this.held = { task: target?.task_id, abort };
      let changed: boolean;

      try {
        const read = await this.context.tool<UpdateRead>(
          "app_wait_for_updates",
          {
            ...(this.revision === undefined ? {} : { after: this.revision }),
            ...(target ? { draft: target } : {}),
            ...(request ? { view: request.args } : {}),
            ...(this.previews && { previews: this.previews.target }),
            wait_ms: WAIT_MS,
            wait_id: id,
            ...(replaces === undefined ? {} : { replaces }),
          },
          abort.signal,
        );

        if (this.context.closed()) return;
        abort.signal.throwIfAborted();

        changed = await this.apply(read, request, target);
      } catch {
        if (this.context.closed()) return;

        // A retarget ended the wait, so the next one follows the new target.
        if (abort.signal.aborted) {
          replaces = id;
          continue;
        }

        replaces = undefined;
        // Confirm recovery without waiting for a change on an idle service.
        this.revision = undefined;

        this.disconnected(retryMs);

        await this.pause(retryMs);
        retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
        continue;
      } finally {
        this.held = undefined;
      }

      if (this.context.closed()) return;
      replaces = undefined;
      retryMs = FIRST_RETRY_MS;

      // A wait that came back at once with nothing new pauses, so a loop
      // can't spin, and waits stay READ_GAP_MS apart.
      const elapsed = Date.now() - started;

      if (!changed && elapsed < 500) await this.pause(IDLE_PAUSE_MS);
      else if (elapsed < READ_GAP_MS) await this.pause(READ_GAP_MS - elapsed);
    }
  }

  /** Applies the wait result and reports whether the revision or draft changed. */
  private async apply(
    read: UpdateRead,
    request?: ViewRequest,
    target?: DraftTarget,
  ) {
    const changed = read.revision !== this.revision;

    this.revision = read.revision;
    if (read.previews) this.previews?.receive(read.previews);
    if (this.context.hidden()) return changed;

    this.context.status(CONNECTION.connected);

    // The view goes first, so a draft that cleared finds its stored message.
    if (changed || read.view || this.context.needsScope()) {
      await this.context.receive(read, request);
    }

    if (!target || read.draft === undefined) return changed;
    const draft = { draft: read.draft, running: read.running ?? false };

    return this.context.receiveDraft(target, draft) || changed;
  }
}
