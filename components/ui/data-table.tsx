"use client"

// Defines a generic client-rendered data table primitive.
import * as React from "react"

export type DataTableColumn<T> = {
  header: string
  accessor: keyof T
}

export function DataTable<T extends Record<string, unknown>>({
  columns,
  data,
}: {
  columns: Array<DataTableColumn<T>>
  data: T[]
}) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full text-sm tabular-nums">
        <thead className="border-b border-border bg-muted/60">
          <tr>
            {columns.map((column) => (
              <th
                key={column.header}
                scope="col"
                className="h-9 px-3 text-left text-xs font-medium whitespace-nowrap text-muted-foreground"
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, rowIndex) => (
            <tr
              key={rowIndex}
              className={`border-b border-border transition-colors last:border-0 hover:bg-accent/50 ${
                rowIndex % 2 === 1 ? "bg-muted/30" : ""
              }`}
            >
              {columns.map((column) => (
                <td key={column.header} className="px-3 py-2">
                  {String(row[column.accessor] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
