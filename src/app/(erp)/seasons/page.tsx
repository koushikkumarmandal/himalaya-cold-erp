"use client";

import * as React from "react";
import { CalendarRange, CheckCircle2, IndianRupee, Pencil, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { seasonSchema } from "@/lib/validations";
import { apiSend } from "@/lib/api";
import { fmt } from "@/lib/format";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type SeasonRow = {
  id: number; name: string; startDate: string; endDate: string; status: string; bondPrefix: string; storageRatePerPacket: number;
  loadingChargePerPacket: number; unloadingChargePerPacket: number; isCurrent: boolean; notes: string | null;
  bondsCount: number; storedPackets: number; releasedPackets: number; invoiced: number; collected: number; outstanding: number;
};

const blank = () => {
  const y = Number(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 4));
  return { name: `Season ${y}-${String((y + 1) % 100).padStart(2, "0")}`, startDate: `${y}-10-01`, endDate: `${y + 1}-09-30`, status: "upcoming", bondPrefix: `S${String((y + 1) % 100).padStart(2, "0")}`, storageRatePerPacket: "300", loadingChargePerPacket: "0", unloadingChargePerPacket: "0", isCurrent: false, notes: "" };
};

export default function SeasonsPage() {
  const can = useCan();
  const { data: rows, error, isLoading, isValidating, mutate } = useApi<SeasonRow[]>("/api/seasons");
  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<SeasonRow | null>(null);
  const [form, setForm] = React.useState(blank());
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  if (isLoading && !rows) return <PageSkeleton />;
  if (error && !rows) return <div className="space-y-5"><PageHeader eyebrow="Administration" title="Seasons" description="Potato seasons, default service rates, bond prefixes and historic performance." /><ErrorState message={error instanceof Error ? error.message : "Could not load seasons."} onRetry={() => void mutate()} /></div>;
  const seasons = rows ?? [];
  const current = seasons.find((s) => s.isCurrent) ?? seasons.find((s) => s.status === "active");

  function openNew() { setEditing(null); setForm(blank()); setErr(null); setOpen(true); }
  function openEdit(s: SeasonRow) {
    setEditing(s);
    setForm({ name: s.name, startDate: s.startDate, endDate: s.endDate, status: s.status, bondPrefix: s.bondPrefix, storageRatePerPacket: String(s.storageRatePerPacket), loadingChargePerPacket: String(s.loadingChargePerPacket), unloadingChargePerPacket: String(s.unloadingChargePerPacket), isCurrent: s.isCurrent, notes: s.notes ?? "" });
    setErr(null); setOpen(true);
  }

  async function submit() {
    setErr(null);
    const parsed = seasonSchema.safeParse(form);
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the season details"); return; }
    setBusy(true);
    try {
      await apiSend(editing ? `/api/seasons/${editing.id}` : "/api/seasons", editing ? "PATCH" : "POST", parsed.data);
      toast.success(editing ? `Season ${form.name} updated` : `Season ${form.name} created`);
      setOpen(false);
      await refreshApi("/api/seasons", "/api/options?type=seasons", "/api/dashboard");
      await mutate();
    } catch (e) { const m = e instanceof Error ? e.message : "Could not save season"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Administration" title="Seasons" description="Potato seasons, default service rates, bond prefixes and historic performance." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("seasons.manage") && <Button size="sm" onClick={openNew}><Plus /> New season</Button>}
        </>
      } />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Current season" value={current?.name ?? "—"} hint={current ? `${fmt.date(current.startDate)} → ${fmt.date(current.endDate)}` : "No active season set"} icon={<CalendarRange />} tone="blue" />
        <StatCard label="Bond prefix" value={current?.bondPrefix ?? "—"} hint="Used in season-wise bond numbering" icon={<CheckCircle2 />} tone="green" />
        <StatCard label="Storage rate" value={current ? fmt.inr(current.storageRatePerPacket, 2) : "—"} hint="Default charge per packet for new bonds" icon={<IndianRupee />} tone="amber" />
        <StatCard label="Season collections" value={fmt.inr(current?.collected ?? 0)} hint={`${fmt.inr(current?.outstanding ?? 0)} outstanding · ${fmt.num(current?.bondsCount ?? 0)} bonds`} icon={<IndianRupee />} tone="violet" />
      </div>

      {seasons.length === 0 ? <ErrorState message="No seasons configured yet. Create a season before registering bonds." /> : (
        <div className="space-y-4">
          {seasons.map((s) => (
            <Card key={s.id} className="overflow-hidden">
              <CardHeader className="flex-col gap-3 border-b border-border/70 bg-muted/20 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3.5">
                  <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", s.isCurrent ? "bg-primary text-primary-foreground shadow-sm" : "bg-muted text-muted-foreground")}><CalendarRange className="size-5" /></span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold">{s.name}</h3><StatusBadge kind="season" status={s.status} />{s.isCurrent && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">Current season</span>}</div>
                    <p className="mt-1 text-xs text-muted-foreground">{fmt.date(s.startDate)} → {fmt.date(s.endDate)} · Bond prefix <span className="font-mono font-semibold text-foreground">{s.bondPrefix}</span> · Storage {fmt.inr(s.storageRatePerPacket, 2)}/pkt · Loading {fmt.inr(s.loadingChargePerPacket, 2)}/pkt · Unloading {fmt.inr(s.unloadingChargePerPacket, 2)}/pkt</p>
                  </div>
                </div>
                {can("seasons.manage") && <Button size="sm" variant="outline" className="shrink-0" onClick={() => openEdit(s)}><Pencil className="size-3.5" /> Edit season</Button>}
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  ["Bonds", fmt.num(s.bondsCount), ""], ["Stored packets", fmt.num(s.storedPackets), "text-primary"], ["Released packets", fmt.num(s.releasedPackets), "text-violet-600"],
                  ["Invoiced", fmt.inr(s.invoiced), ""], ["Collected", fmt.inr(s.collected), "text-emerald-600"], ["Outstanding", fmt.inr(s.outstanding), "text-amber-600"],
                ].map(([label, value, cls]) => <div key={label}><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p><p className={cn("mt-1 text-base font-semibold tabular-nums", cls)}>{value}</p></div>)}
                {s.notes && <p className="col-span-full border-t border-border/60 pt-3 text-xs text-muted-foreground">{s.notes}</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <FormDialog open={open} onOpenChange={(v) => !busy && setOpen(v)} title={editing ? `Edit season · ${editing.name}` : "Create new season"} description="Default rates apply to new bonds and loading or unloading charges. Bond numbers use the season prefix." onSubmit={() => void submit()} loading={busy} submitLabel={editing ? "Save season" : "Create season"} error={err} wide>
        <FormSection title="Season identity">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Season name" required hint="e.g. Season 2027-28"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Bond prefix" required hint="Letters and numbers only, e.g. S28"><Input value={form.bondPrefix} onChange={(e) => setForm({ ...form, bondPrefix: e.target.value.toUpperCase() })} maxLength={8} className="font-mono uppercase" /></Field>
            <Field label="Start date" required><Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
            <Field label="End date" required><Input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
            <Field label="Status" required hint="A season with stock in storage cannot be closed."><SelectNative value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="upcoming">Upcoming</option><option value="active">Active</option><option value="closed">Closed</option></SelectNative></Field>
            <div className="flex items-end pb-2"><label className="flex items-start gap-2.5 text-sm"><input type="checkbox" checked={form.isCurrent} onChange={(e) => setForm({ ...form, isCurrent: e.target.checked, status: e.target.checked && form.status === "upcoming" ? "active" : form.status })} className="mt-0.5 size-4 rounded accent-brand-600" /><span><span className="block font-medium">Set as current season</span><span className="block text-xs text-muted-foreground">Used as the default for new bonds.</span></span></label></div>
          </div>
        </FormSection>
        <FormSection title="Default service rates">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Storage rate (₹ per packet)" required><Input type="number" min={0} step="0.01" value={form.storageRatePerPacket} onChange={(e) => setForm({ ...form, storageRatePerPacket: e.target.value })} /></Field>
            <Field label="Loading charge (₹ per packet)"><Input type="number" min={0} step="0.01" value={form.loadingChargePerPacket} onChange={(e) => setForm({ ...form, loadingChargePerPacket: e.target.value })} /></Field>
            <Field label="Unloading charge (₹ per packet)"><Input type="number" min={0} step="0.01" value={form.unloadingChargePerPacket} onChange={(e) => setForm({ ...form, unloadingChargePerPacket: e.target.value })} /></Field>
          </div>
          <Field label="Notes"><Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Internal note about this season (optional)" /></Field>
        </FormSection>
      </FormDialog>
    </div>
  );
}
