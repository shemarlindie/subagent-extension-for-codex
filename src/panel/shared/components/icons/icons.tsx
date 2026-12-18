/// <reference types="vite/client" />

import type { SVGProps } from "react";

interface IconDefinition {
  artwork: string;
  strokeWidth: number;
}

// Keep the typed icon names aligned with the SVG filenames under assets/icons.
// Scale each SVG so its stroked artwork fills the 24px viewBox, scaling the
// stroke width to match, and choose the rendered size at the call site.
const ICON_NAMES = [
  "plus",
  "worker",
  "child-agent",
  "child-agent-finished",
  "child-agent-interrupted",
  "child-agent-unknown",
  "user-round",
  "quiet-constellation",
  "eye",
  "eye-off",
  "code",
  "flask",
  "arrows-horizontal",
  "shield-check",
  "settings",
  "expand",
  "expand-diagonal",
  "more-horizontal",
  "more-vertical",
  "more-circle",
  "refresh",
  "arrow-up-circle",
  "arrow-up-right",
  "check-circle",
  "check-circle-filled",
  "circle-dashed",
  "circle-progress",
  "play",
  "pause",
  "check",
  "close",
  "minus",
  "stop",
  "clock",
  "timer",
  "timer-off",
  "timer-dashed",
  "help",
  "info",
  "alert-triangle",
  "search",
  "glasses",
  "git-merge",
  "git-off",
  "git-commit-off",
  "archive",
  "archive-view",
  "pin",
  "pin-off",
  "diff-search",
  "clipboard-check",
  "task-details",
  "task-card",
  "inspector-panel",
  "sidebar",
  "sidebar-filled",
  "handoff",
  "pencil",
  "pencil-simple",
  "circle",
  "dot",
  "chevron-down",
  "triangle-down",
  "bug",
  "copy",
  "external-link",
  "download",
  "enter",
  "reply",
  "paper-plane",
  "stop-solid",
  "folder",
  "folder-x",
  "image",
  "image-off",
  "file",
  "file-diff",
  "file-code",
  "file-text",
  "note",
  "paperclip",
  "message",
  "sliders",
  "diff",
  // The task list resizer draws its own narrower grip inline.
  "grip-vertical",
  "grip-vertical-double",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

const iconSources: Partial<Record<string, string>> = import.meta.glob<string>(
  "../../../../../assets/icons/*.svg",
  {
    eager: true,
    query: "?raw",
    import: "default",
  },
);

// The wrapper owns sizing and theming; each file supplies artwork and its default stroke width.
function parseIcon(source: string): IconDefinition {
  const openingTagEnd = source.indexOf(">");
  const closingTagStart = source.lastIndexOf("</svg>");
  const strokeWidth = source.match(/\bstroke-width="([^"]+)"/)?.[1];

  if (
    openingTagEnd < 0 ||
    closingTagStart <= openingTagEnd ||
    strokeWidth === undefined
  ) {
    throw new Error("Invalid SVG icon asset");
  }

  return {
    artwork: source.slice(openingTagEnd + 1, closingTagStart).trim(),
    strokeWidth: Number(strokeWidth),
  };
}

type IconCatalog = { [Name in IconName]: IconDefinition };

export const ICONS = Object.fromEntries(
  ICON_NAMES.map((name) => {
    const source = iconSources["../../../../../assets/icons/" + name + ".svg"];

    if (source === undefined) {
      throw new Error("Missing SVG icon asset: " + name);
    }

    return [name, parseIcon(source)];
  }),
) as IconCatalog;

type SvgProps = Omit<
  SVGProps<SVGSVGElement>,
  | "children"
  | "dangerouslySetInnerHTML"
  | "name"
  | "viewBox"
  | "width"
  | "height"
  | "strokeWidth"
>;

export interface IconProps extends SvgProps {
  name: IconName;
  /** Overrides the catalog size with a square of this many px. */
  size?: number;
  /** Overrides the catalog stroke width. */
  strokeWidth?: number;
  /** Accessible name. Without one the icon is hidden from assistive tech. */
  label?: string;
}

function escapeXmlText(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function Icon({ name, size, strokeWidth, label, ...rest }: IconProps) {
  const def: IconDefinition = ICONS[name];

  const artwork = label
    ? "<title>" + escapeXmlText(label) + "</title>" + def.artwork
    : def.artwork;

  return (
    <svg
      viewBox="0 0 24 24"
      width={size ?? 16}
      height={size ?? 16}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth ?? def.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      dangerouslySetInnerHTML={{ __html: artwork }}
      {...rest}
    />
  );
}
