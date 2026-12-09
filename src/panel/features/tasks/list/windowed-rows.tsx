import {
  defaultRangeExtractor,
  measureElement,
  useVirtualizer,
} from "@tanstack/react-virtual";
import {
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

import type { Task } from "../../../app/state/types.ts";

/** Lists with more loaded rows than this render only the rows near view. */
export const WINDOWED_ROW_LIMIT = 500;

/** A row's height before any row is measured. */
const ROW_ESTIMATE = 32;

type WindowedRowsProps = {
  tasks: Task[];
  scrollerRef: RefObject<HTMLElement | null>;
  /**
   * Tasks whose rows stay mounted out of view, such as the selected and the
   * focused one, so scrolling them into view and keyboard focus keep working.
   */
  keep: (string | undefined)[];
  /** A task to scroll into view once the run mounts, such as the open one. */
  reveal?: string;
  renderRow: (task: Task) => ReactNode;
};

/**
 * Renders a run of task rows, mounting only those near the scroller's view
 * and spacers of the same height for the rest. The run can sit anywhere in
 * the list, such as inside a project group under a sticky header.
 */
export function WindowedRows({
  tasks,
  scrollerRef,
  keep,
  reveal,
  renderRow,
}: WindowedRowsProps) {
  const startRef = useRef<HTMLDivElement>(null);
  // Where the run starts in the list's scrolled content, once measured.
  const [offset, setOffset] = useState<number>();
  // Rows share a height, so unmeasured rows take the last measured one.
  const rowSize = useRef(ROW_ESTIMATE);
  const revealed = useRef(false);
  const indexOf = (id?: string) => tasks.findIndex((task) => task.id === id);

  const kept = keep.flatMap((id) => {
    const index = indexOf(id);

    return index < 0 ? [] : [index];
  });

  const virtualizer = useVirtualizer({
    count: tasks.length,
    getScrollElement: () => scrollerRef.current,
    estimateSize: () => rowSize.current,
    measureElement: (element, entry, instance) => {
      const size = measureElement(element, entry, instance);

      if (size > 0) rowSize.current = size;

      return size;
    },
    getItemKey: (index) => tasks[index]?.id ?? index,
    scrollMargin: offset ?? 0,
    overscan: 10,
    rangeExtractor: (range) =>
      [...new Set([...defaultRangeExtractor(range), ...kept])].sort(
        (a, b) => a - b,
      ),
  });

  // Groups above the run open, close and grow, which moves it. Each list
  // render passes new rows, so this measures whenever the list changes, and
  // again whenever the content resizes, as it does while groups animate.
  useLayoutEffect(() => {
    const start = startRef.current;
    const scroller = scrollerRef.current;

    if (!start || !scroller) return;

    const measure = () => {
      const next =
        start.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop;

      setOffset((last) =>
        last === undefined || Math.abs(next - last) >= 1 ? next : last,
      );
    };

    measure();

    // Rendering before the browser paints keeps rows in place each frame.
    const observer = new ResizeObserver(() => flushSync(measure));

    for (const child of scroller.children) observer.observe(child);

    return () => observer.disconnect();
  }, [tasks, scrollerRef]);

  // The virtualizer keeps adjusting the scroll as the rows on the way are
  // measured, so the row lands in view.
  useLayoutEffect(() => {
    const index = indexOf(reveal);

    if (revealed.current || offset === undefined || index < 0) return;

    revealed.current = true;
    virtualizer.scrollToIndex(index, { align: "center" });
  });

  const start = offset ?? 0;
  const nodes: ReactNode[] = [];
  let end = start;

  for (const item of virtualizer.getVirtualItems()) {
    const task = tasks[item.index];

    if (!task) continue;

    if (item.start > end) {
      nodes.push(spacer(`gap-${item.key}`, item.start - end));
    }

    nodes.push(
      <div
        key={item.key}
        className="task-row-window"
        data-index={item.index}
        ref={virtualizer.measureElement}
      >
        {renderRow(task)}
      </div>,
    );

    end = item.end;
  }

  const after = start + virtualizer.getTotalSize() - end;

  return (
    <>
      <div ref={startRef} />
      {nodes}
      {after > 0 && spacer("after", after)}
    </>
  );
}

/**
 * The task whose row has focus, which a long list keeps mounted, and the
 * focus handler that tracks it. Short lists track nothing.
 */
export function useFocusedRow(windowed: boolean) {
  const [focused, setFocused] = useState<string>();

  const onFocus = windowed
    ? (event: FocusEvent<HTMLElement>) =>
        setFocused(
          event.target.closest<HTMLElement>("[data-task-row]")?.dataset.taskRow,
        )
    : undefined;

  return [focused, onFocus] as const;
}

const spacer = (key: string, height: number) => (
  <div key={key} aria-hidden="true" style={{ height }} />
);
