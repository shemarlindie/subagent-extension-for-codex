import type { SessionStateStore } from "../../app/state/session/session-state.ts";
import { isLoaded, type LoadedFile } from "./draft-file.ts";

/**
 * A draft's files once each has loaded, so a message sent or a task started
 * while one loads still goes out with it. Files added while waiting stay out.
 * Throws when one fails to load or is removed first.
 */
export function loadedFiles(
  session: SessionStateStore,
  scope: "task" | "newTask" | "delegate",
  id: string,
) {
  const current = () => session.get(scope, id).files ?? [];
  const ids = new Set(current().map((file) => file.id));

  return new Promise<LoadedFile[]>((resolve, reject) => {
    const check = () => {
      const files = current().filter((file) => ids.has(file.id));

      if (files.length < ids.size) {
        unsubscribe();

        reject(
          new Error(
            "An attached file failed to load or was removed. Nothing was sent.",
          ),
        );
      } else if (files.every(isLoaded)) {
        unsubscribe();
        resolve(files);
      }
    };

    const unsubscribe = session.subscribe(scope, id, check);
    check();
  });
}
