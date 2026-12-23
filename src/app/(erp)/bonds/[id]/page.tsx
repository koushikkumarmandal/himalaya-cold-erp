"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpFromLine, Ban, CircleDollarSign, MapPin, PackagePlus, Pencil, QrCode, ScrollText, User } from "lucide-react";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { StatCard } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormDialog } from "@/components/shared/form-dialog";
import { DocumentLinks } from "@/components/shared/document-buttons";
import { LoadingFormDialog } from "@/components/loading/loading-form-dialog";
import { UnloadingFormDialog } from "@/components/unloading/unloading-form-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { Field } from "@/components/shared/form";
import { apiSend } from "@/lib/api";
import { fmt } from "@/lib/format";
import { toast } from "sonner";

type Detail = {
  bond: {
    id: number; bondNumber: string; farmerId: number; seasonId: number; variety: string; depositDate: string; packetCount: number; packetWeightKg: number;
    totalWeightKg: number; storageRate: number; storageCharges: number; discount: number; advanceAmount: number; advanceMethod: string; receivedPackets: number;
    releasedPackets: number; damagedPackets: number; missingPackets: number; remainingPackets: number; status: string; shedId: number | null; chamberId: number | null;
    locationId: number | null; remarks: string | null; qrCode: string | null; createdAt: string;
  };
  farmer: { id: number; farmerCode: string; fullName: string; mobile: string; village: string | null; district: string | null };
  season: { id: number; name: string; storageRatePerPacket: number };
  placement: { shedCode: string | null; shedName: string | null; chamberCode: string | null; chamberName: string | null; locationFloor: string | null; locationRow: string | null };
  invoice: { id: number; invoiceNumber: string; invoiceDate: string; dueDate: string; subtotal: number; discount: number; taxAmount: number; totalAmount: number; paidAmount: number; balanceAmount: number; status: string; notes: string | null } | null;
  invoiceItems: { id: number; description: string; category: string; quantity: number; rate: number; amount: number; sourceType: string | null }[];
  payments: { payment: { id: number; paymentNumber: string; amount: number; method: string; paymentDate: string; reference: string | null; notes: string | null }; receiptNumber: string | null; receiptId: number | null; receiptType: string | null }[];
  loading: { record: { id: number; loadingNumber: string; packetCount: number; totalWeightKg: number; vehicleNumber: string; loadedAt: string; supervisor: string | null }; shedCode: string | null; chamberCode: string | null }[];
  unloading: { id: number; unloadingNumber: string; releaseType: string; packetCount: number; totalWeightKg: number; vehicleNumber: string; releasedAt: string; releaseAuthorizedBy: string; paymentVerified: boolean }[];
  packetStats: Record<string, number>;
  availablePackets: number;
};

const tabs = ["overview", "loading", "unloading", "billing", "packets"] as const;

