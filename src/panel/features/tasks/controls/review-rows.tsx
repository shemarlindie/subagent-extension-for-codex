import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { TaskDeletionTarget } from "../../../../core/shared/tasks/deletion-contract.ts";
import { TaskDeletionTargetItem } from "./task-deletion-target.tsx";

type ReviewRowsProps = {
  items: (TaskDeletionTarget | string)[];
  search: string;
};

/** Keep focus and expanded details when a long review scrolls past them. */
export function ReviewRows({ items, search }: ReviewRowsProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<number>();
  const [expanded, setExpanded] = useState(new Map<string, boolean>());

  const rows = useVirtualizer({
    count: items.length,
    getScrollElement: () => viewport.current,
    estimateSize: () => (typeof items[0] === "string" ? 36 : 66),
    useAnimationFrameWithResizeObserver: true,
    getItemKey: useCallback(
      (index: number) => {
        const item = items[index];

        return typeof item === "string" ? item : (item?.id ?? index);
      },
      [items],
    ),
    overscan: 6,
    rangeExtractor: (range) => {
      const visible = defaultRangeExtractor(range);

      if (focused === undefined || focused >= range.count) return visible;

      return Array.from(new Set([...visible, focused])).sort((a, b) => a - b);
    },
  });

  useLayoutEffect(() => {
    viewport.current?.scrollTo(0, 0);
  }, [search]);

  return (
    <div
      className="review-scroll"
      ref={viewport}
      tabIndex={0}
      role="region"
      aria-labelledby="dialog-title"
    >
      <ul
        className="task-deletion-targets"
        style={{ height: rows.getTotalSize() }}
      >
        {rows.getVirtualItems().map(({ index, key, start }) => {
          const item = items[index];
          if (!item) return null;

          return (
            <li
              key={key}
              data-index={index}
              ref={rows.measureElement}
              style={{ top: start }}
              aria-posinset={index + 1}
              aria-setsize={items.length}
              onFocus={() => setFocused(index)}
              onBlur={() => setFocused(undefined)}
            >
              {typeof item === "string" ? (
                <code>{item}</code>
              ) : (
                <TaskDeletionTargetItem
                  task={item}
                  review={{
                    open: expanded.get(item.id) ?? items.length === 1,
                    onOpenChange: (value) =>
                      setExpanded(new Map(expanded).set(item.id, value)),
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
