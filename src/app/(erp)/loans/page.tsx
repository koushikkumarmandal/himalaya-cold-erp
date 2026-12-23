"use client";

import * as React from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { CalendarClock, CircleDollarSign, HandCoins, Percent, Plus, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery, useUrlFlag, useUrlParam } from "@/hooks/use-list";
import { useFarmerBondOptions, useFarmerOptions } from "@/hooks/use-options";
import { loanSchema } from "@/lib/validations";
import { apiSend, type ListResponse } from "@/lib/api";
import { addDaysStr, toDateStr } from "@/lib/dates";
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

type Position = { principal: number; principalOutstanding: number; accruedInterest: number; interestCredited: number; interestOutstanding: number; totalOutstanding: number; daysElapsed: number; computedStatus: string; isOverdue: boolean };
type LoanRow = {
  id: number; loanNumber: string; farmerId: number; farmerName: string; farmerCode: string; farmerMobile: string; bondId: number | null; bondNumber: string | null;
  principalAmount: number; interestRate: number; interestMethod: string; disbursementDate: string; dueDate: string; status: string; notes: string | null; position: Position;
};
type LoanSummary = { principalDisbursed: number; principalOutstanding: number; interestOutstanding: number; totalOutstanding: number; activeLoans: number; overdueLoans: number; closedLoans: number };
type LoanList = ListResponse<LoanRow> & { summary: LoanSummary };
type LoanDetail = {
  loan: LoanRow; farmer: { id: number; farmerCode: string; fullName: string; mobile: string; village: string | null } | null; bond: { id: number; bondNumber: string; variety: string } | null;
  transactions: { id: number; type: string; amount: number; principalComponent: number; interestComponent: number; transactionDate: string; paymentMethod: string | null; reference: string | null; notes: string | null }[];
  position: Position;
  receipts: { id: number; receiptNumber: string; type: string; amount: number; transactionDate: string; description: string | null }[];
};

const emptyLoan = () => ({ farmerId: "", bondId: "", principalAmount: "", interestRate: "12", interestMethod: "simple", disbursementDate: toDateStr(), dueDate: addDaysStr(toDateStr(), 180), paymentMethod: "cash", reference: "", notes: "" });

function NewLoanDialog({ open, onOpenChange, initialFarmerId, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; initialFarmerId?: number | null; onSaved: () => void }) {
  const { data: farmers } = useFarmerOptions();
  const [form, setForm] = React.useState(emptyLoan());
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const { data: bonds } = useFarmerBondOptions(form.farmerId || undefined);
  React.useEffect(() => { if (open) { setForm({ ...emptyLoan(), farmerId: initialFarmerId ? String(initialFarmerId) : "" }); setErr(null); } }, [open, initialFarmerId]);

  async function submit() {
    setErr(null);
    const parsed = loanSchema.safeParse({ ...form, farmerId: Number(form.farmerId), bondId: form.bondId ? Number(form.bondId) : null });
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the loan details"); return; }
    setBusy(true);
    try {
      const res = await apiSend<{ loan: { loanNumber: string } }>("/api/loans", "POST", parsed.data);
      toast.success(`Loan ${res.loan.loanNumber} disbursed`, { description: "Receipt generated and farmer ledger updated." });
      onOpenChange(false);
      await refreshApi("/api/loans", "/api/farmers", "/api/receipts", "/api/dashboard", "/api/finance");
      onSaved();
    } catch (e) { const m = e instanceof Error ? e.message : "Could not create loan"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }

  return (
    <FormDialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)} title="Disburse farmer loan" description="Interest accrues from the disbursement date. The loan closes automatically when fully repaid." onSubmit={() => void submit()} loading={busy} submitLabel="Disburse loan" error={err} wide>
      <FormSection title="Farmer & amount">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Farmer" required><SelectNative value={form.farmerId} disabled={Boolean(initialFarmerId)} onChange={(e) => setForm({ ...form, farmerId: e.target.value, bondId: "" })}><option value="">Select farmer</option>{(farmers ?? []).map((f) => <option key={f.id} value={f.id}>{f.name} · {f.code} · {f.mobile}</option>)}</SelectNative></Field>
          <Field label="Linked bond (optional)" hint={form.farmerId ? "Link the loan to a potato bond" : "Select a farmer first"}><SelectNative value={form.bondId} disabled={!form.farmerId} onChange={(e) => setForm({ ...form, bondId: e.target.value })}><option value="">No bond linked</option>{(bonds ?? []).map((b) => <option key={b.id} value={b.id}>{b.bondNumber} · {b.variety}</option>)}</SelectNative></Field>
          <Field label="Loan amount (₹)" required><Input type="number" min={1} step="0.01" value={form.principalAmount} onChange={(e) => setForm({ ...form, principalAmount: e.target.value })} placeholder="e.g. 25000" /></Field>
          <Field label="Interest rate (% per year)" required><Input type="number" min={0} max={100} step="0.01" value={form.interestRate} onChange={(e) => setForm({ ...form, interestRate: e.target.value })} /></Field>
        </div>
      </FormSection>
      <FormSection title="Interest & schedule">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Interest method" required hint="Simple: yearly rate on outstanding principal. Compound: monthly compounding. Flat: simple interest on original amount for the full term.">
            <SelectNative value={form.interestMethod} onChange={(e) => setForm({ ...form, interestMethod: e.target.value })}><option value="simple">Simple interest</option><option value="compound_monthly">Compound monthly</option><option value="flat">Flat interest</option></SelectNative>
          </Field>
          <Field label="Disbursement date" required><Input type="date" value={form.disbursementDate} onChange={(e) => { const d = e.target.value; setForm({ ...form, disbursementDate: d, dueDate: form.dueDate < d ? addDaysStr(d, 180) : form.dueDate }); }} /></Field>
          <Field label="Repayment due date" required><Input type="date" min={form.disbursementDate} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
          <Field label="Disbursement method" required><SelectNative value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option><option value="other">Other</option></SelectNative></Field>
          <Field label="Reference"><Input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="UTR / cheque / voucher no. (optional)" /></Field>
          <Field label="Notes"><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Purpose of the loan (optional)" /></Field>
        </div>
      </FormSection>
    </FormDialog>
  );
}

