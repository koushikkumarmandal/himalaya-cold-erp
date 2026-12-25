"use client";

import * as React from "react";
import { Boxes, CheckCircle2, Grid3X3, Layers, Plus, QrCode, RefreshCw, Truck, Warehouse } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { chamberSchema, locationSchema, shedAllocationCompleteSchema, shedAllocationSchema, shedSchema } from "@/lib/validations";
import { apiSend } from "@/lib/api";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { DocumentLinks } from "@/components/shared/document-buttons";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, SelectNative } from "@/components/ui/input";
import { fmt } from "@/lib/format";
import { inr } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Loc = { id: number; chamberId: number; floor: string; rowLabel: string; capacityPackets: number; capacityKg: number; occupiedPackets: number; occupiedKg: number; pct: number };
type Chamber = { id: number; shedId: number; code: string; name: string; capacityPackets: number; capacityKg: number; occupiedPackets: number; occupiedKg: number; pct: number; locations: Loc[] };
type Shed = { id: number; code: string; name: string; description: string | null; capacityPackets: number; capacityKg: number; occupiedPackets: number; occupiedKg: number; pct: number; isActive: boolean; chambers: Chamber[] };
type Tree = { sheds: Shed[]; summary: { totalCapacityPackets: number; totalOccupiedPackets: number; remainingPackets: number; occupancyPct: number; totalSheds: number; totalChambers: number; totalLocations: number } };
type BondOption = { id: number; bondNumber: string; farmerName: string; variety: string; packetCount: number; remainingPackets: number; vehicleNumber?: string | null; status: string };
type AllocationRow = {
  allocation: { id: number; allocationNumber: string; bondId: number; shedId: number; packetCount: number; chargePerPacket: number; totalCharges: number; paymentMethod: string; paymentStatus: string; status: string; vendorName: string | null; vehicleNumber: string | null; gateEntryId: number | null; allocatedAt: string };
  bondNumber: string; variety: string; farmerName: string; farmerCode: string; shedCode: string; shedName: string; chamberCode: string | null; gateNumber: string | null; gateVerificationStatus: string | null; receiptId: number | null; receiptNumber: string | null; upiUri: string | null;
};
type AllocationList = { rows: AllocationRow[]; companyUpiId: string | null; companyName: string };

