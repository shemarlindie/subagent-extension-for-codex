import { Button } from "../../../../shared/components/button/button.tsx";
import { IconButton } from "../../../../shared/components/button/icon-button.tsx";
import { ZOOM_STEPS, type Zoom } from "./use-image-zoom.ts";

type ImageZoomControlsProps = {
  zoom: Zoom;
  /** There is no image to zoom. */
  disabled: boolean;
  onZoom: (percent: number) => void;
};

/** Steps the gallery's zoom, shows its level, and resets it from there. */
export function ImageZoomControls({
  zoom,
  disabled,
  onZoom,
}: ImageZoomControlsProps) {
  const percent = Math.round(zoom.percent);
  const smaller = ZOOM_STEPS.findLast((step) => step < percent);
  const larger = ZOOM_STEPS.find((step) => step > percent) ?? percent * 2;

  return (
    <div className="image-gallery-zoom" role="group" aria-label="Zoom">
      <IconButton
        className="toolbar-icon-button"
        label="Zoom out"
        icon="minus"
        size={12}
        aria-disabled={disabled || !smaller}
        onClick={() => smaller && onZoom(smaller)}
      />
      <div className="image-gallery-zoom-level">
        <output>{percent}%</output>
        <Button
          variant="ghost"
          aria-label="Reset zoom"
          aria-disabled={disabled || percent === 100}
          onClick={() => onZoom(100)}
        >
          Reset
        </Button>
      </div>
      <IconButton
        className="toolbar-icon-button"
        label="Zoom in"
        icon="plus"
        size={12}
        aria-disabled={disabled || zoom.atLimit}
        onClick={() => onZoom(larger)}
      />
    </div>
  );
}
