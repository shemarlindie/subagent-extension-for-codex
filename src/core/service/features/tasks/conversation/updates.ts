import { setTimeout as sleep } from "node:timers/promises";

import type { DraftUpdate } from "../../../../shared/tasks/conversation/drafts.ts";
import { busyStatuses } from "../../../../shared/tasks/model.ts";
import type { PanelTaskList } from "../../../../shared/tasks/task-list.ts";
import type { PreviewTarget } from "../../../../shared/tasks/task-previews.ts";
import type { Store } from "../storage/store.ts";
import type { Drafts } from "./drafts.ts";
import { conversationPreviews } from "./task-previews.ts";

/** The draft a panel shows, and how much of it the panel already has. */
type DraftTarget = {
  task_id: string;
  message_id?: string;
  after_length: number;
};

export type UpdateRequest = {
  /** The revision the panel last saw; without one, the wait returns at once. */
  after?: string;
  draft?: DraftTarget;
  previews?: PreviewTarget;
  wait_ms: number;
  /** Names this wait, so a later wait can replace it. */
  wait_id?: string;
  /** The panel's previous wait, which this one ends. */
  replaces?: string;
};

/** How long a replacement that arrived first waits for the wait it replaces. */
const EARLY_REPLACEMENT_MS = 30000;

/**
 * The update waits in flight, so a wait can end the one it replaces. Ids are
 * kept per owner, so a wait never ends another owner's.
 */
export class UpdateWaits {
  private held = new Map<string, AbortController>();
  /** Replaced waits that hadn't arrived yet. */
  private early = new Set<string>();

  /**
   * Holds the request's wait until the returned function releases it, and
   * ends the wait it replaces. Aborts `ended` when a later wait replaces it.
   */
  hold(
    owner: string,
    { wait_id, replaces }: UpdateRequest,
    ended: AbortController,
  ) {
    if (replaces !== undefined) this.replace(`${owner}\n${replaces}`);
    if (wait_id === undefined) return () => {};
    const key = `${owner}\n${wait_id}`;
    if (this.early.delete(key)) ended.abort();
    this.held.set(key, ended);

    return () => {
      if (this.held.get(key) === ended) this.held.delete(key);
    };
  }

  private replace(key: string) {
    const held = this.held.get(key);

    if (held) {
      held.abort();

      return;
    }

    this.early.add(key);
    setTimeout(() => this.early.delete(key), EARLY_REPLACEMENT_MS).unref();
  }
}

/**
 * Reads the panel's view. It may wait for reads that can't run in one
 * synchronous section, then returns a function that reads the rest
 * synchronously.
 */
type ViewReader<V> = () => Promise<() => V>;

/**
 * Waits for something the panel should show: the owner's revision differs
 * from `after`, the draft target's draft grew, became another message or
 * cleared, its turn ended, or a later wait replaced this one. Returns the
 * current revision, and the draft when a target was given, as soon as any of
 * these happens or the wait runs out.
 * With `view`, it also returns the view, unless only the draft changed.
 */
export async function waitForUpdates<V extends { list: PanelTaskList }>(
  store: Store,
  drafts: Drafts,
  waits: UpdateWaits,
  owner: string,
  request: UpdateRequest,
  view?: ViewReader<V>,
) {
  const known = await waitForChange(store, drafts, waits, owner, request);
  const { after, previews: preview } = request;
  const readView = await view?.();
  // The rest reads in one synchronous section, so it all matches the revision.
  const revision = store.revision(owner);

  const task = known && store.find(known.task_id, owner);

  const draftOnly =
    revision === after && task && drafts.differs(task.id, known);

  const panel = !draftOnly ? readView?.() : undefined;

  const previews =
    preview && (!preview.hash || after !== revision)
      ? conversationPreviews(store, owner, preview, panel?.list.tasks)
      : undefined;

  return {
    revision,
    ...(panel && { view: panel }),
    ...(previews && { previews }),
    ...(known && {
      draft: (task && drafts.get(task.id)) ?? null,
      running: task ? busyStatuses.includes(task.status) : false,
    }),
  };
}

/** Hold only while every requested part is current. */
async function waitForChange(
  store: Store,
  drafts: Drafts,
  waits: UpdateWaits,
  owner: string,
  request: UpdateRequest,
) {
  const { after, draft: target, wait_ms, previews: preview } = request;
  const changed = new AbortController();

  const known = target && {
    task_id: target.task_id,
    message_id: target.message_id,
    length: target.after_length,
  };

  const onChange = (changedOwner?: string) => {
    if (changedOwner === undefined || changedOwner === owner) changed.abort();
  };

  const onDraft = (update: DraftUpdate, draftOwner: string) => {
    if (
      owner === draftOwner &&
      known?.task_id === update.task_id &&
      drafts.differs(update.task_id, known)
    ) {
      changed.abort();
    }
  };

  // Both owner changes and updates to the selected draft end the same wait.
  if (known) store.bus.on("draft", onDraft);
  store.bus.on("change", onChange);
  const release = waits.hold(owner, request, changed);

  try {
    if (
      wait_ms > 0 &&
      after === store.revision(owner) &&
      (!preview || preview.hash) &&
      (!known ||
        (store.find(known.task_id, owner) &&
          !drafts.differs(known.task_id, known)))
    ) {
      await sleep(wait_ms, undefined, { signal: changed.signal }).catch(
        () => {},
      );
    }
  } finally {
    release();
    store.bus.off("change", onChange);
    if (known) store.bus.off("draft", onDraft);
  }

  return known;
}
