"use client";

import * as React from "react";
import { Link2 } from "lucide-react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { PackagePlus, RefreshCw, Search } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery } from "@/hooks/use-list";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/form";
import { LoadingFormDialog } from "@/components/loading/loading-form-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fmt } from "@/lib/format";
import type { ListResponse } from "@/lib/api";

type LoadingRow = {
  id: number; loadingNumber: string; bondId: number; bondNumber: string; farmerId: number; farmerName: string; farmerCode: string; variety: string;
  packetCount: number; packetWeightKg: number; totalWeightKg: number; vehicleNumber: string; driverName: string | null; driverMobile: string | null;
  truckOwner: string | null; shedCode: string | null; chamberCode: string | null; floor: string | null; rowLabel: string | null;
  loadingCharges: number; labourCharges: number; labourDetails: string | null; supervisor: string | null; remarks: string | null; photoUrl: string | null; loadedAt: string;
};

export default function LoadingPage() {
  const can = useCan();
  const [open, setOpen] = React.useState(false);
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const list = useListQuery({ dateFrom: dateFrom || undefined, dateTo: dateTo || undefined });
  const { data, error, isLoading, isValidating, mutate } = useApi<ListResponse<LoadingRow>>(`/api/loading?${list.qs}`);
  const rows = data?.rows ?? [];

  const columns = React.useMemo<ColumnDef<LoadingRow, any>[]>(() => [
    { id: "loading", header: "Loading", cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.loadingNumber}</p><p className="text-[11px] text-muted-foreground">{fmt.datetime(row.original.loadedAt)}</p></div> },
    { id: "farmer", header: "Bond / Farmer", cell: ({ row }) => <div><Link href={`/bonds/${row.original.bondId}`} className="font-semibold text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{row.original.bondNumber}</Link><p className="text-[13px]">{row.original.farmerName}</p><p className="text-[11px] text-muted-foreground">{row.original.farmerCode} · {row.original.variety}</p></div> },
    { id: "truck", header: "Truck & driver", cell: ({ row }) => <div><p className="font-medium">{row.original.vehicleNumber}</p><p className="text-[11px] text-muted-foreground">{row.original.driverName ?? "Driver not recorded"}{row.original.driverMobile ? ` · ${row.original.driverMobile}` : ""}</p></div> },
    { id: "location", header: "Location", cell: ({ row }) => <div><p className="text-[13px]">{row.original.shedCode ? `Shed ${row.original.shedCode} / ${row.original.chamberCode}` : "—"}</p><p className="text-[11px] text-muted-foreground">{row.original.floor ? `Floor ${row.original.floor} · Row ${row.original.rowLabel}` : "No location row"}</p></div> },
    { id: "packets", header: "Packets", cell: ({ row }) => <div className="text-right"><p className="font-semibold tabular-nums">{fmt.num(row.original.packetCount)}</p><p className="text-[11px] text-muted-foreground">{fmt.num(row.original.totalWeightKg)} kg · {fmt.num(row.original.packetWeightKg)} kg/pkt</p></div>, meta: { className: "text-right" } },
    { id: "charges", header: "Charges", cell: ({ row }) => <div className="text-right"><p className="font-medium tabular-nums">{fmt.inr(Number(row.original.loadingCharges) + Number(row.original.labourCharges))}</p><p className="text-[11px] text-muted-foreground">Loading {fmt.inr(row.original.loadingCharges)} · Labour {fmt.inr(row.original.labourCharges)}</p></div>, meta: { className: "text-right" } },
    { id: "staff", header: "Supervisor", cell: ({ row }) => <span className="text-[13px] text-muted-foreground">{row.original.supervisor ?? "—"}</span> },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Operations" title="Loading" description="Incoming potato trucks received into cold storage, with packet generation and location placement." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("loading.create") && <Button size="sm" onClick={() => setOpen(true)}><PackagePlus /> Record loading</Button>}
        </>
      } />
      {error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load loading records."} onRetry={() => void mutate()} /> : (
        <Card className="overflow-hidden">
          <DataTable
            columns={columns} data={rows} loading={isLoading || (isValidating && rows.length === 0)} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
            onPageChange={list.setPage} onPageSizeChange={list.setPageSize}
            emptyTitle={list.debouncedQ || dateFrom || dateTo ? "No loading records match your filters" : "No loading recorded yet"}
            emptyDescription="Record incoming potato loads. Each load creates traceable packets, updates the bond and adds charges to the invoice."
            emptyAction={can("loading.create") ? <Button size="sm" onClick={() => setOpen(true)}><PackagePlus /> Record loading</Button> : undefined}
            toolbar={
              <>
                <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search loading no., truck, bond, farmer…" className="h-9 pl-9" /></div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 w-[140px] text-xs" aria-label="From date" />
                  <span className="text-xs text-muted-foreground">to</span>
                  <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-9 w-[140px] text-xs" aria-label="To date" />
                  {(dateFrom || dateTo) && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => { setDateFrom(""); setDateTo(""); }}>Clear</Button>}
                  <span className="text-xs text-muted-foreground">{fmt.num(data?.total ?? 0)} loads</span>
                </div>
              </>
            }
          />
        </Card>
      )}
      <LoadingFormDialog open={open} onOpenChange={setOpen} onSaved={() => { void mutate(); }} />
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Link2 className="size-3 text-muted-foreground/70" /> Loading creates a gate entry and adds loading/labour charges to the bond invoice automatically.</p>
    </div>
  );
}
