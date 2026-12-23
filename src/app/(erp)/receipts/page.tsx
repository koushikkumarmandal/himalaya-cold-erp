"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Printer, RefreshCw, Search } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useListQuery } from "@/hooks/use-list";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/form";
import { DocumentLinks } from "@/components/shared/document-buttons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { fmt } from "@/lib/format";
import type { ListResponse } from "@/lib/api";

type ReceiptRow = {
  id: number; receiptNumber: string; type: string; farmerId: number | null; farmerName: string | null; farmerCode: string | null; bondId: number | null;
  bondNumber: string | null; amount: number; paymentMethod: string | null; transactionDate: string; description: string | null; printCount: number; paymentId: number | null;
};

const TYPES = ["advance", "final_payment", "other_payment", "deposit", "loading", "unloading", "loan_disbursement", "loan_repayment"];

export default function ReceiptsPage() {
  const [type, setType] = React.useState("");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const list = useListQuery({ type: type || undefined, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined });
  const { data, error, isLoading, isValidating, mutate } = useApi<ListResponse<ReceiptRow>>(`/api/receipts?${list.qs}`);
  const rows = data?.rows ?? [];

  const columns = React.useMemo<ColumnDef<ReceiptRow, any>[]>(() => [
    { id: "receipt", header: "Receipt", cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.receiptNumber}</p><p className="text-[11px] text-muted-foreground">{fmt.date(row.original.transactionDate)}</p></div> },
    { id: "type", header: "Type", cell: ({ row }) => <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ${row.original.type === "deposit" ? "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" : row.original.type.startsWith("loan") ? "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"}`}>{fmt.title(row.original.type)}</span> },
    { id: "farmer", header: "Farmer", cell: ({ row }) => row.original.farmerId ? <div><Link href={`/farmers/${row.original.farmerId}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-primary hover:underline">{row.original.farmerName}</Link><p className="text-[11px] text-muted-foreground">{row.original.farmerCode}</p></div> : <span className="text-muted-foreground">—</span> },
    { id: "bond", header: "Bond / Particulars", cell: ({ row }) => <div className="max-w-[320px]"><p className="text-[13px]">{row.original.bondId ? <Link href={`/bonds/${row.original.bondId}`} onClick={(e) => e.stopPropagation()} className="font-medium text-primary hover:underline">{row.original.bondNumber}</Link> : "General"}</p><p className="line-clamp-2 text-[11px] text-muted-foreground">{row.original.description ?? "—"}</p></div> },
    { id: "amount", header: "Amount", cell: ({ row }) => <span className={`font-semibold tabular-nums ${Number(row.original.amount) > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>{fmt.inr(row.original.amount)}</span>, meta: { className: "text-right" } },
    { id: "method", header: "Method", cell: ({ row }) => <span className="text-[13px] capitalize text-muted-foreground">{row.original.paymentMethod ? row.original.paymentMethod.replace("_", " ") : "—"}</span> },
    { id: "prints", header: "Prints", cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{row.original.printCount}</span>, meta: { className: "text-right" } },
    { id: "actions", header: "", enableSorting: false, cell: ({ row }) => <div className="flex justify-end" onClick={(e) => e.stopPropagation()}><DocumentLinks type="receipt" id={row.original.id} thermal={["advance", "final_payment", "other_payment"].includes(row.original.type)} size="icon-sm" /></div> },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Operations" title="Receipts" description="Every receipt issued by the cold storage — deposits, payments, advances and loan entries. Print A4 or thermal copies." actions={
        <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
      } />
      {error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load receipts."} onRetry={() => void mutate()} /> : (
        <Card className="overflow-hidden">
          <DataTable
            columns={columns} data={rows} loading={isLoading || (isValidating && rows.length === 0)} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
            onPageChange={list.setPage} onPageSizeChange={list.setPageSize}
            emptyTitle={list.debouncedQ || type || dateFrom || dateTo ? "No receipts match your filters" : "No receipts issued yet"}
            emptyDescription="Receipts are generated automatically for deposits, payments, advances and loan transactions."
            toolbar={
              <>
                <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search receipt no., farmer, bond…" className="h-9 pl-9" /></div>
                <div className="flex flex-wrap items-center gap-2">
                  <SelectNative value={type} onChange={(e) => setType(e.target.value)} className="h-9 w-[165px]" aria-label="Receipt type filter"><option value="">All receipt types</option>{TYPES.map((t) => <option key={t} value={t}>{fmt.title(t)}</option>)}</SelectNative>
                  <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 w-[138px] text-xs" aria-label="From date" />
                  <span className="text-xs text-muted-foreground">to</span>
                  <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-9 w-[138px] text-xs" aria-label="To date" />
                  {(dateFrom || dateTo) && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => { setDateFrom(""); setDateTo(""); }}>Clear</Button>}
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Printer className="size-3.5" /> {fmt.num(data?.total ?? 0)} receipts</span>
                </div>
              </>
            }
          />
        </Card>
      )}
    </div>
  );
}
