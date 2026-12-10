import type { Host } from "./host.ts";

const STORE_KEY = "panel-storage";
const SAVE_DELAY_MS = 250;

/**
 * The panel's browser storage over the mod's own store, which lasts across
 * sessions. Reads come from memory, and writes save together after a pause.
 */
export async function localStorageOver(
  host: Pick<Host, "load" | "save" | "log">,
): Promise<Storage> {
  const saved = await host.load(STORE_KEY);

  const values = new Map<string, string>(
    saved && typeof saved === "object"
      ? Object.entries(saved as Record<string, string>)
      : [],
  );

  let timer: ReturnType<typeof setTimeout> | undefined;

  const save = () => {
    clearTimeout(timer);

    timer = setTimeout(() => {
      host
        .save(STORE_KEY, Object.fromEntries(values))
        .catch((error: unknown) =>
          host.log(`Could not save panel state: ${String(error)}`),
        );
    }, SAVE_DELAY_MS);
  };

  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      values.set(key, value);
      save();
    },
    removeItem(key) {
      if (values.delete(key)) save();
    },
    clear() {
      values.clear();
      save();
    },
  };
}
