import type { Worker } from "./types.ts";

const WORKERS_FRESH_MS = 5 * 60_000;

/** Check unready workers on each refresh so installation changes appear promptly. */
export const workersStale = (workers: Worker[], readAt: number) =>
  !workers.length ||
  workers.some((worker) => worker.readiness?.ready === false) ||
  Date.now() - readAt >= WORKERS_FRESH_MS;
