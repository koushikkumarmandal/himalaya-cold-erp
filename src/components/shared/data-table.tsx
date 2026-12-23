"use client";

import * as React from "react";
import {
  flexRender, getCoreRowModel, getPaginationRowModel, getSortedRowModel, useReactTable,
  type ColumnDef, type PaginationState, type SortingState, type Updater,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SelectNative } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableSkeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/form";

type Meta = { className?: string; align?: "left" | "right" | "center" };

export type DataTableProps<TData> = {
  columns: ColumnDef<TData, any>[];
  data: TData[];
  loading?: boolean;
  toolbar?: React.ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  onRowClick?: (row: TData) => void;
  rowClassName?: (row: TData) => string | undefined;
  initialSorting?: SortingState;
  /** Server pagination mode: pass all these props. Omit for client-side pagination. */
  total?: number;
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  clientPageSize?: number;
  compact?: boolean;
};

export function DataTable<TData>({
  columns, data, loading, toolbar, emptyTitle = "No records found", emptyDescription = "Try changing the filters or add a new record.",
  emptyAction, onRowClick, rowClassName, initialSorting = [], total, page, pageSize, onPageChange, onPageSizeChange, clientPageSize = 10, compact,
}: DataTableProps<TData>) {
  const manual = total !== undefined && page !== undefined && pageSize !== undefined && onPageChange !== undefined;
  const [sorting, setSorting] = React.useState<SortingState>(initialSorting);
  const [clientPagination, setClientPagination] = React.useState<PaginationState>({ pageIndex: 0, pageSize: clientPageSize });
  const pagination: PaginationState = manual ? { pageIndex: Math.max(0, page - 1), pageSize } : clientPagination;

  const table = useReactTable({
    data,
    columns,
    state: { sorting, pagination },
    manualPagination: manual,
    pageCount: manual ? Math.max(1, Math.ceil(total / pageSize)) : undefined,
    onSortingChange: setSorting,
    onPaginationChange: (updater: Updater<PaginationState>) => {
      const next = typeof updater === "function" ? updater(pagination) : updater;
      if (manual) {
        const newPage = next.pageIndex + 1;
        if (next.pageSize !== pageSize) onPageSizeChange?.(next.pageSize);
        else if (newPage !== page) onPageChange?.(newPage);
      } else {
        setClientPagination(next);
      }
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    ...(manual ? {} : { getPaginationRowModel: getPaginationRowModel() }),
  });

  const rows = table.getRowModel().rows;
  const pageCount = manual ? Math.max(1, Math.ceil(total / pageSize)) : Math.max(1, table.getPageCount());
  const currentPage = manual ? page : pagination.pageIndex + 1;
  const totalRows = manual ? total : table.getPrePaginationRowModel().rows.length;
  const from = totalRows === 0 ? 0 : (currentPage - 1) * pagination.pageSize + 1;
  const to = Math.min(totalRows, currentPage * pagination.pageSize);

  return (
    <div>
      {toolbar && <div className="flex flex-col gap-3 border-b border-border/70 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">{toolbar}</div>}
      {loading && data.length === 0 ? (
        <TableSkeleton rows={6} cols={Math.min(6, Math.max(3, columns.length))} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<Inbox className="size-5" />} title={emptyTitle} description={emptyDescription} action={emptyAction} />
      ) : (
        <div className={cn("relative overflow-x-auto", loading && "opacity-60")}>
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((hg) => (
                <TableRow key={hg.id} className="bg-muted/30 hover:bg-muted/30">
                  {hg.headers.map((header) => {
                    const meta = header.column.columnDef.meta as Meta | undefined;
                    const canSort = header.column.getCanSort() && header.column.id !== "select" && header.column.id !== "actions";
                    return (
                      <TableHead key={header.id} className={cn("px-3", compact ? "h-9" : "h-11", meta?.className)}>
                        {header.isPlaceholder ? null : canSort ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className={cn("inline-flex items-center gap-1.5 rounded-sm text-[11px] font-semibold uppercase tracking-wider transition-colors hover:text-foreground", header.column.getIsSorted() && "text-primary")}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {header.column.getIsSorted() === "asc" ? <ArrowUp className="size-3" /> : header.column.getIsSorted() === "desc" ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />}
                          </button>
                        ) : (
                          flexRender(header.column.columnDef.header, header.getContext())
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow
                  key={row.id}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                  className={cn(onRowClick && "cursor-pointer", rowClassName?.(row.original))}
                >
                  {row.getVisibleCells().map((cell) => {
                    const meta = cell.column.columnDef.meta as Meta | undefined;
                    return (
                      <TableCell key={cell.id} className={cn(compact ? "px-3 py-2" : "px-3 py-3", meta?.className)}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {totalRows > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-border/70 px-4 py-3 text-sm sm:flex-row">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span>Showing <span className="font-semibold text-foreground">{from.toLocaleString("en-IN")}–{to.toLocaleString("en-IN")}</span> of <span className="font-semibold text-foreground">{totalRows.toLocaleString("en-IN")}</span></span>
            <span className="hidden items-center gap-1.5 sm:inline-flex">
              <span>Rows</span>
              <SelectNative
                value={String(pagination.pageSize)}
                onChange={(e) => table.setPageSize(Number(e.target.value))}
                className="h-7 w-[68px] px-2 pr-6 text-xs"
                aria-label="Rows per page"
              >
                {[10, 20, 25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </SelectNative>
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon-sm" onClick={() => table.setPageIndex(0)} disabled={currentPage <= 1} aria-label="First page"><ChevronsLeft /></Button>
            <Button variant="outline" size="icon-sm" onClick={() => table.previousPage()} disabled={currentPage <= 1} aria-label="Previous page"><ChevronLeft /></Button>
            <span className="px-2.5 text-xs font-medium tabular-nums text-muted-foreground">Page {currentPage} of {pageCount}</span>
            <Button variant="outline" size="icon-sm" onClick={() => table.nextPage()} disabled={currentPage >= pageCount} aria-label="Next page"><ChevronRight /></Button>
            <Button variant="outline" size="icon-sm" onClick={() => table.setPageIndex(pageCount - 1)} disabled={currentPage >= pageCount} aria-label="Last page"><ChevronsRight /></Button>
          </div>
        </div>
      )}
    </div>
  );
}
