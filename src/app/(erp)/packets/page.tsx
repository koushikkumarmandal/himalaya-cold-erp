"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowRightLeft, Boxes, PackageCheck, PackageX, QrCode, RefreshCw, ScanLine, Search, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery, useUrlParam } from "@/hooks/use-list";
import { useChamberOptions, useLocationOptions, useSeasonOptions, useShedOptions } from "@/hooks/use-options";
import { apiFetch, apiSend, type ListResponse } from "@/lib/api";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { fmt } from "@/lib/format";

type PacketRow = {
  id: number; packetCode: string; qrCode: string; farmerId: number; farmerName: string; farmerCode: string; bondId: number; bondNumber: string;
  variety: string; weightKg: number; shedId: number | null; shedCode: string | null; chamberId: number | null; chamberCode: string | null;
  locationId: number | null; floor: string | null; rowLabel: string | null; storageDate: string; status: string; releasedAt: string | null;
};
type Stats = { byStatus: Record<string, { packets: number; kg: number }>; total: number; inStock: { packets: number; kg: number } };
type Movement = { id: number; movementType: string; quantity: number; weightKg: number; notes: string | null; createdAt: string };
type PacketDetail = {
  packet: PacketRow & { qrCode: string }; farmerName: string; farmerCode: string; farmerMobile: string; bondNumber: string; seasonName: string;
  shedName: string | null; chamberName: string | null; movements: Movement[];
};

const emptyTransfer = { toShedId: "", toChamberId: "", toLocationId: "", notes: "" };