export default function BondDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const can = useCan();
  const { data, error, isLoading, isValidating, mutate } = useApi<Detail>(`/api/bonds/${params.id}`);
  const [tab, setTab] = React.useState<(typeof tabs)[number]>("overview");
  const [loadOpen, setLoadOpen] = React.useState(false);
  const [unloadOpen, setUnloadOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [edit, setEdit] = React.useState({ variety: "", packetCount: "", packetWeightKg: "", discount: "", remarks: "", shedId: "", chamberId: "", locationId: "" });

  if (isLoading && !data) return <PageSkeleton />;
  if (error && !data) return <div className="space-y-4"><button onClick={() => router.push("/bonds")} className="inline-flex items-center gap-1.5 text-sm text-primary"><ArrowLeft className="size-4" /> Back to bonds</button><ErrorState message={error instanceof Error ? error.message : "Bond not found."} onRetry={() => void mutate()} /></div>;
  if (!data) return null;
  const b = data.bond;
  const inv = data.invoice;
  const canLoad = ["draft", "pending", "active", "partially_released"].includes(b.status) && b.receivedPackets < b.packetCount;
  const canRelease = ["active", "partially_released"].includes(b.status) && b.remainingPackets > 0;
  const canCancel = ["pending", "draft", "active"].includes(b.status) && b.receivedPackets === 0;

  function openEdit() {
    setEdit({ variety: b.variety, packetCount: String(b.packetCount), packetWeightKg: String(b.packetWeightKg), discount: String(b.discount), remarks: b.remarks ?? "", shedId: b.shedId ? String(b.shedId) : "", chamberId: b.chamberId ? String(b.chamberId) : "", locationId: b.locationId ? String(b.locationId) : "" });
    setEditOpen(true);
  }

  async function saveEdit() {
    setBusy(true);
    try {
      await apiSend(`/api/bonds/${b.id}`, "PATCH", { variety: edit.variety, packetCount: Number(edit.packetCount), packetWeightKg: Number(edit.packetWeightKg), discount: Number(edit.discount || 0), remarks: edit.remarks || null, shedId: edit.shedId || null, chamberId: edit.chamberId || null, locationId: edit.locationId || null });
      toast.success("Bond updated");
      await refreshApi("/api/bonds", "/api/invoices");
      await mutate();
      setEditOpen(false);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not update bond"); } finally { setBusy(false); }
  }

  async function cancelBond() {
    setBusy(true);
    try {
      await apiSend(`/api/bonds/${b.id}/cancel`, "POST", {});
      toast.success(`Bond ${b.bondNumber} cancelled`);
      await refreshApi("/api/bonds", "/api/invoices", "/api/dashboard");
      await mutate();
      setCancelOpen(false);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not cancel bond"); } finally { setBusy(false); }
  }

  const progress = b.packetCount > 0 ? Math.round((b.receivedPackets / b.packetCount) * 100) : 0;

  return (
    <div className="space-y-6">
      <div>
        <button type="button" onClick={() => router.push("/bonds")} className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"><ArrowLeft className="size-3.5" /> Back to bonds</button>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight">{b.bondNumber}</h1>
              <StatusBadge kind="bond" status={b.status} />
              <span className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{data.season.name}</span>
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              <Link href={`/farmers/${data.farmer.id}`} className="font-medium text-primary hover:underline">{data.farmer.fullName}</Link> · {data.farmer.farmerCode} · {data.farmer.mobile} · {b.variety} · Deposit {fmt.date(b.depositDate)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DocumentLinks type="bond" id={b.id} />
            {can("bonds.edit") && !["cancelled", "fully_released"].includes(b.status) && <Button variant="outline" size="sm" onClick={openEdit}><Pencil /> Edit</Button>}
            {can("bonds.cancel") && canCancel && <Button variant="outline" size="sm" className="text-rose-600 hover:text-rose-700" onClick={() => setCancelOpen(true)}><Ban /> Cancel bond</Button>}
          </div>
        </div>
      </div>

      {b.status === "cancelled" && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/25 dark:text-rose-300">This bond is cancelled. Its invoice was reversed and no further loading or release is possible.</div>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Packets in storage" value={fmt.num(b.remainingPackets)} hint={`${fmt.num(b.receivedPackets)} loaded of ${fmt.num(b.packetCount)} · ${progress}% received`} icon={<ScrollText />} tone="blue" progress={progress} />
        <StatCard label="Invoice balance" value={inv ? fmt.inr(inv.balanceAmount) : "—"} hint={inv ? `${inv.invoiceNumber} · ${fmt.inr(inv.totalAmount)} total · ${fmt.inr(inv.paidAmount)} paid` : "No invoice linked"} icon={<CircleDollarSign />} tone={inv && Number(inv.balanceAmount) > 0 ? "amber" : "green"} />
        <StatCard label="Released / closed" value={fmt.num(b.releasedPackets)} hint={`${fmt.num(b.releasedPackets)} released · ${fmt.num(b.damagedPackets)} damaged · ${fmt.num(b.missingPackets)} missing`} icon={<ArrowUpFromLine />} tone="violet" />
        <StatCard label="Total weight" value={`${fmt.num(b.totalWeightKg)} kg`} hint={`${fmt.num(b.packetWeightKg)} kg per packet · advance ${fmt.inr(b.advanceAmount)}`} icon={<ScrollText />} tone="slate" />
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-border">
        {tabs.map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium capitalize transition-colors ${tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
            {t === "loading" ? `Loading history (${data.loading.length})` : t === "unloading" ? `Release history (${data.unloading.length})` : t === "billing" ? "Billing & payments" : t === "packets" ? "Packet summary" : "Overview"}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader><CardTitle className="text-[15px]">Bond summary</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
                {[
                  ["Farmer", `${data.farmer.fullName} (${data.farmer.farmerCode})`], ["Father / village", data.farmer.village ?? "—"], ["Season", data.season.name], ["Variety", b.variety],
                  ["Deposit date", fmt.date(b.depositDate)], ["Rate per packet", fmt.inr(b.storageRate, 2)], ["Packet weight", `${fmt.num(b.packetWeightKg)} kg`], ["Total weight", `${fmt.num(b.totalWeightKg)} kg`],
                  ["Storage charges", fmt.inr(b.storageCharges)], ["Discount", fmt.inr(b.discount)], ["Advance received", fmt.inr(b.advanceAmount)], ["Created on", fmt.datetime(b.createdAt)],
                ].map(([k, v]) => <div key={String(k)}><dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{k}</dt><dd className="mt-0.5 font-medium text-foreground">{v}</dd></div>)}
              </dl>
              {b.remarks && <div className="mt-5 rounded-lg border border-border/70 bg-muted/25 px-3.5 py-2.5 text-sm"><p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Remarks</p><p className="mt-1">{b.remarks}</p></div>}
              <div className="mt-5 flex flex-wrap gap-2 border-t border-border/70 pt-4">
                {can("loading.create") && canLoad && <Button size="sm" onClick={() => setLoadOpen(true)}><PackagePlus /> Record loading</Button>}
                {can("unloading.create") && canRelease && <Button size="sm" variant="outline" onClick={() => setUnloadOpen(true)}><ArrowUpFromLine /> Release potatoes</Button>}
                {can("billing.manage") && inv && Number(inv.balanceAmount) > 0 && <Button size="sm" variant="outline" asChild><Link href={`/billing?invoice=${inv.id}&action=payment`}><CircleDollarSign /> Record payment</Link></Button>}
              </div>
            </CardContent>
          </Card>
          <div className="space-y-4">
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0 pb-3"><CardTitle className="text-[15px]">Storage placement</CardTitle><MapPin className="size-4 text-muted-foreground" /></CardHeader>
              <CardContent className="text-sm">
                {data.placement.shedCode ? (
                  <div className="space-y-1.5"><p className="font-semibold">Shed {data.placement.shedCode} · {data.placement.shedName}</p><p className="text-muted-foreground">Chamber {data.placement.chamberCode} · {data.placement.chamberName}</p>{data.placement.locationFloor && <p className="text-muted-foreground">Floor {data.placement.locationFloor} · Row {data.placement.locationRow}</p>}</div>
                ) : <p className="text-muted-foreground">No shed or chamber reserved. Choose a location while recording loading.</p>}
                <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3"><span className="text-xs text-muted-foreground">Farmer profile</span><Link href={`/farmers/${data.farmer.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"><User className="size-3.5" /> View farmer</Link></div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-[15px]"><QrCode className="size-4 text-muted-foreground" /> Bond QR code</CardTitle></CardHeader>
              <CardContent className="flex flex-col items-center text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/qr?text=${encodeURIComponent(b.qrCode || b.bondNumber)}`} alt={`QR code for bond ${b.bondNumber}`} width={148} height={148} className="rounded-xl border border-border bg-white p-2 shadow-sm" />
                <p className="mt-2.5 font-mono text-xs font-semibold">{b.bondNumber}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">Scan to identify this bond during gate, loading or release.</p>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {tab === "loading" && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border/70 px-4 py-3"><p className="text-sm font-semibold">Loading history</p>{can("loading.create") && canLoad && <Button size="sm" onClick={() => setLoadOpen(true)}><PackagePlus /> Record loading</Button>}</div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b border-border/70 bg-muted/30 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-4 py-2.5">Loading</th><th className="px-4 py-2.5">Date</th><th className="px-4 py-2.5">Vehicle / driver</th><th className="px-4 py-2.5">Location</th><th className="px-4 py-2.5 text-right">Packets</th><th className="px-4 py-2.5 text-right">Weight</th><th className="px-4 py-2.5">Supervisor</th></tr></thead>
            <tbody>{data.loading.length === 0 ? <tr><td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">No loading recorded for this bond yet.</td></tr> : data.loading.map((l) => (
              <tr key={l.record.id} className="border-b border-border/50 last:border-0"><td className="px-4 py-3 font-semibold text-primary">{l.record.loadingNumber}</td><td className="px-4 py-3 text-[12px] text-muted-foreground">{fmt.datetime(l.record.loadedAt)}</td><td className="px-4 py-3">{l.record.vehicleNumber}</td><td className="px-4 py-3 text-[13px]">{l.shedCode ? `Shed ${l.shedCode} / ${l.chamberCode}` : "—"}</td><td className="px-4 py-3 text-right font-medium tabular-nums">{fmt.num(l.record.packetCount)}</td><td className="px-4 py-3 text-right tabular-nums">{fmt.num(l.record.totalWeightKg)} kg</td><td className="px-4 py-3 text-[13px] text-muted-foreground">{l.record.supervisor ?? "—"}</td></tr>
            ))}</tbody>
          </table></div>
        </Card>
      )}

      {tab === "unloading" && (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border/70 px-4 py-3"><p className="text-sm font-semibold">Release history</p>{can("unloading.create") && canRelease && <Button size="sm" onClick={() => setUnloadOpen(true)}><ArrowUpFromLine /> Release potatoes</Button>}</div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="border-b border-border/70 bg-muted/30 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-4 py-2.5">Release</th><th className="px-4 py-2.5">Date</th><th className="px-4 py-2.5">Type</th><th className="px-4 py-2.5">Vehicle</th><th className="px-4 py-2.5 text-right">Packets</th><th className="px-4 py-2.5 text-right">Weight</th><th className="px-4 py-2.5">Authorized by</th></tr></thead>
            <tbody>{data.unloading.length === 0 ? <tr><td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">No release recorded for this bond yet.</td></tr> : data.unloading.map((u) => (
              <tr key={u.id} className="border-b border-border/50 last:border-0"><td className="px-4 py-3 font-semibold text-primary">{u.unloadingNumber}</td><td className="px-4 py-3 text-[12px] text-muted-foreground">{fmt.datetime(u.releasedAt)}</td><td className="px-4 py-3"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${u.releaseType === "full" ? "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" : "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"}`}>{u.releaseType === "full" ? "Full release" : "Partial release"}</span></td><td className="px-4 py-3">{u.vehicleNumber}</td><td className="px-4 py-3 text-right font-medium tabular-nums">{fmt.num(u.packetCount)}</td><td className="px-4 py-3 text-right tabular-nums">{fmt.num(u.totalWeightKg)} kg</td><td className="px-4 py-3 text-[13px] text-muted-foreground">{u.releaseAuthorizedBy}{u.paymentVerified && <span className="ml-1.5 text-[10px] font-semibold text-emerald-600">PAYMENT VERIFIED</span>}</td></tr>
            ))}</tbody>
          </table></div>
        </Card>
      )}

      {tab === "billing" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle className="text-[15px]">Invoice {inv?.invoiceNumber ?? "—"}</CardTitle><p className="mt-1 text-xs text-muted-foreground">Charges raised against this bond</p></div>{inv && <div className="flex items-center gap-2"><StatusBadge kind="invoice" status={inv.status} /><DocumentLinks type="invoice" id={inv.id} size="icon-sm" /></div>}</CardHeader>
            <CardContent>
              {inv ? (
                <>
                  <div className="overflow-x-auto rounded-xl border border-border/80"><table className="w-full text-sm">
                    <thead><tr className="border-b border-border/70 bg-muted/30 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-3 py-2.5">Charge</th><th className="px-3 py-2.5">Category</th><th className="px-3 py-2.5 text-right">Qty</th><th className="px-3 py-2.5 text-right">Rate</th><th className="px-3 py-2.5 text-right">Amount</th></tr></thead>
                    <tbody>{data.invoiceItems.map((it) => <tr key={it.id} className="border-b border-border/50 last:border-0"><td className="px-3 py-2.5">{it.description}</td><td className="px-3 py-2.5 capitalize text-muted-foreground">{it.category}</td><td className="px-3 py-2.5 text-right tabular-nums">{fmt.num(it.quantity)}</td><td className="px-3 py-2.5 text-right tabular-nums">{fmt.inr(it.rate, 2)}</td><td className="px-3 py-2.5 text-right font-medium tabular-nums">{fmt.inr(it.amount, 2)}</td></tr>)}</tbody>
                  </table></div>
                  <div className="mt-4 ml-auto max-w-xs space-y-1.5 text-sm">
                    <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span className="tabular-nums">{fmt.inr(inv.subtotal, 2)}</span></div>
                    {Number(inv.discount) > 0 && <div className="flex justify-between text-muted-foreground"><span>Discount</span><span className="tabular-nums">− {fmt.inr(inv.discount, 2)}</span></div>}
                    {Number(inv.taxAmount) > 0 && <div className="flex justify-between text-muted-foreground"><span>Tax</span><span className="tabular-nums">{fmt.inr(inv.taxAmount, 2)}</span></div>}
                    <div className="flex justify-between border-t border-border/70 pt-1.5 font-semibold"><span>Total</span><span className="tabular-nums">{fmt.inr(inv.totalAmount, 2)}</span></div>
                    <div className="flex justify-between text-emerald-600"><span>Paid</span><span className="tabular-nums">{fmt.inr(inv.paidAmount, 2)}</span></div>
                    <div className="flex justify-between text-base font-semibold text-amber-600 dark:text-amber-400"><span>Balance due</span><span className="tabular-nums">{fmt.inr(inv.balanceAmount, 2)}</span></div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {can("billing.manage") && Number(inv.balanceAmount) > 0 && <Button size="sm" asChild><Link href={`/billing?invoice=${inv.id}&action=payment`}><CircleDollarSign /> Record payment</Link></Button>}
                    <Button size="sm" variant="outline" asChild><Link href={`/billing?invoice=${inv.id}`}>Open in billing</Link></Button>
                  </div>
                </>
              ) : <p className="text-sm text-muted-foreground">No invoice is linked to this bond.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-[15px]">Payments ({data.payments.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2.5">
              {data.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments received yet.</p> : data.payments.map((p) => (
                <div key={p.payment.id} className="rounded-xl border border-border/70 bg-muted/20 p-3">
                  <div className="flex items-start justify-between gap-2"><div><p className="text-sm font-semibold text-emerald-600">{fmt.inr(p.payment.amount)}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{fmt.date(p.payment.paymentDate)} · {p.payment.method.replace("_", " ")}</p></div>{p.receiptId && <DocumentLinks type="receipt" id={p.receiptId} thermal size="icon-sm" />}</div>
                  <p className="mt-1.5 text-[11px] text-muted-foreground">{p.receiptNumber ?? p.payment.paymentNumber}{p.payment.reference ? ` · Ref ${p.payment.reference}` : ""}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "packets" && (
        <Card>
          <CardHeader><CardTitle className="text-[15px]">Packet status summary</CardTitle><p className="text-xs text-muted-foreground">Live count of every packet created against this bond</p></CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {[["Stored", "stored", "text-emerald-600"], ["Transferred", "transferred", "text-sky-600"], ["Released", "released", "text-violet-600"], ["Damaged", "damaged", "text-rose-600"], ["Missing", "missing", "text-amber-600"]].map(([label, key, cls]) => (
                <div key={key} className="rounded-xl border border-border/70 bg-muted/20 p-4"><p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p><p className={`mt-1.5 text-2xl font-semibold tabular-nums ${cls}`}>{fmt.num(data.packetStats[key] ?? 0)}</p><p className="mt-1 text-[11px] text-muted-foreground">packets</p></div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/20 px-4 py-3 text-sm">
              <span>Available in stock: <span className="font-semibold">{fmt.num(data.availablePackets)} packets</span></span>
              <Button size="sm" variant="outline" asChild><Link href={`/packets?bondId=${b.id}`}>Open packet inventory</Link></Button>
            </div>
          </CardContent>
        </Card>
      )}

      <LoadingFormDialog open={loadOpen} onOpenChange={setLoadOpen} initialBondId={b.id} onSaved={() => { void mutate(); }} />
      <UnloadingFormDialog open={unloadOpen} onOpenChange={setUnloadOpen} initialBondId={b.id} onSaved={() => { void mutate(); }} />

      <FormDialog open={editOpen} onOpenChange={setEditOpen} title={`Edit bond ${b.bondNumber}`} description="Changes are allowed only before loading starts. Invoices are recalculated automatically." loading={busy} onSubmit={() => void saveEdit()} submitLabel="Save changes">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Potato variety"><Input value={edit.variety} onChange={(e) => setEdit({ ...edit, variety: e.target.value })} /></Field>
          <Field label="Packet quantity"><Input type="number" min={1} value={edit.packetCount} onChange={(e) => setEdit({ ...edit, packetCount: e.target.value })} /></Field>
          <Field label="Weight per packet (kg)"><Input type="number" min={0.1} step="0.01" value={edit.packetWeightKg} onChange={(e) => setEdit({ ...edit, packetWeightKg: e.target.value })} /></Field>
          <Field label="Discount (₹)"><Input type="number" min={0} step="0.01" value={edit.discount} onChange={(e) => setEdit({ ...edit, discount: e.target.value })} /></Field>
        </div>
        <Field label="Remarks"><Textarea rows={2} value={edit.remarks} onChange={(e) => setEdit({ ...edit, remarks: e.target.value })} /></Field>
        <p className="text-xs text-muted-foreground">Shed, chamber and location are assigned when loading is recorded.</p>
      </FormDialog>

      <ConfirmDialog open={cancelOpen} onOpenChange={setCancelOpen} title={`Cancel bond ${b.bondNumber}?`} description="The bond and its unpaid invoice will be cancelled. This is allowed only when no packets were loaded and no payments were received." confirmLabel="Cancel bond" destructive loading={busy} onConfirm={cancelBond} />
    </div>
  );
}
