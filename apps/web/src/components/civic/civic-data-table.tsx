import type { ReactNode } from "react";

export interface CivicDataTableColumn {
  key: string;
  header: ReactNode;
}

export interface CivicDataTableRow {
  key: string;
  cells: ReactNode[];
}

export interface CivicDataTableProps {
  /** Accessible name of the scrollable region. */
  label: string;
  caption: string;
  columns: CivicDataTableColumn[];
  rows: CivicDataTableRow[];
}

/**
 * A data table that scrolls inside its own region, never the page.
 * Callers render their own empty state when there are no rows.
 */
export function CivicDataTable({
  label,
  caption,
  columns,
  rows,
}: CivicDataTableProps) {
  if (rows.length === 0) return null;
  return (
    <div className="table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table className="data-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, index) => (
                <td key={columns[index]?.key ?? index}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
