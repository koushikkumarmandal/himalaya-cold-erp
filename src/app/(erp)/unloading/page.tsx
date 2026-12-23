"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowUpFromLine, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery, useUrlFlag, useUrlParam } from "@/hooks/use-list";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/form";
import { UnloadingFormDialog } from "@/components/unloading/unloading-form-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fmt } from "@/lib/format";
import type { ListResponse } from "@/lib/api";

type UnloadingRow = {
  id: number; unloadingNumber: string; bondId: number; bondNumber: string; farmerId: number; farmerName: string; farmerCode: string; releaseType: string;
  packetCount: number; totalWeightKg: number; vehicleNumber: string; driverName: string | null; driverMobile: string | null; labourCharges: number;
  transportCharges: number; totalCharges: number; labourDetails: string | null; supervisor: string | null; releaseAuthorizedBy: string;
  paymentVerified: boolean; remarks: string | null; releasedAt: string;
};

export default function UnloadingPage() {
  const can = useCan();
  const newOpen = useUrlFlag("new");
  const [bondIdParam] = useUrlParam("bondId");
  const [open, setOpen] = React.useState(false);
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const list = useListQuery({ dateFrom: dateFrom || undefined, dateTo: dateTo || undefined });
  const { data, error, isLoading, isValidating, mutate } = useApi<ListResponse<UnloadingRow>>(`/api/unloading?${list.qs}`);
  const rows = data?.rows ?? [];

  React.useEffect(() => { if (newOpen) setOpen(true); }, [newOpen]);

  const columns = React.useMemo<ColumnDef<UnloadingRow, any>[]>(() => [
    { id: "unloading", header: "Release", cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.unloadingNumber}</p><p className="text-[11px] text-muted-foreground">{fmt.datetime(row.original.releasedAt)}</p></div> },
    { id: "farmer", header: "Bond / Farmer", cell: ({ row }) => <div><Link href={`/bonds/${row.original.bondId}`} className="font-semibold text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{row.original.bondNumber}</Link><p className="text-[13px]">{row.original.farmerName}</p><p className="text-[11px] text-muted-foreground">{row.original.farmerCode}</p></div> },
    { id: "type", header: "Release type", cell: ({ row }) => <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${row.original.releaseType === "full" ? "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" : "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"}`}>{row.original.releaseType === "full" ? "Full release" : "Partial release"}</span> },
    { id: "truck", header: "Truck & driver", cell: ({ row }) => <div><p className="font-medium">{row.original.vehicleNumber}</p><p className="text-[11px] text-muted-foreground">{row.original.driverName ?? "Driver not recorded"}{row.original.driverMobile ? ` · ${row.original.driverMobile}` : ""}</p></div> },
    { id: "packets", header: "Packets", cell: ({ row }) => <div className="text-right"><p className="font-semibold tabular-nums">{fmt.num(row.original.packetCount)}</p><p className="text-[11px] text-muted-foreground">{fmt.num(row.original.totalWeightKg)} kg</p></div>, meta: { className: "text-right" } },
    { id: "charges", header: "Charges", cell: ({ row }) => <div className="text-right"><p className="font-medium tabular-nums">{fmt.inr(row.original.totalCharges)}</p><p className="text-[11px] text-muted-foreground">Labour {fmt.inr(row.original.labourCharges)} · Transport {fmt.inr(row.original.transportCharges)}</p></div>, meta: { className: "text-right" } },
    { id: "auth", header: "Authorized by", cell: ({ row }) => <div><p className="text-[13px]">{row.original.releaseAuthorizedBy}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{row.original.paymentVerified ? <span className="inline-flex items-center gap-1 font-medium text-emerald-600"><ShieldCheck className="size-3" /> Payment verified</span> : "Payment not verified"}</p></div> },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Operations" title="Unloading & release" description="Outgoing potato releases with packet selection, gate pass and automatic bond closure." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("unloading.create") && <Button size="sm" onClick={() => setOpen(true)}><ArrowUpFromLine /> Release potatoes</Button>}
        </>
      } />
      {error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load release records."} onRetry={() => void mutate()} /> : (
        <Card className="overflow-hidden">
          <DataTable
            columns={columns} data={rows} loading={isLoading || (isValidating && rows.length === 0)} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
            onPageChange={list.setPage} onPageSizeChange={list.setPageSize}
            emptyTitle={list.debouncedQ || dateFrom || dateTo ? "No release records match your filters" : "No potato releases yet"}
            emptyDescription="Release packets from a bond with stock in storage. The bond closes automatically when no packets remain."
            emptyAction={can("unloading.create") ? <Button size="sm" onClick={() => setOpen(true)}><ArrowUpFromLine /> Release potatoes</Button> : undefined}
            toolbar={
              <>
                <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search release no., truck, bond, farmer…" className="h-9 pl-9" /></div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 w-[140px] text-xs" aria-label="From date" />
                  <span className="text-xs text-muted-foreground">to</span>
                  <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-9 w-[140px] text-xs" aria-label="To date" />
                  {(dateFrom || dateTo) && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => { setDateFrom(""); setDateTo(""); }}>Clear</Button>}
                  <span className="text-xs text-muted-foreground">{fmt.num(data?.total ?? 0)} releases</span>
                </div>
              </>
            }
          />
        </Card>
      )}
      <UnloadingFormDialog open={open} onOpenChange={setOpen} initialBondId={bondIdParam ? Number(bondIdParam) : null} onSaved={() => { void mutate(); }} />
      <p className="text-[11px] text-muted-foreground">Each release generates a gate pass and adds unloading or transport charges to the bond invoice when applicable.</p>
    </div>
  );
}
