/**
 * Animates the SVG's `moving` elements unless the user prefers reduced motion.
 * Interactive SVGs survive redraws but cannot appear inside buttons.
 */
export const motion = (keyframes: string, ms: number, easing: string) =>
  `<style>@media (prefers-reduced-motion: no-preference) { .moving { transform-origin: center; animation: move ${ms}ms ${easing} infinite } } @keyframes move { ${keyframes} }</style>`;