function tone(pct: number) {
  if (pct >= 90) return { bar: "bg-rose-500", text: "text-rose-600 dark:text-rose-400", chip: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" };
  if (pct >= 75) return { bar: "bg-amber-500", text: "text-amber-600 dark:text-amber-400", chip: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" };
  return { bar: "bg-emerald-500", text: "text-emerald-600 dark:text-emerald-400", chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" };
}

export default function ShedsPage() {
  const can = useCan();
  const { data, error, isLoading, isValidating, mutate } = useApi<Tree>("/api/sheds");
  const { data: allocData, mutate: mutateAlloc } = useApi<AllocationList>("/api/shed-allocations");
  const { data: bondsData } = useApi<{ rows: BondOption[] }>("/api/bonds?pageSize=100");
  const manage = can("sheds.manage");
  const [shedOpen, setShedOpen] = React.useState(false);
  const [shedForm, setShedForm] = React.useState({ code: "", name: "", description: "", capacityPackets: "", capacityKg: "" });
  const [chamberOpen, setChamberOpen] = React.useState(false);
  const [chamberForm, setChamberForm] = React.useState({ shedId: "", code: "", name: "", capacityPackets: "", capacityKg: "" });
  const [locOpen, setLocOpen] = React.useState(false);
  const [locForm, setLocForm] = React.useState({ chamberId: "", floor: "", rowLabel: "", capacityPackets: "", capacityKg: "" });
  const [allocOpen, setAllocOpen] = React.useState(false);
  const [allocForm, setAllocForm] = React.useState({ bondId: "", shedId: "", chamberId: "", packetCount: "", chargePerPacket: "15", vendorName: "", vehicleNumber: "", paymentMethod: "upi", markPaid: false, upiTxnRef: "", notes: "" });
  const [qrRow, setQrRow] = React.useState<AllocationRow | null>(null);
  const [completeRow, setCompleteRow] = React.useState<AllocationRow | null>(null);
  const [completeForm, setCompleteForm] = React.useState({ vehicleNumber: "", driverName: "", driverMobile: "", vendorName: "", packetCount: "", billAmount: "", paymentStatus: "pending" as "pending" | "paid", remarks: "" });
  const [busy, setBusy] = React.useState(false);
  const [formErr, setFormErr] = React.useState<string | null>(null);

  if (isLoading && !data) return <PageSkeleton />;
  if (error && !data) return <div className="space-y-5"><PageHeader eyebrow="Operations" title="Sheds & chambers" description="Storage capacity, chamber allocation and live occupancy." /><ErrorState message={error instanceof Error ? error.message : "Could not load sheds."} onRetry={() => void mutate()} /></div>;
  if (!data) return null;
  const s = data.summary;

  async function afterChange(msg: string) {
    toast.success(msg);
    await refreshApi("/api/sheds", "/api/shed-allocations", "/api/options?type=sheds", "/api/options?type=chambers", "/api/options?type=locations", "/api/dashboard");
    await mutate();
    await mutateAlloc();
  }

  async function saveAlloc() {
    setFormErr(null);
    const parsed = shedAllocationSchema.safeParse({ ...allocForm, chamberId: allocForm.chamberId || null });
    if (!parsed.success) { setFormErr(parsed.error.issues[0]?.message ?? "Check the allocation details"); return; }
    setBusy(true);
    try {
      const res = await apiSend<{ allocation: { allocationNumber: string } }>("/api/shed-allocations", "POST", parsed.data);
      setAllocOpen(false);
      await afterChange(`Shed slot ${res.allocation.allocationNumber} reserved`);
    } catch (e) { const m = e instanceof Error ? e.message : "Could not reserve shed slot"; setFormErr(m); toast.error(m); } finally { setBusy(false); }
  }

  async function markAllocPaid(id: number) {
    setBusy(true);
    try {
      await apiSend(`/api/shed-allocations/${id}/pay`, "POST", { paymentMethod: "upi" });
      setQrRow(null);
      await afterChange("Shed repacking payment recorded");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not record payment"); } finally { setBusy(false); }
  }

  async function submitComplete() {
    if (!completeRow) return;
    setFormErr(null);
    const parsed = shedAllocationCompleteSchema.safeParse({
      ...completeForm,
      packetCount: completeForm.packetCount ? Number(completeForm.packetCount) : undefined,
      billAmount: completeForm.billAmount !== "" ? Number(completeForm.billAmount) : undefined,
    });
    if (!parsed.success) { setFormErr(parsed.error.issues[0]?.message ?? "Check the gate pass details"); return; }
    setBusy(true);
    try {
      const res = await apiSend<{ gateEntry: { gateNumber: string } }>(`/api/shed-allocations/${completeRow.allocation.id}/complete`, "POST", parsed.data);
      setCompleteRow(null);
      await refreshApi("/api/gate", "/api/trucks");
      await afterChange(`Repacking complete — Gate pass ${res.gateEntry.gateNumber} generated`);
    } catch (e) { const m = e instanceof Error ? e.message : "Could not complete repacking"; setFormErr(m); toast.error(m); } finally { setBusy(false); }
  }

  async function saveShed() {
    setFormErr(null);
    const parsed = shedSchema.safeParse(shedForm);
    if (!parsed.success) { setFormErr(parsed.error.issues[0]?.message ?? "Check the shed details"); return; }
    setBusy(true);
    try { await apiSend("/api/sheds", "POST", parsed.data); setShedOpen(false); await afterChange("Shed created"); } catch (e) { const m = e instanceof Error ? e.message : "Could not create shed"; setFormErr(m); toast.error(m); } finally { setBusy(false); }
  }
  async function saveChamber() {
    setFormErr(null);
    const parsed = chamberSchema.safeParse(chamberForm);
    if (!parsed.success) { setFormErr(parsed.error.issues[0]?.message ?? "Check the chamber details"); return; }
    setBusy(true);
    try { await apiSend("/api/chambers", "POST", parsed.data); setChamberOpen(false); await afterChange("Chamber created"); } catch (e) { const m = e instanceof Error ? e.message : "Could not create chamber"; setFormErr(m); toast.error(m); } finally { setBusy(false); }
  }
  async function saveLoc() {
    setFormErr(null);
    const parsed = locationSchema.safeParse(locForm);
    if (!parsed.success) { setFormErr(parsed.error.issues[0]?.message ?? "Check the location details"); return; }
    setBusy(true);
    try { await apiSend("/api/locations", "POST", parsed.data); setLocOpen(false); await afterChange("Storage location created"); } catch (e) { const m = e instanceof Error ? e.message : "Could not create location"; setFormErr(m); toast.error(m); } finally { setBusy(false); }
  }

  const allChambers = data.sheds.flatMap((sh) => sh.chambers);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Operations" title="Sheds & chambers" description="Configure storage sheds, chambers and floor locations. Occupancy is read live from packets in storage." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => { void mutate(); void mutateAlloc(); }} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {manage && <Button variant="outline" size="sm" onClick={() => { setAllocForm({ bondId: "", shedId: "", chamberId: "", packetCount: "", chargePerPacket: "15", vendorName: "", vehicleNumber: "", paymentMethod: "upi", markPaid: false, upiTxnRef: "", notes: "" }); setFormErr(null); setAllocOpen(true); }}><Truck /> Apply for shed</Button>}
          {manage && <Button variant="outline" size="sm" onClick={() => { setLocForm({ chamberId: "", floor: "", rowLabel: "", capacityPackets: "", capacityKg: "" }); setFormErr(null); setLocOpen(true); }}><Grid3X3 /> Add location</Button>}
          {manage && <Button variant="outline" size="sm" onClick={() => { setChamberForm({ shedId: "", code: "", name: "", capacityPackets: "", capacityKg: "" }); setFormErr(null); setChamberOpen(true); }}><Layers /> Add chamber</Button>}
          {manage && <Button size="sm" onClick={() => { setShedForm({ code: "", name: "", description: "", capacityPackets: "", capacityKg: "" }); setFormErr(null); setShedOpen(true); }}><Plus /> Add shed</Button>}
        </>
      } />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total capacity" value={`${fmt.num(s.totalCapacityPackets)} pkts`} hint={`${fmt.num(data.sheds.reduce((a, x) => a + Number(x.capacityKg), 0))} kg across ${s.totalSheds} sheds`} icon={<Warehouse />} tone="blue" />
        <StatCard label="Occupied stock" value={`${fmt.num(s.totalOccupiedPackets)} pkts`} hint={`${s.occupancyPct}% of total capacity in use`} icon={<Boxes />} tone={s.occupancyPct >= 85 ? "rose" : s.occupancyPct >= 70 ? "amber" : "green"} progress={s.occupancyPct} />
        <StatCard label="Remaining capacity" value={`${fmt.num(s.remainingPackets)} pkts`} hint="Free space available for new loading" icon={<Layers />} tone="green" />
        <StatCard label="Storage structure" value={`${s.totalChambers} chambers`} hint={`${s.totalLocations} floor locations configured`} icon={<Grid3X3 />} tone="violet" />
      </div>

      {data.sheds.length === 0 ? <ErrorState message="No sheds are configured yet. Add a shed to start storing potatoes." /> : (
        <div className="space-y-4">
          {data.sheds.map((sh) => {
            const t = tone(sh.pct);
            return (
              <Card key={sh.id} className="overflow-hidden">
                <CardHeader className="flex-col gap-4 border-b border-border/70 bg-muted/20 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3.5">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Warehouse className="size-5" /></span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold">Shed {sh.code} <span className="font-normal text-muted-foreground">· {sh.name}</span></h3><span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", t.chip)}>{sh.pct}% full</span></div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{sh.description ? `${sh.description} · ` : ""}{sh.chambers.length} chambers · {fmt.num(sh.occupiedPackets)} of {fmt.num(sh.capacityPackets)} packets occupied</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="w-full min-w-[160px] sm:w-48"><div className="flex justify-between text-[11px] text-muted-foreground"><span>{fmt.num(sh.occupiedKg)} kg stored</span><span>{fmt.num(Number(sh.capacityKg))} kg</span></div><div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full transition-all", t.bar)} style={{ width: `${Math.min(100, sh.pct)}%` }} /></div></div>
                    {manage && <Button size="sm" variant="outline" className="shrink-0" onClick={() => { setChamberForm({ shedId: String(sh.id), code: "", name: "", capacityPackets: "", capacityKg: "" }); setFormErr(null); setChamberOpen(true); }}><Plus className="size-3.5" /> Chamber</Button>}
                  </div>
                </CardHeader>
                <CardContent className="p-4">
                  {sh.chambers.length === 0 ? <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">No chambers in this shed yet. Add a chamber with its own capacity.</p> : (
                    <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                      {sh.chambers.map((c) => {
                        const ct = tone(c.pct);
                        return (
                          <div key={c.id} className="rounded-xl border border-border/80 bg-card p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div><p className="text-sm font-semibold">Chamber {c.code} <span className="font-normal text-muted-foreground">· {c.name}</span></p><p className="mt-0.5 text-[11px] text-muted-foreground">{fmt.num(c.occupiedPackets)} / {fmt.num(c.capacityPackets)} packets · {fmt.num(c.occupiedKg)} kg</p></div>
                              <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold", ct.chip)}>{c.pct}%</span>
                            </div>
                            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full", ct.bar)} style={{ width: `${Math.min(100, c.pct)}%` }} /></div>
                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                              {c.locations.length === 0 ? <span className="text-[11px] text-muted-foreground">No floor locations configured.</span> : c.locations.map((l) => (
                                <span key={l.id} title={`${fmt.num(l.occupiedPackets)} / ${fmt.num(l.capacityPackets)} packets`} className={cn("inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium", l.pct >= 90 ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/25 dark:text-rose-300" : l.pct >= 75 ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-300" : "border-border bg-muted/40 text-muted-foreground")}>
                                  Floor {l.floor} · {l.rowLabel} <span className="font-semibold">{l.pct}%</span>
                                </span>
                              ))}
                              {manage && <button type="button" onClick={() => { setLocForm({ chamberId: String(c.id), floor: "", rowLabel: "", capacityPackets: "", capacityKg: "" }); setFormErr(null); setLocOpen(true); }} className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-2 py-1 text-[10px] font-medium text-primary transition-colors hover:bg-primary/5"><Plus className="size-3" /> Location</button>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <FormDialog open={shedOpen} onOpenChange={(v) => !busy && setShedOpen(v)} title="Add storage shed" description="Shed capacity is the maximum packets and weight it can hold." onSubmit={() => void saveShed()} loading={busy} submitLabel="Create shed" error={formErr}>
        <FormSection title="Shed details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Shed code" required hint="Short unique code, e.g. E"><Input value={shedForm.code} onChange={(e) => setShedForm({ ...shedForm, code: e.target.value.toUpperCase() })} maxLength={10} /></Field>
            <Field label="Shed name" required><Input value={shedForm.name} onChange={(e) => setShedForm({ ...shedForm, name: e.target.value })} placeholder="e.g. North Block" /></Field>
            <Field label="Packet capacity" required><Input type="number" min={1} value={shedForm.capacityPackets} onChange={(e) => setShedForm({ ...shedForm, capacityPackets: e.target.value })} /></Field>
            <Field label="Weight capacity (kg)" required><Input type="number" min={1} step="0.01" value={shedForm.capacityKg} onChange={(e) => setShedForm({ ...shedForm, capacityKg: e.target.value })} /></Field>
          </div>
          <Field label="Description"><Input value={shedForm.description} onChange={(e) => setShedForm({ ...shedForm, description: e.target.value })} placeholder="Optional" /></Field>
        </FormSection>
      </FormDialog>

      <FormDialog open={chamberOpen} onOpenChange={(v) => !busy && setChamberOpen(v)} title="Add chamber" description="Chamber capacity must fit inside the remaining capacity of its shed." onSubmit={() => void saveChamber()} loading={busy} submitLabel="Create chamber" error={formErr}>
        <FormSection title="Chamber details">
          <Field label="Shed" required><SelectNative value={chamberForm.shedId} onChange={(e) => setChamberForm({ ...chamberForm, shedId: e.target.value })}><option value="">Select shed</option>{data.sheds.map((sh) => <option key={sh.id} value={sh.id}>Shed {sh.code} · {sh.name} ({fmt.num(sh.capacityPackets - sh.chambers.reduce((a, c) => a + c.capacityPackets, 0))} pkts unallocated)</option>)}</SelectNative></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Chamber code" required><Input value={chamberForm.code} onChange={(e) => setChamberForm({ ...chamberForm, code: e.target.value.toUpperCase() })} maxLength={10} placeholder="e.g. 4" /></Field>
            <Field label="Chamber name" required><Input value={chamberForm.name} onChange={(e) => setChamberForm({ ...chamberForm, name: e.target.value })} placeholder="e.g. Cold Room 4" /></Field>
            <Field label="Packet capacity" required><Input type="number" min={1} value={chamberForm.capacityPackets} onChange={(e) => setChamberForm({ ...chamberForm, capacityPackets: e.target.value })} /></Field>
            <Field label="Weight capacity (kg)" required><Input type="number" min={1} step="0.01" value={chamberForm.capacityKg} onChange={(e) => setChamberForm({ ...chamberForm, capacityKg: e.target.value })} /></Field>
          </div>
        </FormSection>
      </FormDialog>

      <FormDialog open={locOpen} onOpenChange={(v) => !busy && setLocOpen(v)} title="Add storage location" description="Locations identify a floor and row inside a chamber so packets can be found quickly." onSubmit={() => void saveLoc()} loading={busy} submitLabel="Create location" error={formErr}>
        <FormSection title="Location details">
          <Field label="Chamber" required><SelectNative value={locForm.chamberId} onChange={(e) => { const cid = e.target.value; setLocForm({ ...locForm, chamberId: cid }); }}><option value="">Select chamber</option>{allChambers.map((c) => <option key={c.id} value={c.id}>Shed {data.sheds.find((sh) => sh.id === c.shedId)?.code} / {c.code} · {c.name} ({fmt.num(c.capacityPackets - c.locations.reduce((a, l) => a + l.capacityPackets, 0))} pkts unallocated)</option>)}</SelectNative></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Floor" required><Input value={locForm.floor} onChange={(e) => setLocForm({ ...locForm, floor: e.target.value.toUpperCase() })} placeholder="e.g. F1 or G" /></Field>
            <Field label="Row label" required><Input value={locForm.rowLabel} onChange={(e) => setLocForm({ ...locForm, rowLabel: e.target.value })} placeholder="e.g. R1 or A" /></Field>
            <Field label="Packet capacity" required><Input type="number" min={1} value={locForm.capacityPackets} onChange={(e) => setLocForm({ ...locForm, capacityPackets: e.target.value })} /></Field>
            <Field label="Weight capacity (kg)" required><Input type="number" min={1} step="0.01" value={locForm.capacityKg} onChange={(e) => setLocForm({ ...locForm, capacityKg: e.target.value })} /></Field>
          </div>
        </FormSection>
      </FormDialog>

      {/* Repack & Delivery Shed Allocations */}
      <Card>
        <CardHeader className="flex-row items-center justify-between border-b border-border/70">
          <div>
            <CardTitle className="text-base">Repack &amp; delivery shed slots</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">Reserve a shed slot by bond number, collect repacking charges via UPI QR, and generate the exit gate pass.</p>
          </div>
          {manage && <Button size="sm" onClick={() => { setAllocForm({ bondId: "", shedId: "", chamberId: "", packetCount: "", chargePerPacket: "15", vendorName: "", vehicleNumber: "", paymentMethod: "upi", markPaid: false, upiTxnRef: "", notes: "" }); setFormErr(null); setAllocOpen(true); }}><Plus className="size-3.5" /> Reserve slot</Button>}
        </CardHeader>
        <CardContent className="p-0">
          {!allocData?.rows?.length ? (
            <p className="p-6 text-center text-sm text-muted-foreground">No shed repacking slots reserved yet. Click &ldquo;Reserve slot&rdquo; after claiming a bond.</p>
          ) : (
            <div className="divide-y divide-border/70">
              {allocData.rows.map((r) => {
                const a = r.allocation;
                return (
                  <div key={a.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-primary">{a.allocationNumber}</span>
                        <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">Bond {r.bondNumber}</span>
                        <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">Shed {r.shedCode}{r.chamberCode ? ` / ${r.chamberCode}` : ""}</span>
                        <StatusBadge kind="invoice" status={a.paymentStatus === "paid" ? "paid" : "unpaid"} />
                        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium capitalize", a.status === "completed" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : a.status === "cancelled" ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300")}>{a.status}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {r.farmerName} ({r.farmerCode}){a.vendorName ? ` · Vendor: ${a.vendorName}` : ""} · <span className="font-semibold text-foreground">{fmt.num(a.packetCount)} packets</span> · Charges: <span className="font-semibold text-foreground">{inr(a.totalCharges)}</span>{a.vehicleNumber ? ` · Truck: ${a.vehicleNumber}` : ""}
                      </p>
                      {r.gateNumber && (
                        <p className="text-xs text-emerald-700 dark:text-emerald-400">
                          Gate Pass: <span className="font-semibold">{r.gateNumber}</span> ({r.gateVerificationStatus === "verified" ? "Verified" : "Pending gate verification"})
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {r.receiptId && <DocumentLinks type="receipt" id={r.receiptId} size="sm" />}
                      {r.upiUri && a.paymentStatus !== "paid" && a.status !== "cancelled" && (
                        <Button size="sm" variant="outline" onClick={() => setQrRow(r)}><QrCode className="size-3.5" /> Payment QR</Button>
                      )}
                      {manage && a.status === "reserved" && (
                        <Button size="sm" onClick={() => {
                          setCompleteRow(r);
                          setCompleteForm({ vehicleNumber: a.vehicleNumber ?? "", driverName: "", driverMobile: "", vendorName: a.vendorName ?? r.farmerName, packetCount: String(a.packetCount), billAmount: String(a.totalCharges), paymentStatus: a.paymentStatus === "paid" ? "paid" : "pending", remarks: "" });
                          setFormErr(null);
                        }}><CheckCircle2 className="size-3.5" /> Repack &amp; Gate Pass</Button>
                      )}
                      {a.gateEntryId && <DocumentLinks type="gate-pass" id={a.gateEntryId} size="sm" />}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Reserve Shed Slot Dialog */}
      <FormDialog open={allocOpen} onOpenChange={(v) => !busy && setAllocOpen(v)} title="Reserve shed slot for repacking" description="Claim a bond and allocate available shed capacity for fresh potato repacking and delivery." onSubmit={() => void saveAlloc()} loading={busy} submitLabel="Reserve shed slot" wide error={formErr}>
        <FormSection title="Bond & shed selection">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Potato Bond" required>
              <SelectNative value={allocForm.bondId} onChange={(e) => {
                const bid = e.target.value;
                const b = bondsData?.rows?.find((x) => x.id === Number(bid));
                setAllocForm((f) => ({ ...f, bondId: bid, packetCount: b ? String(b.remainingPackets || b.packetCount) : f.packetCount, vehicleNumber: b?.vehicleNumber ?? f.vehicleNumber }));
              }}>
                <option value="">Select bond</option>
                {(bondsData?.rows ?? []).filter((b) => b.status !== "cancelled").map((b) => (
                  <option key={b.id} value={b.id}>{b.bondNumber} · {b.farmerName} ({b.remainingPackets || b.packetCount} pkts)</option>
                ))}
              </SelectNative>
            </Field>
            <Field label="Allocate Shed" required>
              <SelectNative value={allocForm.shedId} onChange={(e) => setAllocForm({ ...allocForm, shedId: e.target.value, chamberId: "" })}>
                <option value="">Select shed</option>
                {data.sheds.map((sh) => {
                  const avail = Math.max(0, sh.capacityPackets - sh.occupiedPackets);
                  return <option key={sh.id} value={sh.id} disabled={avail <= 0}>Shed {sh.code} · {sh.name} ({fmt.num(avail)} pkts free)</option>;
                })}
              </SelectNative>
            </Field>
            <Field label="Packets to repack" required><Input type="number" min={1} value={allocForm.packetCount} onChange={(e) => setAllocForm({ ...allocForm, packetCount: e.target.value })} /></Field>
            <Field label="Charge per packet (₹)" required><Input type="number" min={0} step="0.01" value={allocForm.chargePerPacket} onChange={(e) => setAllocForm({ ...allocForm, chargePerPacket: e.target.value })} /></Field>
            <Field label="Farmer / Vendor name"><Input value={allocForm.vendorName} onChange={(e) => setAllocForm({ ...allocForm, vendorName: e.target.value })} placeholder="Buyer or farmer name" /></Field>
            <Field label="Truck number"><Input value={allocForm.vehicleNumber} onChange={(e) => setAllocForm({ ...allocForm, vehicleNumber: e.target.value.toUpperCase() })} placeholder="e.g. UP25AB1234" className="font-mono uppercase" /></Field>
          </div>
          {Number(allocForm.packetCount) > 0 && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs">
              Total repacking charges: <span className="font-semibold text-foreground">{inr(Number(allocForm.packetCount) * Number(allocForm.chargePerPacket || 0))}</span>
              {allocData?.companyUpiId && Number(allocForm.chargePerPacket || 0) > 0 && (
                <div className="mt-2 flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/qr?text=${encodeURIComponent(`upi://pay?pa=${allocData.companyUpiId}&pn=${allocData.companyName}&am=${(Number(allocForm.packetCount) * Number(allocForm.chargePerPacket || 0)).toFixed(2)}&cu=INR`)}`} alt="UPI QR" className="size-20 rounded border bg-white p-1" />
                  <div>
                    <p className="font-semibold text-foreground">Scan UPI QR to pay</p>
                    <p className="text-muted-foreground">UPI ID: {allocData.companyUpiId}</p>
                    <label className="mt-1.5 inline-flex items-center gap-1.5 font-medium text-foreground">
                      <input type="checkbox" checked={allocForm.markPaid} onChange={(e) => setAllocForm({ ...allocForm, markPaid: e.target.checked })} />
                      Payment received
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
        </FormSection>
      </FormDialog>

      {/* UPI Payment QR Modal */}
      <Dialog open={Boolean(qrRow)} onOpenChange={(v) => !v && setQrRow(null)}>
        <DialogContent className="max-w-sm text-center">
          <DialogHeader><DialogTitle>Pay Shed Charges via UPI</DialogTitle></DialogHeader>
          {qrRow?.upiUri && (
            <div className="space-y-3 py-2">
              <p className="text-sm font-medium">{qrRow.allocation.allocationNumber} · Bond {qrRow.bondNumber}</p>
              <p className="text-2xl font-bold text-primary">{inr(qrRow.allocation.totalCharges)}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/qr?text=${encodeURIComponent(qrRow.upiUri)}`} alt="UPI Payment QR" className="mx-auto size-48 rounded-xl border bg-white p-2" />
              <p className="text-xs text-muted-foreground">UPI ID: {allocData?.companyUpiId}</p>
              {manage && <Button className="w-full" disabled={busy} onClick={() => void markAllocPaid(qrRow.allocation.id)}>Mark Payment Received</Button>}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Complete Repacking & Generate Gate Pass Dialog */}
      <FormDialog open={Boolean(completeRow)} onOpenChange={(v) => !busy && !v && setCompleteRow(null)} title="Complete repacking & generate gate pass" description="Enter the loaded truck details to issue a QR-coded gate pass with bill charges." onSubmit={() => void submitComplete()} loading={busy} submitLabel="Generate gate pass" error={formErr}>
        <FormSection title="Truck & delivery details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Truck number" required><Input value={completeForm.vehicleNumber} onChange={(e) => setCompleteForm({ ...completeForm, vehicleNumber: e.target.value.toUpperCase() })} placeholder="e.g. UP25AB1234" className="font-mono uppercase" /></Field>
            <Field label="Farmer / Vendor name" required><Input value={completeForm.vendorName} onChange={(e) => setCompleteForm({ ...completeForm, vendorName: e.target.value })} /></Field>
            <Field label="Packets loaded" required><Input type="number" min={1} value={completeForm.packetCount} onChange={(e) => setCompleteForm({ ...completeForm, packetCount: e.target.value })} /></Field>
            <Field label="Bill charges (₹)" required><Input type="number" min={0} step="0.01" value={completeForm.billAmount} onChange={(e) => setCompleteForm({ ...completeForm, billAmount: e.target.value })} /></Field>
            <Field label="Driver name"><Input value={completeForm.driverName} onChange={(e) => setCompleteForm({ ...completeForm, driverName: e.target.value })} /></Field>
            <Field label="Driver mobile"><Input value={completeForm.driverMobile} onChange={(e) => setCompleteForm({ ...completeForm, driverMobile: e.target.value })} /></Field>
            <Field label="Payment status">
              <SelectNative value={completeForm.paymentStatus} onChange={(e) => setCompleteForm({ ...completeForm, paymentStatus: e.target.value as "pending" | "paid" })}>
                <option value="pending">Pending (UPI QR on Gate Pass)</option>
                <option value="paid">Paid</option>
              </SelectNative>
            </Field>
          </div>
          <Field label="Remarks"><Input value={completeForm.remarks} onChange={(e) => setCompleteForm({ ...completeForm, remarks: e.target.value })} placeholder="Optional" /></Field>
        </FormSection>
      </FormDialog>
    </div>
  );
}
