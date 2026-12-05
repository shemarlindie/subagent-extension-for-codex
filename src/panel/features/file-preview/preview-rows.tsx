import type { ReactNode } from "react";

import { LazyBlock } from "../../shared/components/lazy-block/lazy-block.tsx";

type Props<T> = {
  rows: T[];
  /** TableView renders the first row separately in its header. */
  tableBody?: boolean;
  children: (row: T, index: number) => ReactNode;
};

/** Builds only the rows near the reader, including their syntax highlighting or cells. */
export function PreviewRows<T>({ rows, tableBody, children }: Props<T>) {
  const blocks: ReactNode[] = [];
  const first = tableBody ? 1 : 0;
  // Before measurement: a source line is 11px at 1.6 line height, a table row includes padding.
  const height = tableBody ? 27 : 17.6;

  for (let start = first; start < rows.length; start += 200) {
    const end = Math.min(start + 200, rows.length);

    blocks.push(
      <LazyBlock
        key={start}
        as={tableBody ? "tbody" : "div"}
        eager={start === first}
        estimate={(end - start) * height}
      >
        {() =>
          rows
            .slice(start, end)
            .map((row, index) => children(row, start + index))
        }
      </LazyBlock>,
    );
  }

  return blocks;
}
