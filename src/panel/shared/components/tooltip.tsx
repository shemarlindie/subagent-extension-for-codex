import { Tooltip } from "@base-ui/react/tooltip";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

interface TooltipWrapperProps {
  label: string;
  /** Formatted popup text, padded more, when the plain `label` isn't enough. */
  content?: ReactNode;
  children: ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Names the trigger, `label` by default. `null` keeps its own name, for text. */
  triggerLabel?: string | null;
  /** Keeps the tooltip closed. */
  disabled?: boolean;
  popupClassName?: string;
  arrow?: boolean;
  sideOffset?: number;
}

export function TooltipWrapper({
  label,
  content,
  children,
  open: controlledOpen,
  onOpenChange,
  triggerLabel,
  disabled,
  popupClassName,
  arrow = false,
  sideOffset = 6,
}: TooltipWrapperProps) {
  const popup = useRef<HTMLDivElement>(null);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;

  const changeOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next);
      else onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );

  // A scroll moves the trigger away from its tooltip, so close at once. Capture
  // catches scrolling in any container, since scroll events do not bubble.
  // Scrolling a long popup's own text keeps it open.
  useEffect(() => {
    if (!open) return;

    const close = (event: Event) => {
      if (popup.current?.contains(event.target as Node)) return;
      changeOpen(false);
    };

    document.addEventListener("scroll", close, {
      capture: true,
      passive: true,
    });

    return () =>
      document.removeEventListener("scroll", close, { capture: true });
  }, [changeOpen, open]);

  return (
    <Tooltip.Root open={open} onOpenChange={changeOpen} disabled={disabled}>
      <Tooltip.Trigger
        delay={250}
        aria-label={triggerLabel === null ? undefined : (triggerLabel ?? label)}
        render={children}
      />
      {/* Mounted only while open: a closing popup would otherwise linger through its exit state. */}
      {open && (
        <Tooltip.Portal>
          <Tooltip.Positioner
            className="tooltip-positioner"
            sideOffset={sideOffset}
          >
            <Tooltip.Popup
              ref={popup}
              className={[
                "tooltip-popup",
                content && "tooltip-popup-rich",
                popupClassName,
              ]
                .filter(Boolean)
                .join(" ")}
              role="tooltip"
            >
              {arrow && (
                <Tooltip.Arrow className="tooltip-arrow" aria-hidden="true" />
              )}
              {content ?? label}
            </Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      )}
    </Tooltip.Root>
  );
}
