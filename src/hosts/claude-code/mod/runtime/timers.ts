import type { EngineInterface, Timer } from "claude-code";

type Schedule = (callback: () => void, ms: number) => Timer;

export let setTimeout: Schedule;
export let setInterval: Schedule;

/** Bind the mod bundle's timer functions before the panel starts. */
export function bindTimers($: EngineInterface) {
  setTimeout = (callback, ms) => $.clock.after(ms, callback);
  setInterval = (callback, ms) => $.clock.every(ms, callback);
}

export function clearTimeout(timer?: Timer) {
  timer?.cancel();
}

export { clearTimeout as clearInterval };
