import type { ComposerDraftPersistence } from "../session/session-state.ts";
import { deferredSave, readString, writeString } from "./browser-storage.ts";

const PREFIX = "subagent-extension-for-codex.composer.v1.";

/** Keeps message text private to this browser, with a flush before page teardown. */
export function browserComposerDrafts(
  storage?: Storage,
): ComposerDraftPersistence & {
  flush(): void;
} {
  const pending = new Map<string, string>();
  const save = deferredSave();
  const keyFor = (scope: string, id: string) => `${PREFIX}${scope}.${id}`;

  const read = (scope: "task" | "newTask", id: string) => {
    const key = keyFor(scope, id);

    return pending.get(key) ?? readString(storage, key) ?? "";
  };

  const writePending = () => {
    for (const [key, text] of pending) writeString(storage, key, text);

    pending.clear();
  };

  return {
    read,
    write(scope, id, text) {
      if (read(scope, id) === text) return;
      pending.set(keyFor(scope, id), text);
      save.schedule(writePending);
    },
    flush: save.flush,
  };
}
