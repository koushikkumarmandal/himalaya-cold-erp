"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft, Banknote, CircleDollarSign, HandCoins, MapPin, Pencil, Phone, Plus, ScrollText, Wallet } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { DataTable } from "@/components/shared/data-table";
import { DocumentLinks } from "@/components/shared/document-buttons";
import { FarmerFormDialog, type FarmerRecord } from "@/components/farmers/farmer-form-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate, formatDateTime, inr, num } from "@/lib/dates";

type Detail = {
  farmer: FarmerRecord;
  stats: { totalPacketsDeposited: number; storedPackets: number; storedKg: number; releasedPackets: number; totalBonds: number; activeBonds: number; totalInvoiced: number; totalPaid: number; outstanding: number; loanOutstanding: number };
  bonds: { id: number; bondNumber: string; seasonName: string; variety: string; depositDate: string; packetCount: number; receivedPackets: number; remainingPackets: number; releasedPackets: number; totalWeightKg: number; storageCharges: number; status: string; invoiceBalance: number | null; invoiceId: number | null; invoiceNumber: string | null }[];
  invoices: { id: number; invoiceNumber: string; invoiceDate: string; dueDate: string; totalAmount: number; paidAmount: number; balanceAmount: number; status: string }[];
  payments: { id: number; paymentNumber: string; amount: number; method: string; reference: string | null; paymentDate: string; notes: string | null; bondNumber: string | null; receiptNumber: string | null; receiptId: number | null; receiptType: string | null }[];
  loans: { id: number; loanNumber: string; bondId: number | null; principalAmount: number; interestRate: number; interestMethod: string; disbursementDate: string; dueDate: string; status: string; position: { principalOutstanding: number; interestOutstanding: number; totalOutstanding: number; isOverdue: boolean; computedStatus: string } }[];
  ledger: { id: number; transactionDate: string; type: string; description: string; debit: number; credit: number; balanceAfter: number }[];
  storageLocations: { shedCode: string; shedName: string; chamberCode: string; packets: number; kg: number }[];
  loadingHistory: { id: number; number: string; packets: number; weightKg: number; vehicleNumber: string | null; at: string; bondNumber: string }[];
  unloadingHistory: { id: number; number: string; packets: number; weightKg: number; vehicleNumber: string | null; at: string; releaseType: string; bondNumber: string }[];
};

