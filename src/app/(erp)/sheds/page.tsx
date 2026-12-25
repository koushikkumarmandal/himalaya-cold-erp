"use client";

import * as React from "react";
import Link from "next/link";
import { Boxes, Layers, Plus, RefreshCw, Search, Warehouse } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { shedSchema } from "@/lib/validations";
import { apiSend } from "@/lib/api";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fmt } from "@/lib/format";
import { cn } from "@/lib/utils";

type ShedAlloc = {
  id: number;
  allocationNumber: string;
  shedId: number;
  bondId: number;
  bondNumber: string;
  farmerName: string;
  allocatedPackets: number;
  remainingPackets: number;
  allocatedAt: string;
  status: string;
};

type Shed = {
  id: number;
  code: string;
  name: string;
  description: string | null;
  capacityPackets: number;
  capacityKg: number;
  occupiedPackets: number;
  availablePackets: number;
  occupiedKg: number;
  pct: number;
  isActive: boolean;
  allocations: ShedAlloc[];
};

type Tree = {
  sheds: Shed[];
  summary: {
    totalCapacityPackets: number;
    totalOccupiedPackets: number;
    remainingPackets: number;
    occupancyPct: number;
    totalSheds: number;
  };
};

function tone(pct: number) {
  if (pct >= 90) return { bar: "bg-rose-500", chip: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" };
  if (pct >= 75) return { bar: "bg-amber-500", chip: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" };
  return { bar: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" };
}

export default function ShedsPage() {
  const can = useCan();
  const { data, error, isLoading, isValidating, mutate } = useApi<Tree>("/api/sheds");
  const manage = can("sheds.manage");
  const [shedOpen, setShedOpen] = React.useState(false);
  const [shedForm, setShedForm] = React.useState({ code: "", name: "", description: "", capacityPackets: "", capacityKg: "" });
  const [bondSearch, setBondSearch] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [formErr, setFormErr] = React.useState<string | null>(null);

  if (isLoading && !data) return <PageSkeleton />;
  if (error && !data) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Storage & Dispatch" title="Shed Management" description="Shed capacity, live occupancy and bond-wise inventory." />
        <ErrorState message={error instanceof Error ? error.message : "Could not load sheds."} onRetry={() => void mutate()} />
      </div>
    );
  }
  if (!data) return null;

  const totalCap = data.sheds.reduce((a, s) => a + Number(s.capacityPackets), 0);
  const totalOcc = data.sheds.reduce((a, s) => a + Number(s.occupiedPackets), 0);
  const totalAvail = Math.max(0, totalCap - totalOcc);
  const occPct = totalCap ? Math.min(100, Math.round((totalOcc / totalCap) * 100)) : 0;

  async function saveShed() {
    setFormErr(null);
    const parsed = shedSchema.safeParse(shedForm);
    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message ?? "Check the shed details");
      return;
    }
    setBusy(true);
    try {
      await apiSend("/api/sheds", "POST", parsed.data);
      toast.success("Shed created");
      setShedOpen(false);
      await refreshApi("/api/sheds", "/api/options?type=sheds", "/api/dashboard");
      await mutate();
    } catch (e) {
      const m = e instanceof Error ? e.message : "Could not create shed";
      setFormErr(m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Storage & Dispatch"
        title="Shed Management"
        description="Monitor shed capacities, available space, and bond-wise packet inventory across all cold storage sheds."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}>
              <RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh
            </Button>
            {manage && (
              <Button
                size="sm"
                onClick={() => {
                  setShedForm({ code: "", name: "", description: "", capacityPackets: "", capacityKg: "" });
                  setFormErr(null);
                  setShedOpen(true);
                }}
              >
                <Plus /> Add Shed
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total Shed Capacity" value={`${fmt.num(totalCap)} pkts`} hint={`Across ${data.sheds.length} sheds`} icon={<Warehouse />} tone="blue" />
        <StatCard label="Occupied Packets" value={`${fmt.num(totalOcc)} pkts`} hint={`${occPct}% capacity in use`} icon={<Boxes />} tone={occPct >= 85 ? "rose" : occPct >= 70 ? "amber" : "green"} progress={occPct} />
        <StatCard label="Available Capacity" value={`${fmt.num(totalAvail)} pkts`} hint="Ready for bond claims" icon={<Layers />} tone="green" />
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="relative max-w-xs flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input value={bondSearch} onChange={(e) => setBondSearch(e.target.value)} placeholder="Search stored Bond ID or Farmer…" className="pl-9" />
        </div>
        <Link href="/claims" className="text-xs font-medium text-primary hover:underline">
          Go to Bond Claiming →
        </Link>
      </div>

      <div className="space-y-4">
        {data.sheds.map((sh) => {
          const t = tone(sh.pct);
          const filteredAllocs = (sh.allocations ?? []).filter((a) => {
            if (!bondSearch.trim()) return true;
            const q = bondSearch.toLowerCase();
            return a.bondNumber.toLowerCase().includes(q) || a.farmerName.toLowerCase().includes(q);
          });
          return (
            <Card key={sh.id} className="overflow-hidden">
              <CardHeader className="flex-col gap-4 border-b border-border/70 bg-muted/20 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3.5">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Warehouse className="size-5" />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base">
                        Shed {sh.code} <span className="font-normal text-muted-foreground">· {sh.name}</span>
                      </CardTitle>
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", t.chip)}>{sh.pct}% full</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Total: {fmt.num(sh.capacityPackets)} pkts · Occupied: <b className="text-foreground">{fmt.num(sh.occupiedPackets)} pkts</b> · Available:{" "}
                      <b className="text-emerald-600 dark:text-emerald-400">{fmt.num(sh.availablePackets)} pkts</b>
                    </p>
                  </div>
                </div>
                <div className="w-full min-w-[180px] sm:w-56">
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>{fmt.num(sh.occupiedPackets)} occupied</span>
                    <span>{fmt.num(sh.capacityPackets)} max</span>
                  </div>
                  <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-muted">
                    <div className={cn("h-full rounded-full transition-all", t.bar)} style={{ width: `${Math.min(100, sh.pct)}%` }} />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="p-4">
                {filteredAllocs.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-xs text-muted-foreground">
                    {bondSearch ? "No matching bonds stored in this shed." : "No claimed bonds currently stored in this shed."}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b text-[11px] uppercase text-muted-foreground">
                          <th className="py-2 pr-3">Bond ID</th>
                          <th className="py-2 pr-3">Farmer Name</th>
                          <th className="py-2 pr-3 text-right">Claimed / Allocated</th>
                          <th className="py-2 pr-3 text-right">Stored Remaining</th>
                          <th className="py-2 text-right">Allocation Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {filteredAllocs.map((a) => (
                          <tr key={a.id} className="hover:bg-muted/30">
                            <td className="py-2 pr-3 font-semibold text-primary">
                              <Link href={`/bonds/${a.bondId}`} className="hover:underline">
                                {a.bondNumber}
                              </Link>
                            </td>
                            <td className="py-2 pr-3">{a.farmerName}</td>
                            <td className="py-2 pr-3 text-right tabular-nums">{fmt.num(a.allocatedPackets)} pkts</td>
                            <td className="py-2 pr-3 text-right font-semibold tabular-nums">{fmt.num(a.remainingPackets)} pkts</td>
                            <td className="py-2 text-right text-muted-foreground">{fmt.date(a.allocatedAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <FormDialog
        open={shedOpen}
        onOpenChange={(v) => !busy && setShedOpen(v)}
        title="Add Storage Shed"
        description="Create a new shed with its maximum packet capacity."
        onSubmit={() => void saveShed()}
        loading={busy}
        submitLabel="Create Shed"
        error={formErr}
      >
        <FormSection title="Shed details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Shed code" required>
              <Input value={shedForm.code} onChange={(e) => setShedForm({ ...shedForm, code: e.target.value.toUpperCase() })} maxLength={10} placeholder="e.g. A" />
            </Field>
            <Field label="Shed name" required>
              <Input value={shedForm.name} onChange={(e) => setShedForm({ ...shedForm, name: e.target.value })} placeholder="e.g. Shed A" />
            </Field>
            <Field label="Total packet capacity" required>
              <Input type="number" min={1} value={shedForm.capacityPackets} onChange={(e) => setShedForm({ ...shedForm, capacityPackets: e.target.value })} />
            </Field>
            <Field label="Weight capacity (kg)" required>
              <Input type="number" min={1} step="0.01" value={shedForm.capacityKg} onChange={(e) => setShedForm({ ...shedForm, capacityKg: e.target.value })} />
            </Field>
          </div>
          <Field label="Description">
            <Input value={shedForm.description} onChange={(e) => setShedForm({ ...shedForm, description: e.target.value })} placeholder="Optional" />
          </Field>
        </FormSection>
      </FormDialog>
    </div>
  );
}
