"use client";

import * as React from "react";
import { Boxes, Grid3X3, Layers, Plus, RefreshCw, Warehouse } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { chamberSchema, locationSchema, shedSchema } from "@/lib/validations";
import { apiSend } from "@/lib/api";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { fmt } from "@/lib/format";
import { cn } from "@/lib/utils";

type Loc = { id: number; chamberId: number; floor: string; rowLabel: string; capacityPackets: number; capacityKg: number; occupiedPackets: number; occupiedKg: number; pct: number };
type Chamber = { id: number; shedId: number; code: string; name: string; capacityPackets: number; capacityKg: number; occupiedPackets: number; occupiedKg: number; pct: number; locations: Loc[] };
type Shed = { id: number; code: string; name: string; description: string | null; capacityPackets: number; capacityKg: number; occupiedPackets: number; occupiedKg: number; pct: number; isActive: boolean; chambers: Chamber[] };
type Tree = { sheds: Shed[]; summary: { totalCapacityPackets: number; totalOccupiedPackets: number; remainingPackets: number; occupancyPct: number; totalSheds: number; totalChambers: number; totalLocations: number } };

function tone(pct: number) {
  if (pct >= 90) return { bar: "bg-rose-500", text: "text-rose-600 dark:text-rose-400", chip: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" };
  if (pct >= 75) return { bar: "bg-amber-500", text: "text-amber-600 dark:text-amber-400", chip: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" };
  return { bar: "bg-emerald-500", text: "text-emerald-600 dark:text-emerald-400", chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" };
}

export default function ShedsPage() {
  const can = useCan();
  const { data, error, isLoading, isValidating, mutate } = useApi<Tree>("/api/sheds");
  const manage = can("sheds.manage");
  const [shedOpen, setShedOpen] = React.useState(false);
  const [shedForm, setShedForm] = React.useState({ code: "", name: "", description: "", capacityPackets: "", capacityKg: "" });
  const [chamberOpen, setChamberOpen] = React.useState(false);
  const [chamberForm, setChamberForm] = React.useState({ shedId: "", code: "", name: "", capacityPackets: "", capacityKg: "" });
  const [locOpen, setLocOpen] = React.useState(false);
  const [locForm, setLocForm] = React.useState({ chamberId: "", floor: "", rowLabel: "", capacityPackets: "", capacityKg: "" });
  const [busy, setBusy] = React.useState(false);
  const [formErr, setFormErr] = React.useState<string | null>(null);

  if (isLoading && !data) return <PageSkeleton />;
  if (error && !data) return <div className="space-y-5"><PageHeader eyebrow="Operations" title="Sheds & chambers" description="Storage capacity, chamber allocation and live occupancy." /><ErrorState message={error instanceof Error ? error.message : "Could not load sheds."} onRetry={() => void mutate()} /></div>;
  if (!data) return null;
  const s = data.summary;

  async function afterChange(msg: string) {
    toast.success(msg);
    await refreshApi("/api/sheds", "/api/options?type=sheds", "/api/options?type=chambers", "/api/options?type=locations", "/api/dashboard");
    await mutate();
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
          <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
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
    </div>
  );
}
