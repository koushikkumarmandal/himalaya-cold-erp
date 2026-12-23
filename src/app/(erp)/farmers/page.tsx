"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Pencil, Plus, RefreshCw, Search, Users } from "lucide-react";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery, useUrlParam } from "@/hooks/use-list";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState } from "@/components/shared/form";
import { FarmerFormDialog, type FarmerRecord } from "@/components/farmers/farmer-form-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { formatDate, inr, num } from "@/lib/dates";
import type { ListResponse } from "@/lib/api";

type FarmerRow = FarmerRecord & { totalBonds: number; activeBonds: number; storedPackets: number; outstanding: number };

export default function FarmersPage() {
  const router = useRouter();
  const can = useCan();
  const [status, setStatus] = useUrlParam("status");
  const list = useListQuery({ status: status || undefined });
  const { data, error, isLoading, isValidating, mutate } = useApi<ListResponse<FarmerRow>>(`/api/farmers?${list.qs}`);
  const [addOpen, setAddOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<FarmerRecord | null>(null);
  const rows = data?.rows ?? [];

  const columns = React.useMemo<ColumnDef<FarmerRow, any>[]>(() => [
    {
      id: "farmer", header: "Farmer",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">{row.original.fullName.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}</span>
          <div className="min-w-0"><p className="truncate font-semibold text-foreground">{row.original.fullName}</p><p className="font-mono text-[11px] text-muted-foreground">{row.original.farmerCode}</p></div>
        </div>
      ),
    },
    { id: "contact", header: "Contact", cell: ({ row }) => <div><p className="text-[13px]">{row.original.mobile}</p><p className="text-[11px] text-muted-foreground">{row.original.village ?? "—"}</p></div> },
    { id: "place", header: "District / State", cell: ({ row }) => <div><p className="text-[13px]">{row.original.district ?? "—"}</p><p className="text-[11px] text-muted-foreground">{row.original.state ?? ""}</p></div> },
    { id: "bonds", header: "Bonds", cell: ({ row }) => <div><p className="font-medium tabular-nums">{num(row.original.totalBonds)}</p><p className="text-[11px] text-muted-foreground">{num(row.original.activeBonds)} active</p></div> },
    { id: "stock", header: "Stored", cell: ({ row }) => <span className="font-medium tabular-nums">{num(row.original.storedPackets)} <span className="text-[11px] font-normal text-muted-foreground">pkts</span></span> },
    { id: "outstanding", header: "Outstanding", cell: ({ row }) => <span className={`font-semibold tabular-nums ${Number(row.original.outstanding) > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}>{inr(row.original.outstanding)}</span> },
    { id: "status", header: "Status", enableSorting: false, cell: ({ row }) => <StatusBadge kind="user" status={row.original.isActive} /> },
    { id: "registered", header: "Registered", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{formatDate(row.original.registrationDate)}</span> },
    {
      id: "actions", header: "", enableSorting: false,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="icon-sm" title="View profile" onClick={() => router.push(`/farmers/${row.original.id}`)}><Eye /></Button>
          {can("farmers.edit") && <Button variant="ghost" size="icon-sm" title="Edit farmer" onClick={() => setEditing(row.original)}><Pencil /></Button>}
        </div>
      ),
    },
  ], [can, router]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Operations" title="Farmers" description="Farmer profiles, storage activity, outstanding dues and loan accounts." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("farmers.create") && <Button size="sm" onClick={() => setAddOpen(true)}><Plus /> Add farmer</Button>}
        </>
      } />

      {error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load farmers."} onRetry={() => void mutate()} /> : (
        <Card className="overflow-hidden">
          <DataTable
            columns={columns}
            data={rows}
            loading={isLoading || (isValidating && rows.length === 0)}
            total={data?.total ?? 0}
            page={list.page}
            pageSize={list.pageSize}
            onPageChange={list.setPage}
            onPageSizeChange={list.setPageSize}
            onRowClick={(r) => router.push(`/farmers/${r.id}`)}
            emptyTitle={list.debouncedQ ? "No farmers match your search" : "No farmers registered yet"}
            emptyDescription={list.debouncedQ ? "Try a different name, mobile number, farmer ID or bond number." : "Add your first farmer to start creating potato bonds."}
            emptyAction={can("farmers.create") && !list.debouncedQ ? <Button size="sm" onClick={() => setAddOpen(true)}><Plus /> Add farmer</Button> : undefined}
            toolbar={
              <>
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search name, mobile, farmer ID or bond…" className="h-9 pl-9" />
                </div>
                <div className="flex items-center gap-2">
                  <SelectNative value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-[150px]" aria-label="Filter by status">
                    <option value="">All farmers</option><option value="active">Active only</option><option value="inactive">Inactive only</option>
                  </SelectNative>
                  <span className="hidden items-center gap-1.5 text-xs text-muted-foreground md:inline-flex"><Users className="size-3.5" /> {num(data?.total ?? 0)} farmers</span>
                </div>
              </>
            }
          />
        </Card>
      )}

      <FarmerFormDialog open={addOpen} onOpenChange={setAddOpen} onSaved={(f) => router.push(`/farmers/${f.id}`)} />
      <FarmerFormDialog open={Boolean(editing)} onOpenChange={(v) => !v && setEditing(null)} farmer={editing} onSaved={() => { setEditing(null); void refreshApi("/api/farmers"); }} />
    </div>
  );
}
