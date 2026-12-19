import type { LocalState } from "../../runtime/local-state.ts";
import { view } from "../../ui/view.ts";

/** The task list's own pages, which open in its place. */
export type ListPage = "list" | "search" | "manage" | "archived" | "usage";

type ListView = {
  page: ListPage;
  /** Where Back returns, when the page opens from more than one place. */
  from?: ListPage;
};

// Unprefixed, so the page survives a task or Settings in between.
const KEY = "task-list:view";

/** Search stays open until the user chooses to leave. */
export const editingList = (local: LocalState) =>
  local.get<ListView>(KEY)?.page === "search";

/** The list page open now. A search left from an earlier session opens Search. */
export function listView(): ListView {
  const { local, state } = view();
  const current = local.get<ListView>(KEY, { page: "list" });

  return current.page === "list" && state.search ? { page: "search" } : current;
}

/** Opens a list page from the top, remembering the current page for Back. */
export function openListPage(page: ListPage, from?: ListPage) {
  view().local.navigate(KEY, { page, ...(from ? { from } : {}) });
}

/** Returns from a list page to the one it opened from. */
export const leaveListPage = () => openListPage(listView().from ?? "list");
