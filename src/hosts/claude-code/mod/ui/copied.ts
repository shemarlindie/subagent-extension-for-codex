import type { RenderSurface } from "claude-code";

import type { IconName } from "./icon.tsx";
import { redrawAt, view } from "./view.ts";

/** How long a copy button shows that it copied, as in the Codex panel. */
const COPIED_MS = 1500;

/** Copies text, then shows the button with `id` as copied for a moment. */
export const copyPress =
  (id: string, text: string) => async (surface: RenderSurface) => {
    const { host, local } = view();
    await host.copy(text, surface);
    local.set(`copied:${id}`, Date.now());
  };

/** Whether the button with `id` just copied, redrawing once that ends. */
function justCopied(id: string) {
  const at = view().local.get<number>(`copied:${id}`);
  if (!at || Date.now() >= at + COPIED_MS) return false;
  redrawAt(at + COPIED_MS);

  return true;
}

/** A copy button's icon: a check just after it copied. */
export const copyIcon = (id: string): IconName =>
  justCopied(id) ? "check" : "copy";

/** A text copy button's label: "Copied" just after it copied. */
export const copyLabel = (id: string, label: string) =>
  justCopied(id) ? "Copied" : label;
