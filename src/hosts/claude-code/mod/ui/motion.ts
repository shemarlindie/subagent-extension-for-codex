/**
 * A style that keeps a drawing's `class="moving"` part in motion. The app draws
 * most images anew on each update, so the motion starts at the point in its
 * cycle that the time calls for and never appears to restart.
 */
export const motion = (keyframes: string, ms: number, easing: string) =>
  `<style>@media (prefers-reduced-motion: no-preference) { .moving { transform-origin: center; animation: move ${ms}ms ${easing} -${Date.now() % ms}ms infinite } } @keyframes move { ${keyframes} }</style>`;