export default function PacketsPage() {
  const can = useCan();
  const [bondId] = useUrlParam("bondId");
  const [status, setStatus] = React.useState("");
  const [seasonId, setSeasonId] = React.useState("");
  const [shedId, setShedId] = React.useState("");
  const list = useListQuery({ status: status || undefined, seasonId: seasonId || undefined, shedId: shedId || undefined, bondId: bondId || undefined });
  const { data, error, isLoading, isValidating, mutate } = useApi<ListResponse<PacketRow>>(`/api/packets?${list.qs}`);
  const { data: stats, mutate: mutateStats } = useApi<Stats>(`/api/packets/stats${seasonId ? `?seasonId=${seasonId}` : ""}`);
  const { data: seasons } = useSeasonOptions();
  const { data: sheds } = useShedOptions();
  const rows = data?.rows ?? [];

  const [selected, setSelected] = React.useState<number[]>([]);
  React.useEffect(() => { setSelected([]); }, [list.qs]);
  function toggle(id: number) { setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])); }

  const [scanCode, setScanCode] = React.useState("");
  const [scanBusy, setScanBusy] = React.useState(false);
  const [detail, setDetail] = React.useState<PacketDetail | null>(null);
  const [detailOpen, setDetailOpen] = React.useState(false);

  const [transferOpen, setTransferOpen] = React.useState(false);
  const [transfer, setTransfer] = React.useState(emptyTransfer);
  const [markOpen, setMarkOpen] = React.useState(false);
  const [markType, setMarkType] = React.useState<"damaged" | "missing">("damaged");
  const [markNotes, setMarkNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [formErr, setFormErr] = React.useState<string | null>(null);
  const { data: chambersRaw } = useChamberOptions();
  const { data: locationsRaw } = useLocationOptions();
  const chambers = (chambersRaw ?? []).filter((c) => c.shedId === Number(transfer.toShedId));
  const locations = (locationsRaw ?? []).filter((l) => l.chamberId === Number(transfer.toChamberId));

  async function openDetail(id: number) {
    try { setDetail(await apiFetch<PacketDetail>(`/api/packets/${id}`)); setDetailOpen(true); } catch (e) { toast.error(e instanceof Error ? e.message : "Could not open packet"); }
  }
  async function doScan() {
    const code = scanCode.trim();
    if (!code) { toast.error("Enter or scan a packet QR code"); return; }
    setScanBusy(true);
    try { const d = await apiFetch<PacketDetail>(`/api/packets/scan?code=${encodeURIComponent(code)}`); setDetail(d); setDetailOpen(true); setScanCode(""); } catch (e) { toast.error(e instanceof Error ? e.message : "Packet not found"); } finally { setScanBusy(false); }
  }
  async function afterChange(msg: string) {
    toast.success(msg); setSelected([]); setTransferOpen(false); setMarkOpen(false);
    await refreshApi("/api/packets", "/api/bonds", "/api/sheds", "/api/dashboard");
    await mutate(); await mutateStats();
  }
  async function submitTransfer() {
    setFormErr(null);
    if (!transfer.toShedId || !transfer.toChamberId) { setFormErr("Select the destination shed and chamber"); return; }
    setBusy(true);
    try {
      const res = await apiSend<{ transferred: number; to: string }>("/api/packets/transfer", "POST", { packetIds: selected, toShedId: Number(transfer.toShedId), toChamberId: Number(transfer.toChamberId), toLocationId: transfer.toLocationId ? Number(transfer.toLocationId) : null, notes: transfer.notes || null });
      await afterChange(`${res.transferred} packet${res.transferred === 1 ? "" : "s"} transferred to ${res.to}`);
    } catch (e) { const m = e instanceof Error ? e.message : "Could not transfer packets"; setFormErr(m); toast.error(m); } finally { setBusy(false); }
  }
  async function submitMark() {
    setFormErr(null);
    setBusy(true);
    try {
      const res = await apiSend<{ updated: number; type: string }>("/api/packets/mark", "POST", { packetIds: selected, type: markType, notes: markNotes || null });
      await afterChange(`${res.updated} packet${res.updated === 1 ? "" : "s"} marked as ${res.type}`);
    } catch (e) { const m = e instanceof Error ? e.message : "Could not update packets"; setFormErr(m); toast.error(m); } finally { setBusy(false); }
  }

  const by = stats?.byStatus;
  const columns: ColumnDef<PacketRow, any>[] = [
    {
      id: "select", header: "", enableSorting: false,
      cell: ({ row }) => (can("packets.manage") && ["stored", "transferred"].includes(row.original.status) ? <input type="checkbox" checked={selected.includes(row.original.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(row.original.id)} className="size-4 rounded border-border accent-brand-600" aria-label={`Select packet ${row.original.packetCode}`} /> : null),
    },
    { id: "packet", header: "Packet", cell: ({ row }) => <div><p className="font-mono text-[12px] font-semibold text-primary">{row.original.packetCode}</p><p className="text-[11px] text-muted-foreground">{row.original.variety} · {fmt.num(row.original.weightKg)} kg</p></div> },
    { id: "farmer", header: "Farmer / Bond", cell: ({ row }) => <div><Link href={`/farmers/${row.original.farmerId}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-primary hover:underline">{row.original.farmerName}</Link><p className="text-[11px] text-muted-foreground"><Link href={`/bonds/${row.original.bondId}`} onClick={(e) => e.stopPropagation()} className="hover:text-primary hover:underline">{row.original.bondNumber}</Link> · {row.original.farmerCode}</p></div> },
    { id: "location", header: "Storage location", cell: ({ row }) => <div>{row.original.shedCode ? <><p className="text-[13px] font-medium">Shed {row.original.shedCode} / {row.original.chamberCode}</p><p className="text-[11px] text-muted-foreground">{row.original.floor ? `Floor ${row.original.floor} · Row ${row.original.rowLabel}` : "No floor row"}</p></> : <span className="text-muted-foreground">Not in storage</span>}</div> },
    { id: "date", header: "Stored / released", cell: ({ row }) => <div><p className="text-[12px]">{fmt.date(row.original.storageDate)}</p>{row.original.releasedAt && <p className="text-[11px] text-muted-foreground">Released {fmt.date(row.original.releasedAt)}</p>}</div> },
    { id: "status", header: "Status", cell: ({ row }) => <StatusBadge kind="packet" status={row.original.status} /> },
    { id: "qr", header: "", enableSorting: false, cell: ({ row }) => <Button variant="ghost" size="icon-sm" title="View QR and movement history" onClick={(e) => { e.stopPropagation(); void openDetail(row.original.id); }}><QrCode /></Button> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Operations" title="Packet inventory" description="Packet-level traceability from loading to release, with location history, transfers and QR scanning." actions={
        <Button variant="outline" size="sm" onClick={() => { void mutate(); void mutateStats(); }} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
      } />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Packets in stock" value={fmt.num(stats?.inStock.packets ?? 0)} hint={`${fmt.num(stats?.inStock.kg ?? 0)} kg currently in storage`} icon={<Boxes />} tone="blue" />
        <StatCard label="Stored / transferred" value={`${fmt.num(by?.stored.packets ?? 0)} / ${fmt.num(by?.transferred.packets ?? 0)}`} hint="Transferred packets are stored in a new location" icon={<ArrowRightLeft />} tone="green" />
        <StatCard label="Released packets" value={fmt.num(by?.released.packets ?? 0)} hint={`${fmt.num(by?.released.kg ?? 0)} kg dispatched to farmers`} icon={<PackageCheck />} tone="violet" />
        <StatCard label="Damaged / missing" value={`${fmt.num(by?.damaged.packets ?? 0)} / ${fmt.num(by?.missing.packets ?? 0)}`} hint="Removed from stock after verification" icon={<TriangleAlert />} tone="rose" />
      </div>

      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="flex-1">
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">Scan or enter packet QR code to verify a bag</label>
            <div className="flex gap-2">
              <div className="relative flex-1"><ScanLine className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={scanCode} onChange={(e) => setScanCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void doScan(); } }} placeholder="e.g. PKT-2027-000123 or full QR text" className="pl-9 font-mono text-xs" /></div>
              <Button variant="outline" onClick={() => void doScan()} disabled={scanBusy}>{scanBusy ? "Searching…" : "Verify packet"}</Button>
            </div>
          </div>
          <p className="max-w-xs text-[11px] leading-relaxed text-muted-foreground">The packet code and QR code are printed on every bag. A scan shows the current location, bond and full movement history.</p>
        </div>
      </Card>

      {error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load packets."} onRetry={() => void mutate()} /> : (
        <Card className="overflow-hidden">
          <DataTable
            columns={columns} data={rows} loading={isLoading || (isValidating && rows.length === 0)} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
            onPageChange={list.setPage} onPageSizeChange={list.setPageSize} onRowClick={(r) => void openDetail(r.id)}
            emptyTitle={list.debouncedQ || status || seasonId || shedId || bondId ? "No packets match your filters" : "No packets in inventory yet"}
            emptyDescription="Packets are created automatically when loading is recorded. Clear filters to see all packets."
            toolbar={
              <>
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px] flex-1 sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search packet code, bond, farmer…" className="h-9 pl-9" /></div>
                  <SelectNative value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-[140px]" aria-label="Status filter"><option value="">All statuses</option><option value="in_stock">In stock</option><option value="stored">Stored</option><option value="transferred">Transferred</option><option value="released">Released</option><option value="damaged">Damaged</option><option value="missing">Missing</option></SelectNative>
                  <SelectNative value={seasonId} onChange={(e) => setSeasonId(e.target.value)} className="h-9 w-[140px]" aria-label="Season filter"><option value="">All seasons</option>{(seasons ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectNative>
                  <SelectNative value={shedId} onChange={(e) => setShedId(e.target.value)} className="h-9 w-[120px]" aria-label="Shed filter"><option value="">All sheds</option>{(sheds ?? []).map((s) => <option key={s.id} value={s.id}>Shed {s.code}</option>)}</SelectNative>
                  {bondId && <Link href="/packets" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-3 text-[11px] font-medium text-primary hover:bg-primary/10">Bond #{bondId} · Clear filter</Link>}
                </div>
                {can("packets.manage") && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs font-medium text-muted-foreground">{selected.length} selected</span>
                    <Button size="sm" variant="outline" disabled={selected.length === 0} onClick={() => { setTransfer(emptyTransfer); setFormErr(null); setTransferOpen(true); }}><ArrowRightLeft className="size-3.5" /> Transfer</Button>
                    <Button size="sm" variant="outline" disabled={selected.length === 0} onClick={() => { setMarkType("damaged"); setMarkNotes(""); setFormErr(null); setMarkOpen(true); }}><PackageX className="size-3.5" /> Mark damaged / missing</Button>
                  </div>
                )}
              </>
            }
          />
        </Card>
      )}

      <FormDialog open={transferOpen} onOpenChange={(v) => !busy && setTransferOpen(v)} title={`Transfer ${selected.length} packet${selected.length === 1 ? "" : "s"}`} description="Selected packets move to a new shed, chamber and optional floor location. The movement ledger records both locations." onSubmit={() => void submitTransfer()} loading={busy} submitLabel="Transfer packets" error={formErr}>
        <FormSection title="Destination">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Shed" required><SelectNative value={transfer.toShedId} onChange={(e) => setTransfer({ ...transfer, toShedId: e.target.value, toChamberId: "", toLocationId: "" })}><option value="">Select shed</option>{(sheds ?? []).map((s) => <option key={s.id} value={s.id}>Shed {s.code} · {s.name}</option>)}</SelectNative></Field>
            <Field label="Chamber" required><SelectNative value={transfer.toChamberId} disabled={!transfer.toShedId} onChange={(e) => setTransfer({ ...transfer, toChamberId: e.target.value, toLocationId: "" })}><option value="">Select chamber</option>{chambers.map((c) => <option key={c.id} value={c.id}>Chamber {c.code} · {c.name}</option>)}</SelectNative></Field>
          </div>
          <Field label="Location (optional)"><SelectNative value={transfer.toLocationId} disabled={!transfer.toChamberId} onChange={(e) => setTransfer({ ...transfer, toLocationId: e.target.value })}><option value="">Auto / not specified</option>{locations.map((l) => <option key={l.id} value={l.id}>Floor {l.floor} · Row {l.rowLabel}</option>)}</SelectNative></Field>
          <Field label="Reason / notes"><Textarea rows={2} value={transfer.notes} onChange={(e) => setTransfer({ ...transfer, notes: e.target.value })} placeholder="e.g. Making space for a new bond" /></Field>
        </FormSection>
      </FormDialog>

      <FormDialog open={markOpen} onOpenChange={(v) => !busy && setMarkOpen(v)} title={`Mark ${selected.length} packet${selected.length === 1 ? "" : "s"} as damaged or missing`} description="Marked packets are removed from stock. Bond counters are reduced and stock leaves inventory." onSubmit={() => void submitMark()} loading={busy} submitLabel={`Mark as ${markType}`} error={formErr}>
        <Field label="Packet condition" required><SelectNative value={markType} onChange={(e) => setMarkType(e.target.value as "damaged" | "missing")}><option value="damaged">Damaged</option><option value="missing">Missing</option></SelectNative></Field>
        <Field label="Verification note"><Textarea rows={3} value={markNotes} onChange={(e) => setMarkNotes(e.target.value)} placeholder="Describe the damage or shortage and who verified it" /></Field>
        <p className="text-xs text-muted-foreground">This action cannot be reversed. Check the selected packets before confirming.</p>
      </FormDialog>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 font-mono text-base">{detail?.packet.packetCode} {detail && <StatusBadge kind="packet" status={detail.packet.status} />}</DialogTitle>
            <DialogDescription>Packet identity, current storage location and complete movement history.</DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
                <div className="flex flex-col items-center rounded-xl border border-border bg-muted/20 p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/qr?text=${encodeURIComponent(detail.packet.qrCode)}`} alt={`QR code for packet ${detail.packet.packetCode}`} width={116} height={116} className="rounded-lg border border-border bg-white p-1.5" />
                  <p className="mt-2 break-all text-center font-mono text-[10px] text-muted-foreground">{detail.packet.packetCode}</p>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  {[
                    ["Farmer", `${detail.farmerName} (${detail.farmerCode})`], ["Bond", detail.bondNumber], ["Season", detail.seasonName], ["Variety", detail.packet.variety],
                    ["Weight", `${fmt.num(detail.packet.weightKg)} kg`], ["Stored on", fmt.date(detail.packet.storageDate)],
                    ["Location", detail.packet.shedCode ? `Shed ${detail.packet.shedCode} / Chamber ${detail.packet.chamberCode}` : "Not in storage"],
                    ["Floor / row", detail.packet.floor ? `Floor ${detail.packet.floor} · Row ${detail.packet.rowLabel ?? "—"}` : "—"],
                  ].map(([k, v]) => <div key={String(k)}><dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>)}
                </dl>
              </div>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Movement history ({detail.movements.length})</p>
                <div className="overflow-x-auto rounded-xl border border-border/80">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b border-border/70 bg-muted/30 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Movement</th><th className="px-3 py-2.5">Weight</th><th className="px-3 py-2.5">Notes</th></tr></thead>
                    <tbody>{detail.movements.length === 0 ? <tr><td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">No movements recorded.</td></tr> : detail.movements.map((m) => (
                      <tr key={m.id} className="border-b border-border/50 last:border-0"><td className="px-3 py-2.5 text-[12px] text-muted-foreground">{fmt.datetime(m.createdAt)}</td><td className="px-3 py-2.5"><span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold capitalize">{fmt.title(m.movementType)}</span></td><td className="px-3 py-2.5 tabular-nums">{fmt.num(m.weightKg)} kg</td><td className="px-3 py-2.5 text-[12px] text-muted-foreground">{m.notes ?? "—"}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" size="sm" asChild><Link href={`/bonds/${detail.packet.bondId}`}>Open bond</Link></Button><Button variant="outline" size="sm" asChild><Link href={`/farmers/${detail.packet.farmerId}`}>Open farmer</Link></Button></div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
