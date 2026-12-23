"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { CircleDollarSign, Eye, Plus, ReceiptText, RefreshCw, Search, Wallet } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery, useUrlParam } from "@/hooks/use-list";
import { useFarmerOptions } from "@/hooks/use-options";
import { apiFetch, apiSend, type ListResponse } from "@/lib/api";
import { toDateStr } from "@/lib/dates";
import { fmt } from "@/lib/format";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { DocumentLinks } from "@/components/shared/document-buttons";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type InvoiceRow = {
  id: number; invoiceNumber: string; bondId: number | null; bondNumber: string | null; farmerId: number; farmerName: string; farmerCode: string; farmerMobile: string;
  invoiceDate: string; dueDate: string; subtotal: number; discount: number; taxRate: number; taxAmount: number; totalAmount: number; paidAmount: number; balanceAmount: number; status: string;
};
type InvoiceSummary = { invoiced: number; paid: number; outstanding: number; unpaidInvoices: number; overdueAmount: number };
type InvoiceList = ListResponse<InvoiceRow> & { summary: InvoiceSummary };
type PaymentRow = {
  id: number; paymentNumber: string; farmerId: number; farmerName: string; farmerCode: string; bondNumber: string | null; invoiceNumber: string | null; invoiceId: number | null;
  amount: number; method: string; reference: string | null; paymentDate: string; notes: string | null; receiptId: number | null; receiptNumber: string | null; receiptType: string | null;
};
type InvoiceDetail = {
  invoice: InvoiceRow & { seasonId: number | null; notes: string | null };
  farmer: { id: number; farmerCode: string; fullName: string; mobile: string; village: string | null; district: string | null; address: string | null };
  bondNumber: string | null; bondVariety: string | null; seasonName: string | null;
  items: { id: number; description: string; category: string; quantity: number; rate: number; amount: number; sourceType: string | null }[];
  payments: { payment: { id: number; paymentNumber: string; amount: number; method: string; paymentDate: string; reference: string | null }; receiptNumber: string | null; receiptId: number | null; receiptType: string | null }[];
  paymentsTotal: number;
};

const METHODS = ["cash", "upi", "bank_transfer", "cheque", "other"];
const CHARGE_CATS = ["storage", "loading", "unloading", "labour", "transport", "service", "other"];

