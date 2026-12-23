"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { LogOut, Plus, RefreshCw, Search, Truck } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery, useUrlParam } from "@/hooks/use-list";
import { useFarmerBondOptions, useFarmerOptions } from "@/hooks/use-options";
import { gateEntrySchema } from "@/lib/validations";
import { apiSend, type ListResponse } from "@/lib/api";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState } from "@/components/shared/form";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { DocumentLinks } from "@/components/shared/document-buttons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmt } from "@/lib/format";

type GateRow = {
  id: number; gateNumber: string; vehicleNumber: string; driverName: string | null; driverMobile: string | null; purpose: string;
  farmerId: number | null; farmerName: string | null; farmerCode: string | null; bondId: number | null; bondNumber: string | null;
  packetCount: number; securityStaff: string | null; entryAt: string; exitAt: string | null; status: string; remarks: string | null;
};
type TruckRow = { id: number; registrationNumber: string; vehicleType: string | null; ownerName: string | null; ownerMobile: string | null; capacityKg: number | null; capacityPackets: number | null; isActive: boolean; totalTrips: number; lastEntryAt: string | null };

const emptyEntry = { vehicleNumber: "", vehicleType: "Truck", ownerName: "", driverName: "", driverMobile: "", purpose: "visit", farmerId: "", bondId: "", packetCount: "0", securityStaff: "", remarks: "" };

