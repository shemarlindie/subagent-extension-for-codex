import { IconButton } from "../button/icon-button.tsx";

type StepNavProps<T> = {
  /** Names the navigation landmark, such as "Changed files". */
  label: string;
  /** Names one item in the step buttons' tooltips, such as "file". */
  noun: string;
  index: number;
  items: readonly T[];
  onStep: (item: T) => void;
};

/**
 * The item's position with previous and next buttons that wrap at either end.
 * Its controls keep their places as items switch.
 */
export function StepNav<T>({
  label,
  noun,
  index,
  items,
  onStep,
}: StepNavProps<T>) {
  if (index < 0) return null;
  const count = items.length;

  const step = (offset: number) => {
    const item = items[(index + offset + count) % count];
    if (item !== undefined) onStep(item);
  };

  return (
    <nav className="step-nav" aria-label={label}>
      {/* Focus stays on the step buttons, so announce where they led. */}
      <span className="step-nav-position" aria-live="polite">
        <span style={{ width: `${String(count).length}ch` }}>{index + 1}</span>
        {" / "}
        {count}
      </span>
      {/* A lone item has nowhere to step to. */}
      {count > 1 && (
        <>
          <IconButton
            className="toolbar-icon-button step-nav-step"
            data-direction="previous"
            label={`Previous ${noun}`}
            icon="chevron-down"
            size={14}
            onClick={() => step(-1)}
          />
          <IconButton
            className="toolbar-icon-button step-nav-step"
            data-direction="next"
            label={`Next ${noun}`}
            icon="chevron-down"
            size={14}
            onClick={() => step(1)}
          />
        </>
      )}
    </nav>
  );
}
