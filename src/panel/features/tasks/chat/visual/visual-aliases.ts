/** Claude Code's token names, which workers also use, mapped onto ours. */
export const TOKEN_ALIASES = [
  "--text-primary: var(--text);",
  "--text-secondary: var(--muted);",
  "--text-muted: var(--muted);",
  "--surface-0: var(--surface);",
  "--surface-1: var(--background);",
  "--surface-2: var(--background);",
  "--bg-neutral: var(--fill);",
  "--border-strong: color-mix(in srgb, var(--text) 25%, transparent);",
  ...["accent", "success", "warning", "danger"].map((role) => {
    // The soft success green is too light for small text, so its text color
    // mixes in the text color.
    const text =
      role === "success"
        ? "color-mix(in srgb, var(--success) 70%, var(--text))"
        : `var(--${role})`;

    return `--text-${role}: ${text}; --border-${role}: var(--${role}); --bg-${role}: color-mix(in srgb, var(--${role}) 15%, transparent);`;
  }),
].join(" ");
