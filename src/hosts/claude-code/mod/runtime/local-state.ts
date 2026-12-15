import { errorMessage } from "../../../../panel/shared/utils/error-message.ts";

/** A read a view started: its value once it arrives, or why it failed. */
export type Loaded<T> = { value?: T; error?: string; loading: boolean };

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
  private navigated = false;

  constructor(
    private redraw: () => void,
    private scroll: (to: "start" | "end") => void,
  ) {}

  /** The next drawing decides which edge of the new page to show. */
  navigate(key: string, value: unknown) {
    this.navigated = true;
    this.set(key, value);
  }

  /** Claude Code follows a growing page after one scroll to its end. */
  finishPage(live?: LivePage) {
    const move = this.navigated || this.following?.key !== live?.key;
    this.navigated = false;
    this.following = live;
    if (move) this.scroll(live ? "end" : "start");
  }

  /** The host releases the scroll position. Hold the same rows on screen. */
  pauseFollowing() {
    if (!this.following) return;
    const { key, last } = this.following;
    this.following = undefined;
    this.set(key, last);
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
