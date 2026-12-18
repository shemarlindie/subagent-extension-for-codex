import { errorMessage } from "../../../../panel/shared/utils/error-message.ts";

/** A read a view started: its value once it arrives, or why it failed. */
export type Loaded<T> = { value?: T; error?: string; loading: boolean };

/** Where to scroll: a page's edge or an element by its key. */
export type ScrollTarget = "start" | "end" | { key: string };

/** The last row of the live page, ready to anchor if the reader scrolls up. */
export type LivePage = { key: string; last: string };

/**
 * View state such as open menus, expanded rows and unsaved fields, by key.
 * Views are plain functions, so this takes the place of component state.
 */
export class LocalState {
  private values = new Map<string, unknown>();
  private loads = new Map<string, Loaded<unknown>>();

  private following?: LivePage;
  /** Where the reader scrolled up from the live page. */
  private paused?: LivePage;
  private newest = false;
  private navigated = false;
  private revealing?: string;
  private atEnd?: (scrolled: boolean) => void;

  constructor(
    private redraw: () => void,
    private scroll: (to: ScrollTarget) => void,
  ) {}

  /** The next drawing decides which edge of the new page to show. */
  navigate(key: string, value: unknown) {
    this.navigated = true;
    this.set(key, value);
  }

  /** Brings an element into view once this drawing finishes, if it stays on the page. */
  reveal(key: string) {
    this.revealing = key;
  }

  /** Whether this drawing opens a page, which then shows at its edge. */
  opens(live?: LivePage) {
    return this.navigated || this.following?.key !== live?.key;
  }

  /**
   * Claude Code follows a growing page after one scroll to its end. A new page
   * opens at its edge, so an element revealed while it opens stays put.
   * `atEnd` runs when a live page opens at its end and when the reader scrolls
   * there, but not when the page grows. `newest` says the page ends at the
   * newest row, so scrolling to its end follows new rows again.
   */
  finishPage(
    live?: LivePage,
    atEnd?: (scrolled: boolean) => void,
    newest = false,
  ) {
    this.atEnd = atEnd;
    this.newest = newest;
    const move = this.opens(live);
    const reveal = this.revealing;
    this.navigated = false;
    this.revealing = undefined;
    this.following = live;
    if (move) this.scroll(live ? "end" : "start");
    else if (reveal) this.scroll({ key: reveal });
    if (move && live) atEnd?.(false);
  }

  /** The reader scrolled to the page's end. */
  reachedEnd() {
    const action = this.atEnd;
    this.atEnd = undefined;

    if (this.newest) {
      const live = this.resumeFollowing();

      if (live) {
        this.following = live;
        this.scroll("end");
      }
    }

    action?.(true);
  }

  /** The host releases the scroll position. Hold the same rows on screen. */
  pauseFollowing() {
    if (!this.following) return;
    const { key, last } = this.following;
    this.paused = this.following;
    this.following = undefined;
    this.set(key, last);
  }

  /** Releases the rows `pauseFollowing` held, unless the reader paged elsewhere. */
  resumeFollowing() {
    const { paused } = this;
    this.paused = undefined;
    if (!paused || this.values.get(paused.key) !== paused.last) return;
    this.values.delete(paused.key);

    return paused;
  }

  get(key: string, initial: boolean): boolean;
  get(key: string, initial: number): number;
  get<T>(key: string, initial: T): T;
  get<T>(key: string): T | undefined;
  get<T>(key: string, initial?: T) {
    return this.values.has(key) ? (this.values.get(key) as T) : initial;
  }

  set(key: string, value: unknown) {
    this.values.set(key, value);
    this.redraw();
  }

  /** Saves a value without requesting a redraw. */
  hold(key: string, value: unknown) {
    this.values.set(key, value);
  }

  toggle(key: string, initial = false) {
    this.set(key, !this.get(key, initial));
  }

  /** Clear a submitted draft only if the user hasn't edited it since. */
  clearDraft(key: string, submitted: unknown) {
    return this.values.get(key) === submitted && this.values.delete(key);
  }

  /** Forgets the values and reads whose keys start with `prefix`. */
  forget(prefix: string) {
    for (const map of [this.values, this.loads]) {
      for (const key of map.keys()) {
        if (key.startsWith(prefix)) map.delete(key);
      }
    }
  }

  clear = (prefix: string) => {
    this.forget(prefix);
    this.redraw();
  };

  /** Reads once for a key and redraws when the read settles. */
  load<T>(key: string, read: () => Promise<T>): Loaded<T> {
    const started = this.loads.get(key);
    if (started) return started as Loaded<T>;
    const loading: Loaded<T> = { loading: true };
    this.loads.set(key, loading);

    const settle = (loaded: Loaded<T>) => {
      // A cleared key may have started a newer read.
      if (this.loads.get(key) !== loading) return;
      this.loads.set(key, loaded);
      this.redraw();
    };

    read().then(
      (value) => settle({ value, loading: false }),
      (error: unknown) =>
        settle({ error: errorMessage(error), loading: false }),
    );

    return loading;
  }
}
