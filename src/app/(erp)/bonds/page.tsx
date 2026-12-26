"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Plus, RefreshCw, Search } from "lucide-react";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery, useUrlFlag, useUrlParam } from "@/hooks/use-list";
import { useSeasonOptions } from "@/hooks/use-options";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState } from "@/components/shared/form";
import { BondFormDialog } from "@/components/bonds/bond-form-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { formatDate, inr, num } from "@/lib/dates";
import type { ListResponse } from "@/lib/api";

type BondRow = {
  id: number; bondNumber: string; farmerId: number; farmerName: string; farmerCode: string; farmerMobile: string; seasonId: number; seasonName: string;
  variety: string; depositDate: string; packetCount: number; packetWeightKg: number; totalWeightKg: number; storageRate: number; storageCharges: number;
  discount: number; advanceAmount: number; receivedPackets: number; releasedPackets: number; damagedPackets: number; missingPackets: number;
  remainingPackets: number; status: string; invoiceId: number | null; invoiceNumber: string | null; invoiceTotal: number | null; invoicePaid: number | null;
  invoiceBalance: number | null; invoiceStatus: string | null; shedCode: string | null; chamberCode: string | null;
};

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" }, { value: "active", label: "Active (in storage)" }, { value: "pending", label: "Pending loading" },
  { value: "partially_released", label: "Partially released" }, { value: "fully_released", label: "Fully released" }, { value: "cancelled", label: "Cancelled" },
];

export default function BondsPage() {
  const router = useRouter();
  const can = useCan();
  const [status, setStatus] = useUrlParam("status");
  const [seasonId, setSeasonId] = useUrlParam("seasonId");
  const newOpen = useUrlFlag("new");
  const [farmerIdParam] = useUrlParam("farmerId");
  const [createOpen, setCreateOpen] = React.useState(false);
  const { data: seasons } = useSeasonOptions();
  const list = useListQuery({ status: status || undefined, seasonId: seasonId || undefined });
  const { data, error, isLoading, isValidating, mutate } = useApi<ListResponse<BondRow>>(`/api/bonds?${list.qs}`);
  const rows = data?.rows ?? [];

  React.useEffect(() => { if (newOpen) setCreateOpen(true); }, [newOpen]);

  const columns = React.useMemo<ColumnDef<BondRow, any>[]>(() => [
    {
      id: "bond", header: "Bond",
      cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.bondNumber}</p><p className="text-[11px] text-muted-foreground">{formatDate(row.original.depositDate)} · {row.original.seasonName}</p></div>,
    },
    {
      id: "farmer", header: "Farmer",
      cell: ({ row }) => <div><p className="font-medium text-foreground">{row.original.farmerName}</p><p className="text-[11px] text-muted-foreground">{row.original.farmerCode} · {row.original.farmerMobile}</p></div>,
    },
    {
      id: "stock", header: "Storage",
      cell: ({ row }) => <div><p className="text-[13px]">{row.original.variety}</p><p className="text-[11px] text-muted-foreground">{row.original.shedCode ? `Shed ${row.original.shedCode} / ${row.original.chamberCode}` : "Not placed"}</p></div>,
    },
    {
      id: "packets", header: "Packets",
      cell: ({ row }) => (
        <div className="min-w-[110px]">
          <div className="flex justify-between text-[11px]"><span className="text-muted-foreground">In storage</span><span className="font-semibold tabular-nums">{num(row.original.remainingPackets)} / {num(row.original.packetCount)}</span></div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${row.original.packetCount ? Math.min(100, (row.original.remainingPackets / row.original.packetCount) * 100) : 0}%` }} /></div>
          <p className="mt-1 text-[10px] text-muted-foreground">{num(row.original.receivedPackets)} loaded · {num(row.original.releasedPackets)} released</p>
        </div>
      ),
    },
    { id: "billing", header: "Invoice balance", cell: ({ row }) => <div><p className={`font-semibold tabular-nums ${Number(row.original.invoiceBalance ?? 0) > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground"}`}>{row.original.invoiceBalance != null ? inr(row.original.invoiceBalance) : "—"}</p><p className="text-[11px] text-muted-foreground">{row.original.invoiceNumber ? `${row.original.invoiceNumber} · ${inr(row.original.invoiceTotal ?? 0)}` : "No invoice"}</p></div> },
    { id: "status", header: "Status", cell: ({ row }) => <StatusBadge kind="bond" status={row.original.status} /> },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {can("bonds.create") && row.original.status !== "cancelled" && row.original.status !== "fully_released" && (
            <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => router.push(`/claims?bondId=${row.original.id}`)}>
              Claim
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" title="Open bond" onClick={() => router.push(`/bonds/${row.original.id}`)}><Eye /></Button>
        </div>
      ),
    },
  ], [router, can]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Operations" title="Potato bonds" description="Season-wise digital storage bonds with loaded, released and billed quantities." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("bonds.create") && <Button variant="outline" size="sm" onClick={() => router.push("/claims")}>Claim Bond</Button>}
          {can("bonds.create") && <Button size="sm" onClick={() => setCreateOpen(true)}><Plus /> New bond</Button>}
        </>
      } />

      {error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load bonds."} onRetry={() => void mutate()} /> : (
        <Card className="overflow-hidden">
          <DataTable
            columns={columns} data={rows} loading={isLoading || (isValidating && rows.length === 0)} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
            onPageChange={list.setPage} onPageSizeChange={list.setPageSize} onRowClick={(r) => router.push(`/bonds/${r.id}`)}
            initialSorting={[]}
            emptyTitle={list.debouncedQ ? "No bonds match your search" : "No bonds found"}
            emptyDescription={list.debouncedQ ? "Try a different bond number, farmer name, mobile or variety." : "Create a bond to start accepting potatoes into storage."}
            emptyAction={can("bonds.create") && !list.debouncedQ ? <Button size="sm" onClick={() => setCreateOpen(true)}><Plus /> New bond</Button> : undefined}
            toolbar={
              <>
                <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search bond no., farmer, mobile…" className="h-9 pl-9" /></div>
                <div className="flex flex-wrap items-center gap-2">
                  <SelectNative value={seasonId} onChange={(e) => setSeasonId(e.target.value)} className="h-9 w-[160px]" aria-label="Filter by season">
                    <option value="">All seasons</option>{(seasons ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </SelectNative>
                  <SelectNative value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-[170px]" aria-label="Filter by status">
                    {STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </SelectNative>
                  <span className="text-xs text-muted-foreground">{num(data?.total ?? 0)} bonds</span>
                </div>
              </>
            }
          />
        </Card>
      )}

      <BondFormDialog open={createOpen} onOpenChange={setCreateOpen} initialFarmerId={farmerIdParam ? Number(farmerIdParam) : null} onSaved={(r) => { setCreateOpen(false); void refreshApi("/api/bonds"); router.push(`/bonds/${r.bond.id}`); }} />
    </div>
  );
}
