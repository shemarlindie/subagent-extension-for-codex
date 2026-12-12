import type { Host } from "./host.ts";

const PREFIX = "panel:";
const SAVE_DELAY_MS = 250;

/**
 * The panel's browser storage over the mod's own store, which lasts across
 * sessions. Reads come from memory, and changes save together after a pause.
 * Each item has its own store key, so a session that saves one leaves the
 * items other sessions saved alone.
 */
export async function localStorageOver(
  host: Pick<Host, "storedKeys" | "load" | "save" | "forget" | "log">,
): Promise<Storage> {
  const values = new Map<string, string>();

  await Promise.all(
    (await host.storedKeys()).map(async (key) => {
      const value = key.startsWith(PREFIX) && (await host.load(key));

      if (typeof value === "string") {
        values.set(key.slice(PREFIX.length), value);
      }
    }),
  );

  const changed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const write = () => {
    for (const key of changed) {
      const value = values.get(key);

      const written =
        value === undefined
          ? host.forget(PREFIX + key)
          : host.save(PREFIX + key, value);

      written.catch((error: unknown) =>
        host.log(`Could not save panel state: ${String(error)}`),
      );
    }

    changed.clear();
  };

  const save = (key: string) => {
    changed.add(key);
    clearTimeout(timer);
    timer = setTimeout(write, SAVE_DELAY_MS);
  };

  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      values.set(key, value);
      save(key);
    },
    removeItem(key) {
      if (values.delete(key)) save(key);
    },
    clear() {
      const keys = [...values.keys()];
      values.clear();
      keys.forEach(save);
    },
  };
}