export default function GatePage() {
  const can = useCan();
  const [tab, setTab] = React.useState("gate");
  const [status, setStatus] = useUrlParam("status");
  const list = useListQuery({ status: status || undefined });
  const { data, error, isLoading, isValidating, mutate } = useApi<ListResponse<GateRow>>(`/api/gate?${list.qs}`);
  const { data: trucks, isLoading: trucksLoading } = useApi<TruckRow[]>("/api/trucks");
  const { data: farmers } = useFarmerOptions();
  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState(emptyEntry);
  const [formErr, setFormErr] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const { data: bonds } = useFarmerBondOptions(form.farmerId || undefined);
  const [exiting, setExiting] = React.useState<GateRow | null>(null);
  const [exitBusy, setExitBusy] = React.useState(false);
  const rows = data?.rows ?? [];

  function openNew() { setForm(emptyEntry); setFormErr(null); setOpen(true); }

  async function submitEntry() {
    setFormErr(null);
    const parsed = gateEntrySchema.safeParse({
      ...form,
      farmerId: form.farmerId ? Number(form.farmerId) : null,
      bondId: form.bondId ? Number(form.bondId) : null,
      packetCount: Number(form.packetCount || 0),
    });
    if (!parsed.success) { const m = parsed.error.issues[0]?.message ?? "Check the form fields"; setFormErr(m); return; }
    setSaving(true);
    try {
      const res = await apiSend<{ gateNumber: string; vehicleNumber: string }>("/api/gate", "POST", parsed.data);
      toast.success(`Gate entry ${res.gateNumber} recorded`, { description: `Truck ${res.vehicleNumber} is now inside the premises.` });
      setOpen(false);
      await refreshApi("/api/gate", "/api/trucks", "/api/dashboard");
      await mutate();
    } catch (e) { const m = e instanceof Error ? e.message : "Could not record gate entry"; setFormErr(m); toast.error(m); } finally { setSaving(false); }
  }

  async function confirmExit() {
    if (!exiting) return;
    setExitBusy(true);
    try {
      await apiSend(`/api/gate/${exiting.id}/exit`, "POST", {});
      toast.success(`Truck ${exiting.vehicleNumber} marked as exited`);
      setExiting(null);
      await refreshApi("/api/gate", "/api/trucks", "/api/dashboard");
      await mutate();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not record exit"); } finally { setExitBusy(false); }
  }

  const gateCols = React.useMemo<ColumnDef<GateRow, any>[]>(() => [
    { id: "gate", header: "Gate pass", cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.gateNumber}</p><p className="text-[11px] text-muted-foreground">{fmt.date(row.original.entryAt)} · {fmt.time(row.original.entryAt)}</p></div> },
    { id: "truck", header: "Vehicle & driver", cell: ({ row }) => <div><p className="font-semibold">{row.original.vehicleNumber}</p><p className="text-[11px] text-muted-foreground">{row.original.driverName ?? "Driver not recorded"}{row.original.driverMobile ? ` · ${row.original.driverMobile}` : ""}</p></div> },
    { id: "purpose", header: "Purpose", cell: ({ row }) => <span className="inline-flex rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium capitalize">{row.original.purpose}</span> },
    { id: "party", header: "Farmer / Bond", cell: ({ row }) => row.original.farmerName ? <div><Link href={`/farmers/${row.original.farmerId}`} className="font-medium hover:text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{row.original.farmerName}</Link><p className="text-[11px] text-muted-foreground">{row.original.farmerCode}{row.original.bondNumber ? ` · ${row.original.bondNumber}` : ""}</p></div> : <span className="text-muted-foreground">—</span> },
    { id: "packets", header: "Packets", cell: ({ row }) => <span className="font-medium tabular-nums">{fmt.num(row.original.packetCount)}</span>, meta: { className: "text-right" } },
    { id: "times", header: "Entry / exit", cell: ({ row }) => <div><p className="text-[12px]">In: {fmt.time(row.original.entryAt)}</p><p className="text-[11px] text-muted-foreground">{row.original.exitAt ? `Out: ${fmt.time(row.original.exitAt)}` : "Still inside"}</p></div> },
    { id: "status", header: "Status", cell: ({ row }) => <StatusBadge kind="gate" status={row.original.status} /> },
    {
      id: "actions", header: "", enableSorting: false,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <DocumentLinks type="gate-pass" id={row.original.id} size="icon-sm" />
          {can("gate.manage") && row.original.status === "inside" && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setExiting(row.original)}><LogOut className="size-3.5" /> Exit</Button>}
        </div>
      ),
    },
  ], [can]);

  const truckCols = React.useMemo<ColumnDef<TruckRow, any>[]>(() => [
    { id: "reg", header: "Registration", cell: ({ row }) => <div className="flex items-center gap-2.5"><span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><Truck className="size-4" /></span><span className="font-semibold">{row.original.registrationNumber}</span></div> },
    { id: "type", header: "Type", cell: ({ row }) => row.original.vehicleType ?? "Truck" },
    { id: "owner", header: "Owner", cell: ({ row }) => <div><p>{row.original.ownerName ?? "—"}</p><p className="text-[11px] text-muted-foreground">{row.original.ownerMobile ?? ""}</p></div> },
    { id: "capacity", header: "Capacity", cell: ({ row }) => <span className="text-[13px]">{row.original.capacityPackets ? `${fmt.num(row.original.capacityPackets)} packets` : "—"}{row.original.capacityKg ? ` · ${fmt.num(row.original.capacityKg)} kg` : ""}</span> },
    { id: "trips", header: "Trips", cell: ({ row }) => <span className="font-semibold tabular-nums">{fmt.num(row.original.totalTrips)}</span> },
    { id: "last", header: "Last entry", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{row.original.lastEntryAt ? fmt.datetime(row.original.lastEntryAt) : "—"}</span> },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Operations" title="Gate & trucks" description="Truck entry, exit, gate passes and the vehicle register for the cold storage premises." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => { void mutate(); }} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("gate.manage") && <Button size="sm" onClick={openNew}><Plus /> New gate entry</Button>}
        </>
      } />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList><TabsTrigger value="gate">Gate movements</TabsTrigger><TabsTrigger value="trucks">Truck register ({trucks?.length ?? 0})</TabsTrigger></TabsList>
        <TabsContent value="gate" className="mt-4">
          {error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load gate entries."} onRetry={() => void mutate()} /> : (
            <Card className="overflow-hidden">
              <DataTable
                columns={gateCols} data={rows} loading={isLoading || (isValidating && rows.length === 0)} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
                onPageChange={list.setPage} onPageSizeChange={list.setPageSize}
                emptyTitle={list.debouncedQ || status ? "No gate entries match your filters" : "No truck movements recorded"}
                emptyDescription="Record a truck entry at the gate. Gate passes can be printed and exit time can be captured when the truck leaves."
                emptyAction={can("gate.manage") ? <Button size="sm" onClick={openNew}><Plus /> New gate entry</Button> : undefined}
                toolbar={
                  <>
                    <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search gate pass, truck, driver, farmer…" className="h-9 pl-9" /></div>
                    <div className="flex items-center gap-2">
                      <SelectNative value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-[150px]" aria-label="Filter gate status"><option value="">All trucks</option><option value="inside">Inside premises</option><option value="exited">Exited</option></SelectNative>
                      <span className="text-xs text-muted-foreground">{fmt.num(data?.total ?? 0)} entries</span>
                    </div>
                  </>
                }
              />
            </Card>
          )}
        </TabsContent>
        <TabsContent value="trucks" className="mt-4">
          <Card className="overflow-hidden">
            <DataTable columns={truckCols} data={trucks ?? []} loading={trucksLoading} clientPageSize={10} emptyTitle="No trucks registered" emptyDescription="Trucks are added automatically when a gate entry or loading is recorded." />
          </Card>
        </TabsContent>
      </Tabs>

      <FormDialog open={open} onOpenChange={(v) => !saving && setOpen(v)} title="New gate entry" description="Record a truck entering the premises. A gate pass number and printable pass are generated." onSubmit={() => void submitEntry()} loading={saving} submitLabel="Record entry" error={formErr} wide>
        <FormSection title="Vehicle & driver">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Vehicle number" required><Input value={form.vehicleNumber} onChange={(e) => setForm({ ...form, vehicleNumber: e.target.value.toUpperCase() })} placeholder="e.g. HP 12 A 3456" className="uppercase" /></Field>
            <Field label="Vehicle type"><SelectNative value={form.vehicleType} onChange={(e) => setForm({ ...form, vehicleType: e.target.value })}><option>Truck</option><option>Mini truck</option><option>Tractor</option><option>Tempo</option><option>Container</option><option>Pickup</option><option>Other</option></SelectNative></Field>
            <Field label="Owner name"><Input value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} placeholder="Optional" /></Field>
            <Field label="Driver name"><Input value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} placeholder="Optional" /></Field>
            <Field label="Driver mobile"><Input value={form.driverMobile} onChange={(e) => setForm({ ...form, driverMobile: e.target.value })} inputMode="numeric" maxLength={10} placeholder="Optional" /></Field>
            <Field label="Purpose" required><SelectNative value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })}><option value="visit">Visit / enquiry</option><option value="loading">Potato loading</option><option value="unloading">Potato unloading / release</option><option value="delivery">Delivery</option><option value="other">Other</option></SelectNative></Field>
          </div>
        </FormSection>
        <FormSection title="Farmer & bond (optional)">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Farmer"><SelectNative value={form.farmerId} onChange={(e) => setForm({ ...form, farmerId: e.target.value, bondId: "" })}><option value="">Not linked to a farmer</option>{(farmers ?? []).map((f) => <option key={f.id} value={f.id}>{f.name} · {f.code} · {f.mobile}</option>)}</SelectNative></Field>
            <Field label="Bond" hint={form.farmerId ? "Optional — link this trip to a bond" : "Select a farmer first"}><SelectNative value={form.bondId} disabled={!form.farmerId} onChange={(e) => setForm({ ...form, bondId: e.target.value })}><option value="">No bond selected</option>{(bonds ?? []).map((b) => <option key={b.id} value={b.id}>{b.bondNumber} · {b.variety}</option>)}</SelectNative></Field>
            <Field label="Packet count"><Input type="number" min={0} value={form.packetCount} onChange={(e) => setForm({ ...form, packetCount: e.target.value })} /></Field>
            <Field label="Security staff on duty"><Input value={form.securityStaff} onChange={(e) => setForm({ ...form, securityStaff: e.target.value })} placeholder="Defaults to your name" /></Field>
          </div>
          <Field label="Remarks"><Textarea rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} placeholder="Optional note" /></Field>
        </FormSection>
      </FormDialog>

      <ConfirmDialog open={Boolean(exiting)} onOpenChange={(v) => !v && setExiting(null)} title={`Record exit for ${exiting?.vehicleNumber ?? "truck"}?`} description={`Gate pass ${exiting?.gateNumber ?? ""} will be closed with the current time as exit time.`} confirmLabel="Confirm exit" loading={exitBusy} onConfirm={confirmExit} />
    </div>
  );
}