function LoanDetailDialog({ loanId, onClose, onChanged }: { loanId: number | null; onClose: () => void; onChanged: () => void }) {
  const can = useCan();
  const { data, isLoading, error, mutate } = useApi<LoanDetail>(loanId ? `/api/loans/${loanId}` : null);
  const [mode, setMode] = React.useState<"none" | "repay" | "adjust">("none");
  const [repay, setRepay] = React.useState({ amount: "", paymentDate: toDateStr(), paymentMethod: "cash", reference: "", notes: "" });
  const [adj, setAdj] = React.useState({ principalWaiver: "0", interestWaiver: "0", date: toDateStr(), notes: "" });
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => { setMode("none"); setErr(null); }, [loanId]);

  async function submitRepay() {
    if (!loanId) return;
    setErr(null);
    if (Number(repay.amount) <= 0) { setErr("Repayment amount must be greater than zero"); return; }
    setBusy(true);
    try {
      const res = await apiSend<{ status: string; receipt: { receiptNumber: string } | null }>(`/api/loans/${loanId}/repay`, "POST", { ...repay, amount: Number(repay.amount) });
      toast.success("Repayment recorded", { description: res.status === "closed" ? "Loan is now fully closed." : "Interest and principal balances updated." });
      setMode("none"); setRepay({ amount: "", paymentDate: toDateStr(), paymentMethod: "cash", reference: "", notes: "" });
      await refreshApi("/api/loans", "/api/farmers", "/api/receipts", "/api/dashboard", "/api/finance");
      await mutate(); onChanged();
    } catch (e) { const m = e instanceof Error ? e.message : "Could not record repayment"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }
  async function submitAdjust() {
    if (!loanId) return;
    setErr(null);
    if (adj.notes.trim().length < 3) { setErr("Give a reason for this adjustment"); return; }
    if (Number(adj.principalWaiver) <= 0 && Number(adj.interestWaiver) <= 0) { setErr("Enter a principal or interest waiver amount"); return; }
    setBusy(true);
    try {
      await apiSend(`/api/loans/${loanId}/adjust`, "POST", { principalWaiver: Number(adj.principalWaiver || 0), interestWaiver: Number(adj.interestWaiver || 0), date: adj.date, notes: adj.notes });
      toast.success("Loan adjustment posted");
      setMode("none"); setAdj({ principalWaiver: "0", interestWaiver: "0", date: toDateStr(), notes: "" });
      await refreshApi("/api/loans", "/api/farmers", "/api/dashboard", "/api/finance");
      await mutate(); onChanged();
    } catch (e) { const m = e instanceof Error ? e.message : "Could not adjust loan"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }

  const l = data?.loan; const p = data?.position;
  return (
    <Dialog open={Boolean(loanId)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">{l ? `Loan ${l.loanNumber}` : "Loan account"} {l && <StatusBadge kind="loan" status={l.status} />}</DialogTitle>
          <DialogDescription>{l && data?.farmer ? `${data.farmer.fullName} · ${data.farmer.farmerCode}${data.bond ? ` · Bond ${data.bond.bondNumber}` : ""}` : "Loading loan account…"}</DialogDescription>
        </DialogHeader>
        {isLoading && !data ? <div className="py-10 text-center text-sm text-muted-foreground">Loading loan account…</div> : error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load loan."} onRetry={() => void mutate()} /> : data && l && p ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-4">
              {[
                ["Principal outstanding", fmt.inr(p.principalOutstanding), "text-foreground"],
                ["Interest outstanding", fmt.inr(p.interestOutstanding), "text-amber-600 dark:text-amber-400"],
                ["Total outstanding", fmt.inr(p.totalOutstanding), "text-primary"],
                ["Days elapsed", `${fmt.num(p.daysElapsed)} days`, "text-foreground"],
              ].map(([label, value, cls]) => <div key={String(label)} className="rounded-xl border border-border/70 bg-muted/20 p-3.5"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p><p className={`mt-1.5 text-lg font-semibold tabular-nums ${cls}`}>{value}</p></div>)}
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border border-border/70 px-4 py-3.5 text-sm sm:grid-cols-4">
              {[
                ["Principal", fmt.inr(l.principalAmount)], ["Rate", `${fmt.num(l.interestRate)}% p.a.`], ["Method", fmt.title(l.interestMethod)],
                ["Disbursed", fmt.date(l.disbursementDate)], ["Due date", fmt.date(l.dueDate)], ["Accrued interest", fmt.inr(p.accruedInterest, 2)],
                ["Interest credited", fmt.inr(p.interestCredited, 2)], ["Repayment status", p.isOverdue ? "Overdue" : p.totalOutstanding <= 0.01 ? "Closed" : "On schedule"],
              ].map(([k, v]) => <div key={String(k)}><dt className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>)}
            </dl>

            <div className="flex flex-wrap items-center gap-2">
              {can("loans.manage") && p.totalOutstanding > 0 && l.status !== "closed" && <Button size="sm" onClick={() => { setMode(mode === "repay" ? "none" : "repay"); setErr(null); setRepay({ amount: String(p.totalOutstanding.toFixed(2)), paymentDate: toDateStr(), paymentMethod: "cash", reference: "", notes: "" }); }}><CircleDollarSign /> Record repayment</Button>}
              {can("loans.adjust") && p.totalOutstanding > 0 && l.status !== "closed" && <Button size="sm" variant="outline" onClick={() => { setMode(mode === "adjust" ? "none" : "adjust"); setErr(null); }}><SlidersHorizontal /> Waiver / adjustment</Button>}
              {l.farmerId && <Button size="sm" variant="outline" asChild><Link href={`/farmers/${l.farmerId}`}>Open farmer</Link></Button>}
            </div>

            {mode === "repay" && (
              <div className="rounded-xl border border-primary/20 bg-primary/[0.03] p-4">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">Record repayment</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Amount (₹)" required hint={`Total outstanding: ${fmt.inr(p.totalOutstanding, 2)}`}><Input type="number" min={0.01} step="0.01" value={repay.amount} onChange={(e) => setRepay({ ...repay, amount: e.target.value })} /></Field>
                  <Field label="Payment date" required><Input type="date" value={repay.paymentDate} onChange={(e) => setRepay({ ...repay, paymentDate: e.target.value })} /></Field>
                  <Field label="Payment method"><SelectNative value={repay.paymentMethod} onChange={(e) => setRepay({ ...repay, paymentMethod: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option><option value="other">Other</option></SelectNative></Field>
                  <Field label="Reference"><Input value={repay.reference} onChange={(e) => setRepay({ ...repay, reference: e.target.value })} placeholder="Optional" /></Field>
                </div>
                <Field label="Notes" className="mt-3"><Input value={repay.notes} onChange={(e) => setRepay({ ...repay, notes: e.target.value })} placeholder="Optional note" /></Field>
                {err && <p className="mt-2 text-xs font-medium text-destructive">{err}</p>}
                <div className="mt-3 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setMode("none")} disabled={busy}>Cancel</Button><Button size="sm" onClick={() => void submitRepay()} disabled={busy}>{busy ? "Saving…" : "Post repayment"}</Button></div>
              </div>
            )}
            {mode === "adjust" && (
              <div className="rounded-xl border border-amber-200/70 bg-amber-50/40 p-4 dark:border-amber-900/40 dark:bg-amber-950/15">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-300">Waiver / adjustment</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Principal waiver (₹)" hint={`Principal outstanding: ${fmt.inr(p.principalOutstanding, 2)}`}><Input type="number" min={0} step="0.01" value={adj.principalWaiver} onChange={(e) => setAdj({ ...adj, principalWaiver: e.target.value })} /></Field>
                  <Field label="Interest waiver (₹)" hint={`Interest outstanding: ${fmt.inr(p.interestOutstanding, 2)}`}><Input type="number" min={0} step="0.01" value={adj.interestWaiver} onChange={(e) => setAdj({ ...adj, interestWaiver: e.target.value })} /></Field>
                  <Field label="Effective date" required><Input type="date" value={adj.date} onChange={(e) => setAdj({ ...adj, date: e.target.value })} /></Field>
                  <Field label="Reason for adjustment" required><Input value={adj.notes} onChange={(e) => setAdj({ ...adj, notes: e.target.value })} placeholder="e.g. Approved settlement by management" /></Field>
                </div>
                {err && <p className="mt-2 text-xs font-medium text-destructive">{err}</p>}
                <div className="mt-3 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setMode("none")} disabled={busy}>Cancel</Button><Button size="sm" onClick={() => void submitAdjust()} disabled={busy}>{busy ? "Saving…" : "Post adjustment"}</Button></div>
              </div>
            )}

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Loan transactions ({data.transactions.length})</p>
              <div className="overflow-x-auto rounded-xl border border-border/80">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-border/70 bg-muted/30 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Type</th><th className="px-3 py-2.5 text-right">Amount</th><th className="px-3 py-2.5 text-right">Principal</th><th className="px-3 py-2.5 text-right">Interest</th><th className="px-3 py-2.5">Notes</th></tr></thead>
                  <tbody>{data.transactions.length === 0 ? <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">No transactions yet.</td></tr> : data.transactions.map((t) => (
                    <tr key={t.id} className="border-b border-border/50 last:border-0"><td className="px-3 py-2.5 text-[12px] text-muted-foreground">{fmt.date(t.transactionDate)}</td><td className="px-3 py-2.5"><span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold capitalize">{fmt.title(t.type)}</span></td><td className="px-3 py-2.5 text-right tabular-nums">{fmt.inr(t.amount, 2)}</td><td className="px-3 py-2.5 text-right tabular-nums">{Number(t.principalComponent) > 0 ? fmt.inr(t.principalComponent, 2) : "—"}</td><td className="px-3 py-2.5 text-right tabular-nums">{Number(t.interestComponent) > 0 ? fmt.inr(t.interestComponent, 2) : "—"}</td><td className="px-3 py-2.5 text-[12px] text-muted-foreground">{t.notes ?? t.reference ?? "—"}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </div>

            {data.receipts.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Loan receipts</p>
                <div className="grid gap-2 sm:grid-cols-2">{data.receipts.slice(0, 8).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/15 px-3 py-2.5"><div><p className="text-[13px] font-semibold">{r.receiptNumber} <span className="font-normal text-muted-foreground">· {fmt.title(r.type)}</span></p><p className="text-[11px] text-muted-foreground">{fmt.date(r.transactionDate)} · {fmt.inr(r.amount)}</p></div><DocumentLinks type="receipt" id={r.id} thermal={["loan_repayment"].includes(r.type)} size="icon-sm" /></div>
                ))}</div>
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default function LoansPage() {
  const can = useCan();
  const [status, setStatus] = useUrlParam("status");
  const newFlag = useUrlFlag("new");
  const [farmerIdParam] = useUrlParam("farmerId");
  const [loanParam] = useUrlParam("loan");
  const list = useListQuery({ status: status || undefined });
  const { data, error, isLoading, isValidating, mutate } = useApi<LoanList>(`/api/loans?${list.qs}`);
  const [newOpen, setNewOpen] = React.useState(false);
  const [detailId, setDetailId] = React.useState<number | null>(null);
  const handled = React.useRef(false);

  React.useEffect(() => { if (newFlag) setNewOpen(true); }, [newFlag]);
  React.useEffect(() => { if (loanParam && !handled.current) { handled.current = true; setDetailId(Number(loanParam)); } }, [loanParam]);

  const rows = data?.rows ?? [];
  const sum = data?.summary;
  const columns = React.useMemo<ColumnDef<LoanRow, any>[]>(() => [
    { id: "loan", header: "Loan", cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.loanNumber}</p><p className="text-[11px] text-muted-foreground">{fmt.date(row.original.disbursementDate)} → {fmt.date(row.original.dueDate)}</p></div> },
    { id: "farmer", header: "Farmer", cell: ({ row }) => <div><Link href={`/farmers/${row.original.farmerId}`} onClick={(e) => e.stopPropagation()} className="font-medium hover:text-primary hover:underline">{row.original.farmerName}</Link><p className="text-[11px] text-muted-foreground">{row.original.farmerCode} · {row.original.farmerMobile}</p></div> },
    { id: "principal", header: "Principal", cell: ({ row }) => <div><p className="font-medium tabular-nums">{fmt.inr(row.original.principalAmount)}</p><p className="text-[11px] text-muted-foreground">{fmt.num(row.original.interestRate)}% · {fmt.title(row.original.interestMethod)}</p></div>, meta: { className: "text-right" } },
    { id: "interest", header: "Interest due", cell: ({ row }) => <span className="tabular-nums text-amber-600 dark:text-amber-400">{fmt.inr(row.original.position.interestOutstanding)}</span>, meta: { className: "text-right" } },
    { id: "outstanding", header: "Outstanding", cell: ({ row }) => <div><p className="font-semibold tabular-nums">{fmt.inr(row.original.position.totalOutstanding)}</p><p className="text-[11px] text-muted-foreground">Principal {fmt.inr(row.original.position.principalOutstanding)}</p></div>, meta: { className: "text-right" } },
    { id: "status", header: "Status", cell: ({ row }) => <StatusBadge kind="loan" status={row.original.status} /> },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Finance" title="Farmer loans" description="Loan disbursements, interest accrual, repayments and waivers with automatic closure on full settlement." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("loans.manage") && <Button size="sm" onClick={() => setNewOpen(true)}><Plus /> Disburse loan</Button>}
        </>
      } />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total outstanding" value={fmt.inr(sum?.totalOutstanding ?? 0)} hint={`Across ${(sum?.activeLoans ?? 0) + (sum?.overdueLoans ?? 0)} open loan accounts`} icon={<HandCoins />} tone="violet" />
        <StatCard label="Principal outstanding" value={fmt.inr(sum?.principalOutstanding ?? 0)} hint={`${fmt.inr(sum?.principalDisbursed ?? 0)} disbursed in total`} icon={<CircleDollarSign />} tone="blue" />
        <StatCard label="Interest outstanding" value={fmt.inr(sum?.interestOutstanding ?? 0)} hint="Accrued interest not yet credited" icon={<Percent />} tone="amber" />
        <StatCard label="Overdue accounts" value={fmt.num(sum?.overdueLoans ?? 0)} hint={`${fmt.num(sum?.activeLoans ?? 0)} active · ${fmt.num(sum?.closedLoans ?? 0)} closed`} icon={<CalendarClock />} tone={sum && sum.overdueLoans > 0 ? "rose" : "green"} />
      </div>

      {error && !data ? <ErrorState message={error instanceof Error ? error.message : "Could not load loans."} onRetry={() => void mutate()} /> : (
        <Card className="overflow-hidden">
          <DataTable
            columns={columns} data={rows} loading={isLoading || (isValidating && rows.length === 0)} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
            onPageChange={list.setPage} onPageSizeChange={list.setPageSize} onRowClick={(r) => setDetailId(r.id)}
            emptyTitle={list.debouncedQ || status ? "No loans match your filters" : "No farmer loans yet"}
            emptyDescription="Disburse a loan to a farmer. Interest is computed from the disbursement date using the selected method."
            emptyAction={can("loans.manage") && !status ? <Button size="sm" onClick={() => setNewOpen(true)}><Plus /> Disburse loan</Button> : undefined}
            toolbar={
              <>
                <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={list.q} onChange={(e) => list.setQ(e.target.value)} placeholder="Search loan no., farmer, mobile, bond…" className="h-9 pl-9" /></div>
                <div className="flex items-center gap-2">
                  <SelectNative value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-[155px]" aria-label="Loan status filter"><option value="">All loans</option><option value="active">Active</option><option value="overdue">Overdue</option><option value="closed">Closed</option></SelectNative>
                  <span className="text-xs text-muted-foreground">Click a row to manage repayments</span>
                </div>
              </>
            }
          />
        </Card>
      )}

      <NewLoanDialog open={newOpen} onOpenChange={setNewOpen} initialFarmerId={farmerIdParam ? Number(farmerIdParam) : null} onSaved={() => { void mutate(); }} />
      <LoanDetailDialog loanId={detailId} onClose={() => setDetailId(null)} onChanged={() => { void mutate(); }} />
    </div>
  );
}
