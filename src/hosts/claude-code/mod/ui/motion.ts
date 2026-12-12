/**
 * A style that keeps a drawing's `class="moving"` part in motion. Mark its Svg
 * `isInteractive`: the app keeps those across updates, while any other image is
 * drawn anew and starts over. A button can't hold one.
 */
export const motion = (keyframes: string, ms: number, easing: string) =>
  `<style>@media (prefers-reduced-motion: no-preference) { .moving { transform-origin: center; animation: move ${ms}ms ${easing} infinite } } @keyframes move { ${keyframes} }</style>`;
