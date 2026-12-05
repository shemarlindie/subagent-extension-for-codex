import { useMemo } from "react";

import { PreviewRows } from "../preview-rows.tsx";

type TableViewProps = {
  /** The header row first. */
  rows: string[][];
};

/**
 * A table of every row. Rows mount in bodies of 200 near the visible area,
 * so tables with tens of thousands of rows stay light in the DOM.
 */
export function TableView({ rows }: TableViewProps) {
  const head = rows[0] ?? [];

  // Ragged rows keep every cell; columns past the header have no name.
  const columns = useMemo(
    // A reduce, since spreading tens of thousands of rows overflows the stack.
    () =>
      Array.from({
        length: rows.reduce((most, row) => Math.max(most, row.length), 0),
      }),
    [rows],
  );

  return (
    <div className="table-view">
      <table>
        <thead>
          <tr>
            {columns.map((_, index) => (
              <th key={index}>{head[index] ?? ""}</th>
            ))}
          </tr>
        </thead>
        <PreviewRows rows={rows} tableBody>
          {(row, rowIndex) => (
            <tr key={rowIndex}>
              {columns.map((_, index) => (
                <td key={index}>{row[index] ?? ""}</td>
              ))}
            </tr>
          )}
        </PreviewRows>
      </table>
    </div>
  );
}