function MiniTable<T>({ rows, cols }: { rows: T[]; cols: { header: string; cell: (r: T) => React.ReactNode; right?: boolean }[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border/80">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border/70 bg-muted/30 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {cols.map((c) => <th key={c.header} className={`whitespace-nowrap px-4 py-2.5 ${c.right ? "text-right" : ""}`}>{c.header}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? <tr><td colSpan={cols.length} className="px-4 py-10 text-center text-sm text-muted-foreground">No records yet.</td></tr> : rows.map((r, i) => (
            <tr key={i} className="border-b border-border/50 last:border-0 hover:bg-muted/25">
              {cols.map((c) => <td key={c.header} className={`whitespace-nowrap px-4 py-3 ${c.right ? "text-right tabular-nums" : ""}`}>{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function FarmerDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const can = useCan();
  const { data, error, isLoading, mutate } = useApi<Detail>(`/api/farmers/${params.id}`);
  const [editOpen, setEditOpen] = React.useState(false);
  const [farmer, setFarmer] = React.useState<FarmerRecord | null>(null);
  React.useEffect(() => { if (data?.farmer) setFarmer(data.farmer); }, [data?.farmer]);

  if (isLoading && !data) return <PageSkeleton />;
  if (error && !data) return <div className="space-y-5"><Link href="/farmers" className="inline-flex items-center gap-1.5 text-sm text-primary"><ArrowLeft className="size-4" /> Back to farmers</Link><ErrorState message={error instanceof Error ? error.message : "Farmer not found."} onRetry={() => void mutate()} /></div>;
  if (!data) return null;

  const f = data.farmer;
  const s = data.stats;
  const addr = [f.address, f.village, f.postOffice ? `PO ${f.postOffice}` : null, f.district, f.state, f.pinCode].filter(Boolean).join(", ");

  return (
    <div className="space-y-6">
      <div>
        <button type="button" onClick={() => router.push("/farmers")} className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"><ArrowLeft className="size-3.5" /> Back to farmers</button>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 text-lg font-bold text-white shadow-md">{f.fullName.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}</span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">{f.fullName}</h1>
                <StatusBadge kind="user" status={f.isActive} />
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span className="font-mono text-xs font-semibold text-primary">{f.farmerCode}</span>
                <span className="inline-flex items-center gap-1"><Phone className="size-3.5" /> {f.mobile}</span>
                {f.village && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" /> {f.village}, {f.district}</span>}
                <span>Joined {formatDate(f.registrationDate)}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {can("farmers.edit") && <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}><Pencil className="size-3.5" /> Edit profile</Button>}
            {can("loans.manage") && <Button variant="outline" size="sm" asChild><Link href={`/loans?new=1&farmerId=${f.id}`}><HandCoins className="size-3.5" /> New loan</Link></Button>}
            {can("bonds.create") && f.isActive && <Button size="sm" asChild><Link href={`/bonds?new=1&farmerId=${f.id}`}><Plus className="size-3.5" /> New bond</Link></Button>}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Packets in storage" value={num(s.storedPackets)} hint={`${num(s.storedKg)} kg stored · ${num(s.totalPacketsDeposited)} deposited lifetime`} icon={<ScrollText />} tone="blue" />
        <StatCard label="Outstanding dues" value={inr(s.outstanding)} hint={`${inr(s.totalInvoiced)} billed · ${inr(s.totalPaid)} paid`} icon={<CircleDollarSign />} tone="amber" />
        <StatCard label="Active bonds" value={num(s.activeBonds)} hint={`${num(s.totalBonds)} bonds · ${num(s.releasedPackets)} packets released`} icon={<ScrollText />} tone="green" />
        <StatCard label="Loan outstanding" value={inr(s.loanOutstanding)} hint={`${data.loans.filter((l) => l.status !== "closed").length} open loan account${data.loans.filter((l) => l.status !== "closed").length === 1 ? "" : "s"}`} icon={<HandCoins />} tone="violet" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-1">
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-[15px]">Farmer profile</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div><p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Father&apos;s name</p><p className="mt-0.5">{f.fatherName ?? "—"}</p></div>
              <div><p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Mobile</p><p className="mt-0.5">{f.mobile}{f.altMobile ? ` · ${f.altMobile}` : ""}</p></div>
              <div><p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Address</p><p className="mt-0.5 leading-relaxed text-muted-foreground">{addr || "—"}</p></div>
              <div className="border-t border-border/70 pt-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Bank details</p>
                {f.bankName || f.accountNumber || f.upiId ? (
                  <div className="space-y-1 text-[13px]"><p className="font-medium">{f.bankName ?? "—"}{f.branchName ? ` · ${f.branchName}` : ""}</p>{f.accountNumber && <p className="font-mono text-xs text-muted-foreground">A/c {f.accountNumber}</p>}{f.ifscCode && <p className="font-mono text-xs text-muted-foreground">IFSC {f.ifscCode}</p>}{f.upiId && <p className="text-xs text-muted-foreground">UPI {f.upiId}</p>}</div>
                ) : <p className="text-[13px] text-muted-foreground">No bank details recorded.</p>}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-[15px]">Current storage locations</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {data.storageLocations.length === 0 ? <p className="text-sm text-muted-foreground">No packets currently in storage.</p> : data.storageLocations.map((l) => (
                <div key={`${l.shedCode}-${l.chamberCode}`} className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
                  <div><p className="text-[13px] font-medium">Shed {l.shedCode} · Chamber {l.chamberCode}</p><p className="text-[11px] text-muted-foreground">{l.shedName}</p></div>
                  <div className="text-right"><p className="text-sm font-semibold tabular-nums">{num(l.packets)}</p><p className="text-[10px] text-muted-foreground">{num(l.kg)} kg</p></div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-2">
          <Tabs defaultValue="bonds">
            <TabsList className="mb-3 flex w-full flex-wrap justify-start">
              <TabsTrigger value="bonds">Bonds ({data.bonds.length})</TabsTrigger>
              <TabsTrigger value="invoices">Invoices ({data.invoices.length})</TabsTrigger>
              <TabsTrigger value="payments">Payments ({data.payments.length})</TabsTrigger>
              <TabsTrigger value="loans">Loans ({data.loans.length})</TabsTrigger>
              <TabsTrigger value="ledger">Ledger</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
            </TabsList>

            <TabsContent value="bonds">
              <MiniTable rows={data.bonds} cols={[
                { header: "Bond", cell: (b) => <Link href={`/bonds/${b.id}`} className="font-semibold text-primary hover:underline">{b.bondNumber}<span className="block text-[11px] font-normal text-muted-foreground">{b.seasonName}</span></Link> },
                { header: "Variety", cell: (b) => <span>{b.variety}<span className="block text-[11px] text-muted-foreground">{b.variety && formatDate(b.depositDate)}</span></span> },
                { header: "Packets", right: true, cell: (b) => <span><span className="font-medium">{num(b.receivedPackets)}</span><span className="block text-[11px] text-muted-foreground">of {num(b.packetCount)} loaded</span></span> },
                { header: "In storage", right: true, cell: (b) => <span><span className="font-medium">{num(b.remainingPackets)}</span><span className="block text-[11px] text-muted-foreground">{num(b.releasedPackets)} released</span></span> },
                { header: "Balance", right: true, cell: (b) => <span className={Number(b.invoiceBalance ?? 0) > 0 ? "font-semibold text-amber-600" : "text-muted-foreground"}>{b.invoiceBalance != null ? inr(b.invoiceBalance) : "—"}</span> },
                { header: "Status", cell: (b) => <StatusBadge kind="bond" status={b.status} /> },
              ]} />
            </TabsContent>

            <TabsContent value="invoices">
              <MiniTable rows={data.invoices} cols={[
                { header: "Invoice", cell: (i) => <span className="font-semibold text-foreground">{i.invoiceNumber}<span className="block text-[11px] font-normal text-muted-foreground">{formatDate(i.invoiceDate)} · Due {formatDate(i.dueDate)}</span></span> },
                { header: "Total", right: true, cell: (i) => inr(i.totalAmount) },
                { header: "Paid", right: true, cell: (i) => <span className="text-emerald-600">{inr(i.paidAmount)}</span> },
                { header: "Balance", right: true, cell: (i) => <span className={Number(i.balanceAmount) > 0 ? "font-semibold text-amber-600" : ""}>{inr(i.balanceAmount)}</span> },
                { header: "Status", cell: (i) => <StatusBadge kind="invoice" status={i.status} /> },
                { header: "", cell: (i) => <DocumentLinks type="invoice" id={i.id} size="icon-sm" /> },
              ]} />
            </TabsContent>

            <TabsContent value="payments">
              <MiniTable rows={data.payments} cols={[
                { header: "Receipt", cell: (p) => <span className="font-semibold text-foreground">{p.receiptNumber ?? p.paymentNumber}<span className="block text-[11px] font-normal text-muted-foreground">{formatDate(p.paymentDate)} · {p.method.replace("_", " ")}</span></span> },
                { header: "Against", cell: (p) => <span className="text-[13px]">{p.bondNumber ?? "General"}{p.reference ? <span className="block text-[11px] text-muted-foreground">Ref {p.reference}</span> : null}</span> },
                { header: "Amount", right: true, cell: (p) => <span className="font-semibold text-emerald-600">{inr(p.amount)}</span> },
                { header: "", cell: (p) => p.receiptId ? <DocumentLinks type="receipt" id={p.receiptId} thermal size="icon-sm" /> : null },
              ]} />
            </TabsContent>

            <TabsContent value="loans">
              <MiniTable rows={data.loans} cols={[
                { header: "Loan", cell: (l) => <Link href={`/loans?loan=${l.id}`} className="font-semibold text-primary hover:underline">{l.loanNumber}<span className="block text-[11px] font-normal text-muted-foreground">{formatDate(l.disbursementDate)} → {formatDate(l.dueDate)}</span></Link> },
                { header: "Principal", right: true, cell: (l) => inr(l.principalAmount) },
                { header: "Interest due", right: true, cell: (l) => inr(l.position.interestOutstanding) },
                { header: "Outstanding", right: true, cell: (l) => <span className="font-semibold">{inr(l.position.totalOutstanding)}</span> },
                { header: "Status", cell: (l) => <StatusBadge kind="loan" status={l.status} /> },
              ]} />
            </TabsContent>

            <TabsContent value="ledger">
              <MiniTable rows={data.ledger} cols={[
                { header: "Date", cell: (l) => <span className="text-[12px] text-muted-foreground">{formatDateTime(l.transactionDate)}</span> },
                { header: "Particulars", cell: (l) => <span><span className="font-medium">{l.description}</span><span className="block text-[11px] capitalize text-muted-foreground">{l.type.replace(/_/g, " ")}</span></span> },
                { header: "Debit", right: true, cell: (l) => Number(l.debit) > 0 ? inr(l.debit) : "—" },
                { header: "Credit", right: true, cell: (l) => Number(l.credit) > 0 ? <span className="text-emerald-600">{inr(l.credit)}</span> : "—" },
                { header: "Balance", right: true, cell: (l) => <span className="font-semibold">{inr(l.balanceAfter)}</span> },
              ]} />
            </TabsContent>

            <TabsContent value="activity" className="space-y-4">
              <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Loading history</p><MiniTable rows={data.loadingHistory} cols={[
                { header: "Loading", cell: (l) => <span className="font-semibold text-foreground">{l.number}<span className="block text-[11px] font-normal text-muted-foreground">{l.bondNumber}</span></span> },
                { header: "Vehicle", cell: (l) => l.vehicleNumber ?? "—" },
                { header: "Packets", right: true, cell: (l) => <span className="font-medium">{num(l.packets)} <span className="text-[11px] font-normal text-muted-foreground">({num(l.weightKg)} kg)</span></span> },
                { header: "Loaded", cell: (l) => <span className="text-[12px] text-muted-foreground">{formatDateTime(l.at)}</span> },
              ]} /></div>
              <div><p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Unloading / release history</p><MiniTable rows={data.unloadingHistory} cols={[
                { header: "Unloading", cell: (l) => <span className="font-semibold text-foreground">{l.number}<span className="block text-[11px] font-normal text-muted-foreground">{l.bondNumber} · {l.releaseType === "full" ? "Full release" : "Partial release"}</span></span> },
                { header: "Vehicle", cell: (l) => l.vehicleNumber ?? "—" },
                { header: "Packets", right: true, cell: (l) => <span className="font-medium">{num(l.packets)} <span className="text-[11px] font-normal text-muted-foreground">({num(l.weightKg)} kg)</span></span> },
                { header: "Released", cell: (l) => <span className="text-[12px] text-muted-foreground">{formatDateTime(l.at)}</span> },
              ]} /></div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <FarmerFormDialog open={editOpen} onOpenChange={setEditOpen} farmer={f} onSaved={(nf) => { setFarmer(nf); void mutate(); }} />
    </div>
  );
}
