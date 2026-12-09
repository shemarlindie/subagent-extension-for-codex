import { showsReadCompleted } from "./selectors.ts";
import { pagesAfter, unloadedCounts, type ListArgs } from "./task-list-read.ts";
import type { Snapshot, TaskList } from "./types.ts";

/** How long typing in the search box pauses before the list reads its matches. */
const SEARCH_READ_DELAY_MS = 250;

interface ReadCompletedPagingContext {
  snapshot(): Snapshot;
  closed(): boolean;
  patch(patch: Partial<Snapshot>): void;
  /** Reads the panel's view again. */
  refresh(): void;
}

/**
 * Decides when the list reads read completed tasks again: for a filter that
 * shows ones it left out, for the next page, and for a search once typing
 * pauses.
 */
export class ReadCompletedPaging {
  private searchTimer?: ReturnType<typeof setTimeout>;
  /** Whether the last list read paged read completed tasks or left them out. */
  private listed?: "page" | "none";

  constructor(private context: ReadCompletedPagingContext) {}

  /** The state a list read sets, from the arguments it was made with. */
  accept(args: ListArgs, list: TaskList): Partial<Snapshot> {
    this.listed = args.read_completed;
    const pages = this.context.snapshot().readCompletedPages;

    return {
      readCompleted: unloadedCounts(list.read_completed),
      readCompletedMatching: unloadedCounts(list.read_completed_matching),
      readCompletedPages: pagesAfter(pages, args, list),
    };
  }

  /** The state a new scope starts from: the first page, under the same search. */
  reset(): Partial<Snapshot> {
    this.listed = undefined;

    return {
      readCompleted: undefined,
      readCompletedMatching: undefined,
      readCompletedPages: {
        search: this.context.snapshot().readCompletedPages.search,
      },
    };
  }

  /** Sends the search box's text to the list read once typing pauses, or at once when cleared. */
  searchChanged() {
    clearTimeout(this.searchTimer);

    if (this.context.snapshot().search) {
      this.searchTimer = setTimeout(() => this.search(), SEARCH_READ_DELAY_MS);
    } else {
      this.search();
    }
  }

  /** Sends the search box's text to the list read, which pages its matches from the first. */
  search() {
    const { search, readCompleted, readCompletedPages } =
      this.context.snapshot();

    if (this.context.closed() || readCompletedPages.search === search) return;
    this.context.patch({ readCompletedPages: { search } });

    // A list that left nothing out already holds every match.
    if (readCompleted || readCompletedPages.search) this.context.refresh();
  }

  /** Loads the next page of a project's read completed tasks. */
  showMore(repository: string) {
    const pages = this.context.snapshot().readCompletedPages;
    if (pages.loading) return;
    const loading = { ...pages, loading: repository };

    this.context.patch({ readCompletedPages: loading });
    this.context.refresh();
  }

  /** Reads the list again when it now shows read completed tasks it left out. */
  loadShown() {
    const state = this.context.snapshot();

    if (
      state.readCompleted &&
      this.listed !== "page" &&
      showsReadCompleted(state)
    ) {
      this.context.refresh();
    }
  }

  dispose() {
    clearTimeout(this.searchTimer);
  }
}