function InvoiceDetailDialog({ invoiceId, onClose, onPay, onChanged }: { invoiceId: number | null; onClose: () => void; onPay: (id: number) => void; onChanged: () => void }) {
  const can = useCan();
  const { data, isLoading, error, mutate } = useApi<InvoiceDetail>(invoiceId ? `/api/invoices/${invoiceId}` : null);
  const [desc, setDesc] = React.useState("");
  const [category, setCategory] = React.useState("service");
  const [qty, setQty] = React.useState("1");
  const [rate, setRate] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => { setDesc(""); setCategory("service"); setQty("1"); setRate(""); setErr(null); }, [invoiceId]);

  async function addCharge() {
    if (!invoiceId) return;
    setErr(null); setBusy(true);
    try {
      await apiSend(`/api/invoices/${invoiceId}/items`, "POST", { description: desc, category, quantity: Number(qty), rate: Number(rate) });
      toast.success("Charge added to invoice"); setDesc(""); setRate(""); setQty("1");
      await mutate(); await refreshApi("/api/invoices", "/api/dashboard", "/api/bonds"); onChanged();
    } catch (e) { const m = e instanceof Error ? e.message : "Could not add charge"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }

  const inv = data?.invoice;
  return (
    <Dialog open={Boolean(invoiceId)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">{inv ? `Invoice ${inv.invoiceNumber}` : "Invoice"} {inv && <StatusBadge kind="invoice" status={inv.status} />}</DialogTitle>
          <DialogDescription>{inv ? `${inv.farmerName} · ${inv.farmerCode}${data?.bondNumber ? ` · Bond ${data.bondNumber}` : ""}` : "Loading invoice details…"}</DialogDescription>
        </DialogHeader>
        {isLoading && !data ? <div className="py-10 text-center text-sm text-muted-foreground">Loading invoice…</div> : error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load invoice."} onRetry={() => void mutate()} /> : data && inv ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/20 px-4 py-3">
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
                <div><p className="text-muted-foreground">Invoice date</p><p className="mt-0.5 font-medium">{fmt.date(inv.invoiceDate)}</p></div>
                <div><p className="text-muted-foreground">Due date</p><p className="mt-0.5 font-medium">{fmt.date(inv.dueDate)}</p></div>
                <div><p className="text-muted-foreground">Season</p><p className="mt-0.5 font-medium">{data.seasonName ?? "—"}</p></div>
                <div><p className="text-muted-foreground">Variety</p><p className="mt-0.5 font-medium">{data.bondVariety ?? "—"}</p></div>
              </div>
              <DocumentLinks type="invoice" id={inv.id} size="sm" />
            </div>

            <div className="overflow-x-auto rounded-xl border border-border/80">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-border/70 bg-muted/30 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-3 py-2.5">Charge</th><th className="px-3 py-2.5">Category</th><th className="px-3 py-2.5 text-right">Qty</th><th className="px-3 py-2.5 text-right">Rate</th><th className="px-3 py-2.5 text-right">Amount</th></tr></thead>
                <tbody>{data.items.map((it) => <tr key={it.id} className="border-b border-border/50 last:border-0"><td className="px-3 py-2.5">{it.description}{it.sourceType && it.sourceType !== "manual" && <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[9px] font-medium uppercase text-muted-foreground">{it.sourceType}</span>}</td><td className="px-3 py-2.5 capitalize text-muted-foreground">{it.category}</td><td className="px-3 py-2.5 text-right tabular-nums">{fmt.num(it.quantity)}</td><td className="px-3 py-2.5 text-right tabular-nums">{fmt.inr(it.rate, 2)}</td><td className="px-3 py-2.5 text-right font-medium tabular-nums">{fmt.inr(it.amount, 2)}</td></tr>)}</tbody>
              </table>
            </div>

            <div className="flex flex-col gap-4 sm:flex-row sm:justify-between">
              <div className="flex flex-wrap content-start gap-2">
                {can("billing.manage") && Number(inv.balanceAmount) > 0 && inv.status !== "cancelled" && <Button size="sm" onClick={() => onPay(inv.id)}><CircleDollarSign /> Record payment</Button>}
                {inv.bondId && <Button size="sm" variant="outline" asChild><Link href={`/bonds/${inv.bondId}`}>Open bond</Link></Button>}
                <Button size="sm" variant="outline" asChild><Link href={`/farmers/${inv.farmerId}`}>Open farmer</Link></Button>
              </div>
              <div className="w-full max-w-xs space-y-1.5 text-sm">
                <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span className="tabular-nums">{fmt.inr(inv.subtotal, 2)}</span></div>
                {Number(inv.discount) > 0 && <div className="flex justify-between text-muted-foreground"><span>Discount</span><span className="tabular-nums">− {fmt.inr(inv.discount, 2)}</span></div>}
                {Number(inv.taxAmount) > 0 && <div className="flex justify-between text-muted-foreground"><span>Tax ({fmt.num(inv.taxRate)}%)</span><span className="tabular-nums">{fmt.inr(inv.taxAmount, 2)}</span></div>}
                <div className="flex justify-between border-t border-border/70 pt-1.5 font-semibold"><span>Total</span><span className="tabular-nums">{fmt.inr(inv.totalAmount, 2)}</span></div>
                <div className="flex justify-between text-emerald-600"><span>Paid</span><span className="tabular-nums">{fmt.inr(inv.paidAmount, 2)}</span></div>
                <div className="flex justify-between text-base font-semibold text-amber-600 dark:text-amber-400"><span>Balance due</span><span className="tabular-nums">{fmt.inr(inv.balanceAmount, 2)}</span></div>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Payments against this invoice ({data.payments.length})</p>
              {data.payments.length === 0 ? <p className="rounded-xl border border-border/70 bg-muted/20 px-4 py-4 text-sm text-muted-foreground">No payments received for this invoice yet.</p> : (
                <div className="space-y-2">{data.payments.map((p) => (
                  <div key={p.payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/15 px-3.5 py-2.5">
                    <div><p className="text-sm font-semibold text-emerald-600">{fmt.inr(p.payment.amount)} <span className="ml-1 text-[11px] font-normal capitalize text-muted-foreground">{p.payment.method.replace("_", " ")}</span></p><p className="text-[11px] text-muted-foreground">{p.receiptNumber ?? p.payment.paymentNumber} · {fmt.date(p.payment.paymentDate)}{p.payment.reference ? ` · Ref ${p.payment.reference}` : ""}</p></div>
                    {p.receiptId && <DocumentLinks type="receipt" id={p.receiptId} thermal size="icon-sm" />}
                  </div>
                ))}</div>
              )}
            </div>

            {can("billing.manage") && inv.status !== "cancelled" && (
              <div className="rounded-xl border border-dashed border-border p-4">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">Add an extra charge</p>
                <div className="grid gap-3 sm:grid-cols-[1fr_140px_80px_110px]">
                  <Field label="Description"><Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="e.g. Cold room handling" className="h-9" /></Field>
                  <Field label="Category"><SelectNative value={category} onChange={(e) => setCategory(e.target.value)} className="h-9">{CHARGE_CATS.map((c) => <option key={c} value={c}>{fmt.title(c)}</option>)}</SelectNative></Field>
                  <Field label="Qty"><Input type="number" min={0.01} step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} className="h-9" /></Field>
                  <Field label="Rate (₹)"><Input type="number" min={0} step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} className="h-9" /></Field>
                </div>
                {err && <p className="mt-2 text-xs font-medium text-destructive">{err}</p>}
                <div className="mt-3 flex justify-end"><Button size="sm" variant="outline" onClick={() => void addCharge()} disabled={busy || !desc.trim() || rate === ""}>{busy ? "Adding…" : "Add charge"}</Button></div>
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PaymentDialog({ open, onOpenChange, prefill, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; prefill: { farmerId?: number; invoiceId?: number; amount?: number | string } | null; onSaved: () => void }) {
  const { data: farmers } = useFarmerOptions();
  const [form, setForm] = React.useState({ farmerId: "", invoiceId: "", amount: "", method: "cash", reference: "", paymentDate: toDateStr(), notes: "" });
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const { data: invData } = useApi<ListResponse<InvoiceRow>>(open && form.farmerId ? `/api/invoices?farmerId=${form.farmerId}&pageSize=100` : null);
  const openInvoices = (invData?.rows ?? []).filter((i) => ["unpaid", "partial"].includes(i.status) && Number(i.balanceAmount) > 0);
  const selectedInvoice = openInvoices.find((i) => i.id === Number(form.invoiceId));

  React.useEffect(() => {
    if (!open) return;
    setErr(null);
    setForm({ farmerId: prefill?.farmerId ? String(prefill.farmerId) : "", invoiceId: prefill?.invoiceId ? String(prefill.invoiceId) : "", amount: prefill?.amount !== undefined ? String(prefill.amount) : "", method: "cash", reference: "", paymentDate: toDateStr(), notes: "" });
  }, [open, prefill]);

  async function submit() {
    setErr(null);
    if (!form.farmerId) { setErr("Select the farmer who is paying"); return; }
    if (Number(form.amount) <= 0) { setErr("Payment amount must be greater than zero"); return; }
    setBusy(true);
    try {
      const res = await apiSend<{ payment: { paymentNumber: string; amount: number }; receipt: { receiptNumber: string; id: number } | null }>("/api/payments", "POST", {
        farmerId: Number(form.farmerId), invoiceId: form.invoiceId ? Number(form.invoiceId) : null, bondId: selectedInvoice?.bondId ?? null,
        amount: Number(form.amount), method: form.method, reference: form.reference || null, paymentDate: form.paymentDate, notes: form.notes || null,
      });
      toast.success(`${fmt.inr(res.payment.amount)} payment recorded`, { description: `Receipt ${res.receipt?.receiptNumber ?? res.payment.paymentNumber} generated.` });
      onOpenChange(false);
      await refreshApi("/api/invoices", "/api/payments", "/api/receipts", "/api/bonds", "/api/farmers", "/api/dashboard", "/api/finance", "/api/loans");
      onSaved();
    } catch (e) { const m = e instanceof Error ? e.message : "Could not record payment"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }

  return (
    <FormDialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)} title="Record payment" description="Record cash, UPI, bank or cheque collection. A numbered receipt is generated and the invoice balance updates." onSubmit={() => void submit()} loading={busy} submitLabel="Record payment" error={err} wide>
      <FormSection title="Farmer & invoice">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Farmer" required>
            <SelectNative value={form.farmerId} onChange={(e) => setForm({ ...form, farmerId: e.target.value, invoiceId: "", amount: "" })}>
              <option value="">Select farmer</option>{(farmers ?? []).map((f) => <option key={f.id} value={f.id}>{f.name} · {f.code} · {f.mobile}</option>)}
            </SelectNative>
          </Field>
          <Field label="Adjust against invoice" hint={form.farmerId ? `${openInvoices.length} open invoice${openInvoices.length === 1 ? "" : "s"} for this farmer` : "Select a farmer first"}>
            <SelectNative value={form.invoiceId} disabled={!form.farmerId} onChange={(e) => { const id = e.target.value; const inv = openInvoices.find((i) => i.id === Number(id)); setForm({ ...form, invoiceId: id, amount: inv ? String(Number(inv.balanceAmount).toFixed(2)) : "" }); }}>
              <option value="">On-account / advance (no invoice)</option>
              {openInvoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNumber} · {i.bondNumber ?? "General"} · balance {fmt.inr(i.balanceAmount)}</option>)}
            </SelectNative>
          </Field>
          <Field label="Amount (₹)" required hint={selectedInvoice ? `Invoice balance: ${fmt.inr(selectedInvoice.balanceAmount)}` : "For on-account payments, the amount is credited to the farmer ledger."}>
            <Input type="number" min={1} step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="e.g. 5000" />
          </Field>
          <Field label="Payment date" required><Input type="date" value={form.paymentDate} onChange={(e) => setForm({ ...form, paymentDate: e.target.value })} /></Field>
          <Field label="Payment method" required>
            <SelectNative value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{METHODS.map((m) => <option key={m} value={m}>{fmt.title(m)}</option>)}</SelectNative>
          </Field>
          <Field label="Reference / UTR / cheque no."><Input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="Optional" /></Field>
        </div>
        <Field label="Notes"><Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="e.g. Partial payment against bond charges" /></Field>
      </FormSection>
    </FormDialog>
  );
}

export default function BillingPage() {
  const can = useCan();
  const [tab, setTab] = React.useState("invoices");
  const [invoiceParam] = useUrlParam("invoice");
  const [actionParam] = useUrlParam("action");
  const [status, setStatus] = useUrlParam("status");
  const invList = useListQuery({ status: status || undefined });
  const [method, setMethod] = React.useState("");
  const [pFrom, setPFrom] = React.useState("");
  const [pTo, setPTo] = React.useState("");
  const payList = useListQuery({ method: method || undefined, dateFrom: pFrom || undefined, dateTo: pTo || undefined });
  const invQ = useApi<InvoiceList>(`/api/invoices?${invList.qs}`);
  const payQ = useApi<ListResponse<PaymentRow> & { collected: number }>(tab === "payments" ? `/api/payments?${payList.qs}` : null);
  const [detailId, setDetailId] = React.useState<number | null>(null);
  const [payOpen, setPayOpen] = React.useState(false);
  const [prefill, setPrefill] = React.useState<{ farmerId?: number; invoiceId?: number; amount?: number | string } | null>(null);
  const handledUrl = React.useRef(false);

  async function startPayment(invoiceId?: number, preset?: { farmerId?: number; amount?: number | string }) {
    if (!invoiceId && preset) { setPrefill({ ...preset }); setPayOpen(true); return; }
    if (invoiceId) {
      try {
        const d = await apiFetch<InvoiceDetail>(`/api/invoices/${invoiceId}`);
        setPrefill({ farmerId: d.invoice.farmerId, invoiceId: d.invoice.id, amount: Number(d.invoice.balanceAmount).toFixed(2) });
        setDetailId(null); setPayOpen(true);
      } catch (e) { toast.error(e instanceof Error ? e.message : "Could not open invoice"); }
    } else { setPrefill(null); setPayOpen(true); }
  }

  React.useEffect(() => {
    if (!invoiceParam || handledUrl.current) return;
    handledUrl.current = true;
    if (actionParam === "payment") { setTab("invoices"); void startPayment(Number(invoiceParam)); } else { setTab("invoices"); setDetailId(Number(invoiceParam)); }
  }, [invoiceParam, actionParam]); // eslint-disable-line react-hooks/exhaustive-deps

  const invRows = invQ.data?.rows ?? [];
  const sum = invQ.data?.summary;

  const invoiceCols = React.useMemo<ColumnDef<InvoiceRow, any>[]>(() => [
    { id: "invoice", header: "Invoice", cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.invoiceNumber}</p><p className="text-[11px] text-muted-foreground">{fmt.date(row.original.invoiceDate)} · Due {fmt.date(row.original.dueDate)}</p></div> },
    { id: "farmer", header: "Farmer", cell: ({ row }) => <div><Link href={`/farmers/${row.original.farmerId}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-primary hover:underline">{row.original.farmerName}</Link><p className="text-[11px] text-muted-foreground">{row.original.farmerCode} · {row.original.farmerMobile}</p></div> },
    { id: "bond", header: "Bond", cell: ({ row }) => row.original.bondId ? <Link href={`/bonds/${row.original.bondId}`} onClick={(e) => e.stopPropagation()} className="text-[13px] font-medium text-primary hover:underline">{row.original.bondNumber}</Link> : <span className="text-muted-foreground">General</span> },
    { id: "total", header: "Total", cell: ({ row }) => <span className="font-medium tabular-nums">{fmt.inr(row.original.totalAmount)}</span>, meta: { className: "text-right" } },
    { id: "paid", header: "Paid", cell: ({ row }) => <span className="tabular-nums text-emerald-600 dark:text-emerald-400">{fmt.inr(row.original.paidAmount)}</span>, meta: { className: "text-right" } },
    { id: "balance", header: "Balance", cell: ({ row }) => <span className={`font-semibold tabular-nums ${Number(row.original.balanceAmount) > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}>{fmt.inr(row.original.balanceAmount)}</span>, meta: { className: "text-right" } },
    { id: "status", header: "Status", cell: ({ row }) => <StatusBadge kind="invoice" status={row.original.status} /> },
    { id: "actions", header: "", enableSorting: false, cell: ({ row }) => (
      <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <DocumentLinks type="invoice" id={row.original.id} size="icon-sm" />
        {can("billing.manage") && Number(row.original.balanceAmount) > 0 && row.original.status !== "cancelled" && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => void startPayment(row.original.id)}><CircleDollarSign className="size-3.5" /> Pay</Button>}
      </div>
    ) },
  ], [can]); // eslint-disable-line react-hooks/exhaustive-deps

  const payRows = payQ.data?.rows ?? [];
  const payCols = React.useMemo<ColumnDef<PaymentRow, any>[]>(() => [
    { id: "receipt", header: "Receipt", cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.receiptNumber ?? row.original.paymentNumber}</p><p className="text-[11px] text-muted-foreground">{fmt.date(row.original.paymentDate)} · {fmt.title(row.original.receiptType)}</p></div> },
    { id: "farmer", header: "Farmer", cell: ({ row }) => <div><Link href={`/farmers/${row.original.farmerId}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-primary hover:underline">{row.original.farmerName}</Link><p className="text-[11px] text-muted-foreground">{row.original.farmerCode}</p></div> },
    { id: "against", header: "Against", cell: ({ row }) => <div><p className="text-[13px]">{row.original.invoiceNumber ?? "On account"}</p><p className="text-[11px] text-muted-foreground">{row.original.bondNumber ? `Bond ${row.original.bondNumber}` : row.original.reference ?? "No reference"}</p></div> },
    { id: "method", header: "Method", cell: ({ row }) => <span className="inline-flex rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium capitalize">{row.original.method.replace("_", " ")}</span> },
    { id: "amount", header: "Amount", cell: ({ row }) => <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{fmt.inr(row.original.amount)}</span>, meta: { className: "text-right" } },
    { id: "pdf", header: "", enableSorting: false, cell: ({ row }) => row.original.receiptId ? <DocumentLinks type="receipt" id={row.original.receiptId} thermal size="icon-sm" /> : null },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Finance" title="Billing & payments" description="Invoices, outstanding dues, collections and thermal receipts — all linked to farmer ledgers." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => { void invQ.mutate(); if (tab === "payments") void payQ.mutate(); }} disabled={invQ.isValidating || payQ.isValidating}><RefreshCw className={invQ.isValidating || payQ.isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("billing.manage") && <Button variant="outline" size="sm" asChild><Link href="/receipts"><ReceiptText /> All receipts</Link></Button>}
          {can("billing.manage") && <Button size="sm" onClick={() => void startPayment()}><Plus /> Record payment</Button>}
        </>
      } />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total invoiced" value={fmt.inr(sum?.invoiced ?? 0)} hint="Storage, loading, unloading and extra charges" icon={<ReceiptText />} tone="blue" />
        <StatCard label="Total collected" value={fmt.inr(sum?.paid ?? 0)} hint={`Payments tab shows ${fmt.inr(payQ.data?.collected ?? 0)} in the current filter`} icon={<Wallet />} tone="green" />
        <StatCard label="Outstanding dues" value={fmt.inr(sum?.outstanding ?? 0)} hint={`${fmt.num(sum?.unpaidInvoices ?? 0)} invoices awaiting payment`} icon={<CircleDollarSign />} tone="amber" />
        <StatCard label="Overdue amount" value={fmt.inr(sum?.overdueAmount ?? 0)} hint="Balance on invoices past their due date" icon={<CircleDollarSign />} tone="rose" />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList><TabsTrigger value="invoices">Invoices</TabsTrigger><TabsTrigger value="payments">Payments & receipts</TabsTrigger></TabsList>

        <TabsContent value="invoices" className="mt-4">
          {invQ.error && !invQ.data ? <ErrorState message={invQ.error instanceof Error ? invQ.error.message : "Could not load invoices."} onRetry={() => void invQ.mutate()} /> : (
            <Card className="overflow-hidden">
              <DataTable
                columns={invoiceCols} data={invRows} loading={invQ.isLoading || (invQ.isValidating && invRows.length === 0)} total={invQ.data?.total ?? 0} page={invList.page} pageSize={invList.pageSize}
                onPageChange={invList.setPage} onPageSizeChange={invList.setPageSize} onRowClick={(r) => setDetailId(r.id)}
                emptyTitle={invList.debouncedQ || status ? "No invoices match your search" : "No invoices raised yet"}
                emptyDescription="Invoices are created automatically with every bond. Adjust the search or status filter to see more."
                toolbar={
                  <>
                    <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={invList.q} onChange={(e) => invList.setQ(e.target.value)} placeholder="Search invoice, farmer, mobile, bond…" className="h-9 pl-9" /></div>
                    <div className="flex items-center gap-2">
                      <SelectNative value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-[170px]" aria-label="Invoice status filter">
                        <option value="">All invoices</option><option value="pending">Pending (unpaid + partial)</option><option value="unpaid">Unpaid</option><option value="partial">Partially paid</option><option value="paid">Paid</option><option value="cancelled">Cancelled</option>
                      </SelectNative>
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Eye className="size-3.5" /> Click a row for full details</span>
                    </div>
                  </>
                }
              />
            </Card>
          )}
        </TabsContent>

        <TabsContent value="payments" className="mt-4">
          {payQ.error && !payQ.data ? <ErrorState message={payQ.error instanceof Error ? payQ.error.message : "Could not load payments."} onRetry={() => void payQ.mutate()} /> : (
            <Card className="overflow-hidden">
              <DataTable
                columns={payCols} data={payRows} loading={payQ.isLoading || (payQ.isValidating && payRows.length === 0)} total={payQ.data?.total ?? 0} page={payList.page} pageSize={payList.pageSize}
                onPageChange={payList.setPage} onPageSizeChange={payList.setPageSize}
                emptyTitle="No payments match your filters" emptyDescription="Recorded payments and receipts appear here. Clear the filters or record a new payment."
                toolbar={
                  <>
                    <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={payList.q} onChange={(e) => payList.setQ(e.target.value)} placeholder="Search receipt, payment, reference, farmer…" className="h-9 pl-9" /></div>
                    <div className="flex flex-wrap items-center gap-2">
                      <SelectNative value={method} onChange={(e) => setMethod(e.target.value)} className="h-9 w-[145px]" aria-label="Payment method filter"><option value="">All methods</option>{METHODS.map((m) => <option key={m} value={m}>{fmt.title(m)}</option>)}</SelectNative>
                      <Input type="date" value={pFrom} onChange={(e) => setPFrom(e.target.value)} className="h-9 w-[138px] text-xs" aria-label="From date" />
                      <span className="text-xs text-muted-foreground">to</span>
                      <Input type="date" value={pTo} onChange={(e) => setPTo(e.target.value)} className="h-9 w-[138px] text-xs" aria-label="To date" />
                      {(pFrom || pTo || method) && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => { setPFrom(""); setPTo(""); setMethod(""); }}>Clear</Button>}
                      <span className="text-xs font-medium text-muted-foreground">Collected: <span className="text-emerald-600">{fmt.inr(payQ.data?.collected ?? 0)}</span></span>
                    </div>
                  </>
                }
              />
            </Card>
          )}
        </TabsContent>
      </Tabs>

      <InvoiceDetailDialog invoiceId={detailId} onClose={() => setDetailId(null)} onPay={(id) => void startPayment(id)} onChanged={() => { void invQ.mutate(); }} />
      <PaymentDialog open={payOpen} onOpenChange={setPayOpen} prefill={prefill} onSaved={() => { void invQ.mutate(); if (tab === "payments") void payQ.mutate(); }} />
    </div>
  );
}
