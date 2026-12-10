/** Keeps up to `limit` values, dropping the least recently used. */
export class LruCache<K, V extends object> {
  // A map keeps insertion order, so each use reinserts its key at the end.
  private entries = new Map<K, V>();

  constructor(private readonly limit: number) {}

  get(key: K): V | undefined {
    const value = this.entries.get(key);
    if (value) this.set(key, value);

    return value;
  }

  set(key: K, value: V) {
    this.entries.delete(key);
    this.entries.set(key, value);

    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.limit) break;
      this.entries.delete(oldest);
    }
  }
}
