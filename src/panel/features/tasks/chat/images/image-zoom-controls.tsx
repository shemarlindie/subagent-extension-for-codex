import { Button } from "../../../../shared/components/button/button.tsx";
import { IconButton } from "../../../../shared/components/button/icon-button.tsx";
import type { ImageZoom } from "./use-image-zoom.ts";

type ImageZoomControlsProps = {
  zoom: ImageZoom;
  /** There is no image to zoom. */
  disabled: boolean;
  onZoom: (percent: number) => void;
};

/** Steps the gallery's zoom, shows its level, and resets it from there. */
export function ImageZoomControls({
  zoom: { percent, fit, smaller, larger },
  disabled,
  onZoom,
}: ImageZoomControlsProps) {
  const level = `${Math.round(percent)}%`;
  const fits = level === `${Math.round(fit)}%`;

  return (
    <div className="image-gallery-zoom" role="group" aria-label="Zoom">
      <IconButton
        className="toolbar-icon-button"
        label="Zoom out"
        icon="minus"
        size={12}
        aria-disabled={disabled || !smaller}
        aria-keyshortcuts="-"
        onClick={() => smaller && onZoom(smaller)}
      />
      <div className="image-gallery-zoom-level">
        <output>{fits && level !== "100%" ? "Fit" : level}</output>
        <Button
          variant="ghost"
          aria-label="Reset zoom"
          aria-disabled={disabled || fits}
          aria-keyshortcuts="0"
          onClick={() => onZoom(fit)}
        >
          Reset
        </Button>
      </div>
      <IconButton
        className="toolbar-icon-button"
        label="Zoom in"
        icon="plus"
        size={12}
        aria-disabled={disabled || !larger}
        aria-keyshortcuts="Plus"
        onClick={() => larger && onZoom(larger)}
      />
    </div>
  );
}
