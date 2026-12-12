/** The strings saved under `key`, or none when browser storage can't supply them. */
export function storedStrings(key: string, storage?: Storage) {
  try {
    const saved: unknown = JSON.parse(
      (storage ?? localStorage).getItem(key) ?? "[]",
    );

    return new Set(
      Array.isArray(saved)
        ? saved.filter((item): item is string => typeof item === "string")
        : [],
    );
  } catch {
    return new Set<string>();
  }
}

/** Saves `strings` under `key` wherever browser storage is available. */
export function saveStrings(
  key: string,
  strings: ReadonlySet<string>,
  storage?: Storage,
) {
  try {
    (storage ?? localStorage).setItem(key, JSON.stringify([...strings]));
  } catch {
    // The caller's state still lasts for this session.
  }
}
