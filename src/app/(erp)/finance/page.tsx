"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowDownCircle, ArrowUpCircle, Plus, RefreshCw, Search, TrendingUp, Wallet } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery } from "@/hooks/use-list";
import { expenseSchema, incomeSchema } from "@/lib/validations";
import { apiSend, type ListResponse } from "@/lib/api";
import { fmt } from "@/lib/format";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Summary = {
  range: { from: string | null; to: string | null };
  totals: { totalIncome: number; totalExpenses: number; netProfit: number; paymentsCollected: number };
  expenseByCategory: { category: string; amount: number; c: number }[];
  incomeByCategory: { category: string; amount: number; c: number }[];
  collectionsByMethod: { method: string; amount: number; c: number }[];
};
type ExpenseRow = { id: number; expenseNumber: string; category: string; amount: number; expenseDate: string; paymentMethod: string; payee: string | null; description: string | null; createdAt: string };
type IncomeRow = { id: number; incomeNumber: string; category: string; amount: number; incomeDate: string; paymentMethod: string; source: string | null; description: string | null; createdAt: string };

const EXP_CATS = ["electricity", "maintenance", "labour", "transportation", "equipment", "repairs", "administrative", "other"];
const INC_CATS = ["potato_storage", "loading_charges", "unloading_charges", "additional_services", "other_income"];
const METHODS = ["cash", "upi", "bank_transfer", "cheque", "other"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function CategoryBars({ rows, total, tone }: { rows: { label: string; amount: number; c?: number }[]; total: number; tone: string }) {
  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">No records in this period.</p>;
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="mb-1 flex items-center justify-between gap-3 text-[13px]"><span className="font-medium capitalize">{fmt.title(r.label)}</span><span className="tabular-nums text-muted-foreground"><span className="font-semibold text-foreground">{fmt.inr(r.amount)}</span>{total > 0 ? ` · ${Math.round((r.amount / total) * 100)}%` : ""}</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${tone}`} style={{ width: `${total > 0 ? Math.max(2, (r.amount / total) * 100) : 0}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

export default function FinancePage() {
  const can = useCan();
  const [tab, setTab] = React.useState("summary");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const summaryQ = useApi<Summary>(`/api/finance/summary?dateFrom=${from || ""}&dateTo=${to || ""}`);
  const expListQ = useApi<ListResponse<ExpenseRow> & { amount: number }>(`/api/finance/expenses?page=1&pageSize=200&dateFrom=${from || ""}&dateTo=${to || ""}${"&_="}${from}${to}`);
  const incListQ = useApi<ListResponse<IncomeRow> & { amount: number }>(`/api/finance/income?page=1&pageSize=200&dateFrom=${from || ""}&dateTo=${to || ""}&_=${from}${to}`);
  const s = summaryQ.data;

  const [expOpen, setExpOpen] = React.useState(false);
  const [expForm, setExpForm] = React.useState({ category: "electricity", amount: "", expenseDate: today(), paymentMethod: "cash", payee: "", description: "" });
  const [incOpen, setIncOpen] = React.useState(false);
  const [incForm, setIncForm] = React.useState({ category: "additional_services", amount: "", incomeDate: today(), paymentMethod: "cash", source: "", description: "" });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  async function reload() {
    await refreshApi("/api/finance", "/api/dashboard");
    await summaryQ.mutate(); await expListQ.mutate(); await incListQ.mutate();
  }
  async function saveExpense() {
    setErr(null);
    const parsed = expenseSchema.safeParse(expForm);
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the expense details"); return; }
    setBusy(true);
    try { const r = await apiSend<{ expenseNumber: string }>("/api/finance/expenses", "POST", parsed.data); toast.success(`Expense ${r.expenseNumber} recorded`); setExpOpen(false); setExpForm({ category: "electricity", amount: "", expenseDate: today(), paymentMethod: "cash", payee: "", description: "" }); await reload(); }
    catch (e) { const m = e instanceof Error ? e.message : "Could not record expense"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }
  async function saveIncome() {
    setErr(null);
    const parsed = incomeSchema.safeParse(incForm);
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the income details"); return; }
    setBusy(true);
    try { const r = await apiSend<{ incomeNumber: string }>("/api/finance/income", "POST", parsed.data); toast.success(`Income ${r.incomeNumber} recorded`); setIncOpen(false); setIncForm({ category: "additional_services", amount: "", incomeDate: today(), paymentMethod: "cash", source: "", description: "" }); await reload(); }
    catch (e) { const m = e instanceof Error ? e.message : "Could not record income"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }

  const expRows = expListQ.data?.rows ?? [];
  const incRows = incListQ.data?.rows ?? [];
  const expCols: ColumnDef<ExpenseRow, any>[] = [
    { id: "no", header: "Voucher", cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.expenseNumber}</p><p className="text-[11px] text-muted-foreground">{fmt.date(row.original.expenseDate)}</p></div> },
    { id: "cat", header: "Category", cell: ({ row }) => <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-medium capitalize text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">{fmt.title(row.original.category)}</span> },
    { id: "payee", header: "Payee / description", cell: ({ row }) => <div><p className="font-medium">{row.original.payee ?? "—"}</p><p className="text-[11px] text-muted-foreground">{row.original.description ?? ""}</p></div> },
    { id: "method", header: "Method", cell: ({ row }) => <span className="text-[13px] capitalize text-muted-foreground">{row.original.paymentMethod.replace("_", " ")}</span> },
    { id: "amount", header: "Amount", cell: ({ row }) => <span className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">{fmt.inr(row.original.amount)}</span>, meta: { className: "text-right" } },
  ];
  const incCols: ColumnDef<IncomeRow, any>[] = [
    { id: "no", header: "Voucher", cell: ({ row }) => <div><p className="font-semibold text-primary">{row.original.incomeNumber}</p><p className="text-[11px] text-muted-foreground">{fmt.date(row.original.incomeDate)}</p></div> },
    { id: "cat", header: "Category", cell: ({ row }) => <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">{fmt.title(row.original.category)}</span> },
    { id: "source", header: "Source / description", cell: ({ row }) => <div><p className="font-medium">{row.original.source ?? "—"}</p><p className="text-[11px] text-muted-foreground">{row.original.description ?? ""}</p></div> },
    { id: "method", header: "Method", cell: ({ row }) => <span className="text-[13px] capitalize text-muted-foreground">{row.original.paymentMethod.replace("_", " ")}</span> },
    { id: "amount", header: "Amount", cell: ({ row }) => <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{fmt.inr(row.original.amount)}</span>, meta: { className: "text-right" } },
  ];

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Finance" title="Finance & expenses" description="Income, operating expenses, collections and net position. Payments from billing and loan activity are posted automatically." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => { void summaryQ.mutate(); void expListQ.mutate(); void incListQ.mutate(); }} disabled={summaryQ.isValidating}><RefreshCw className={summaryQ.isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("finance.manage") && <Button variant="outline" size="sm" onClick={() => { setErr(null); setIncOpen(true); }}><ArrowUpCircle /> Record income</Button>}
          {can("finance.manage") && <Button size="sm" onClick={() => { setErr(null); setExpOpen(true); }}><Plus /> Add expense</Button>}
        </>
      } />

      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div><p className="text-sm font-semibold">Reporting period</p><p className="text-xs text-muted-foreground">Leave dates empty to view all-time figures. Payment collections come from billing payments.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[140px] text-xs" aria-label="From date" />
            <span className="text-xs text-muted-foreground">to</span>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[140px] text-xs" aria-label="To date" />
            {(from || to) && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => { setFrom(""); setTo(""); }}>Clear</Button>}
          </div>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total income" value={fmt.inr(s?.totals.totalIncome ?? 0)} hint={`Payments collected through billing: ${fmt.inr(s?.totals.paymentsCollected ?? 0)}`} icon={<TrendingUp />} tone="green" />
        <StatCard label="Total expenses" value={fmt.inr(s?.totals.totalExpenses ?? 0)} hint="Includes salaries, labour wages and operating costs" icon={<ArrowDownCircle />} tone="rose" />
        <StatCard label={`Net ${from || to ? "for period" : "position"}`} value={fmt.inr(s?.totals.netProfit ?? 0)} hint="Income minus expenses (cash-basis ledger)" icon={<Wallet />} tone={(s?.totals.netProfit ?? 0) >= 0 ? "blue" : "amber"} />
        <StatCard label="Payments collected" value={fmt.inr(s?.totals.paymentsCollected ?? 0)} hint="Farmer receipts issued through billing" icon={<ArrowUpCircle />} tone="violet" />
      </div>

      {summaryQ.error && !s ? <ErrorState message={summaryQ.error instanceof Error ? summaryQ.error.message : "Could not load finance summary."} onRetry={() => void summaryQ.mutate()} /> : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList><TabsTrigger value="summary">Summary</TabsTrigger><TabsTrigger value="expenses">Expenses ({fmt.num(expListQ.data?.total ?? 0)})</TabsTrigger><TabsTrigger value="income">Income ({fmt.num(incListQ.data?.total ?? 0)})</TabsTrigger></TabsList>

          <TabsContent value="summary" className="mt-4">
            <div className="grid gap-4 lg:grid-cols-3">
              <Card><CardHeader className="pb-3"><CardTitle className="text-[15px]">Expenses by category</CardTitle></CardHeader><CardContent><CategoryBars rows={(s?.expenseByCategory ?? []).map((r) => ({ label: r.category, amount: r.amount, c: r.c }))} total={s?.totals.totalExpenses ?? 0} tone="bg-rose-500" /></CardContent></Card>
              <Card><CardHeader className="pb-3"><CardTitle className="text-[15px]">Income by category</CardTitle></CardHeader><CardContent><CategoryBars rows={(s?.incomeByCategory ?? []).map((r) => ({ label: r.category, amount: r.amount, c: r.c }))} total={s?.totals.totalIncome ?? 0} tone="bg-emerald-500" /></CardContent></Card>
              <Card><CardHeader className="pb-3"><CardTitle className="text-[15px]">Collections by payment method</CardTitle></CardHeader><CardContent><CategoryBars rows={(s?.collectionsByMethod ?? []).map((r) => ({ label: r.method, amount: r.amount, c: r.c }))} total={s?.totals.paymentsCollected ?? 0} tone="bg-brand-600" />
                <div className="mt-5 rounded-xl border border-border/70 bg-muted/20 p-3.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">How this works</p>
                  <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
                    <li>• Billing payments add to income automatically and appear in collections by method.</li>
                    <li>• Salary payments and paid labour wages create administrative and labour expenses.</li>
                    <li>• Manual entries are recorded with voucher numbers and an audit trail.</li>
                  </ul>
                </div>
              </CardContent></Card>
            </div>
          </TabsContent>

          <TabsContent value="expenses" className="mt-4">
            <Card className="overflow-hidden">
              <DataTable columns={expCols} data={expRows} loading={expListQ.isLoading} clientPageSize={15} emptyTitle="No expenses in this period" emptyDescription="Add an expense or change the reporting period." toolbar={<div className="flex items-center gap-2 text-xs text-muted-foreground"><Search className="size-3.5" /> Total expenses in period: <span className="font-semibold text-foreground">{fmt.inr(expListQ.data?.amount ?? 0)}</span></div>} />
            </Card>
          </TabsContent>
          <TabsContent value="income" className="mt-4">
            <Card className="overflow-hidden">
              <DataTable columns={incCols} data={incRows} loading={incListQ.isLoading} clientPageSize={15} emptyTitle="No income in this period" emptyDescription="Income from payments posts automatically. Add other income or change the reporting period." toolbar={<div className="flex items-center gap-2 text-xs text-muted-foreground"><Search className="size-3.5" /> Total income in period: <span className="font-semibold text-foreground">{fmt.inr(incListQ.data?.amount ?? 0)}</span></div>} />
            </Card>
          </TabsContent>
        </Tabs>
      )}

      <FormDialog open={expOpen} onOpenChange={(v) => !busy && setExpOpen(v)} title="Add business expense" description="Record an operating cost. A numbered voucher is created and the expense is posted to finance." onSubmit={() => void saveExpense()} loading={busy} submitLabel="Record expense" error={err}>
        <FormSection title="Expense details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" required><SelectNative value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}>{EXP_CATS.map((c) => <option key={c} value={c}>{fmt.title(c)}</option>)}</SelectNative></Field>
            <Field label="Amount (₹)" required><Input type="number" min={1} step="0.01" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} /></Field>
            <Field label="Expense date" required><Input type="date" value={expForm.expenseDate} onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })} /></Field>
            <Field label="Payment method" required><SelectNative value={expForm.paymentMethod} onChange={(e) => setExpForm({ ...expForm, paymentMethod: e.target.value })}>{METHODS.map((m) => <option key={m} value={m}>{fmt.title(m)}</option>)}</SelectNative></Field>
          </div>
          <Field label="Payee / vendor"><Input value={expForm.payee} onChange={(e) => setExpForm({ ...expForm, payee: e.target.value })} placeholder="e.g. HPSEBL electricity bill" /></Field>
          <Field label="Description"><Textarea rows={2} value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} placeholder="Details of the expense" /></Field>
        </FormSection>
      </FormDialog>

      <FormDialog open={incOpen} onOpenChange={(v) => !busy && setIncOpen(v)} title="Record other income" description="Use this for income not captured through farmer billing. Billing payments post to income automatically." onSubmit={() => void saveIncome()} loading={busy} submitLabel="Record income" error={err}>
        <FormSection title="Income details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Category" required><SelectNative value={incForm.category} onChange={(e) => setIncForm({ ...incForm, category: e.target.value })}>{INC_CATS.map((c) => <option key={c} value={c}>{fmt.title(c)}</option>)}</SelectNative></Field>
            <Field label="Amount (₹)" required><Input type="number" min={1} step="0.01" value={incForm.amount} onChange={(e) => setIncForm({ ...incForm, amount: e.target.value })} /></Field>
            <Field label="Income date" required><Input type="date" value={incForm.incomeDate} onChange={(e) => setIncForm({ ...incForm, incomeDate: e.target.value })} /></Field>
            <Field label="Payment method" required><SelectNative value={incForm.paymentMethod} onChange={(e) => setIncForm({ ...incForm, paymentMethod: e.target.value })}>{METHODS.map((m) => <option key={m} value={m}>{fmt.title(m)}</option>)}</SelectNative></Field>
          </div>
          <Field label="Source"><Input value={incForm.source} onChange={(e) => setIncForm({ ...incForm, source: e.target.value })} placeholder="e.g. Scrap potato sale, commission" /></Field>
          <Field label="Description"><Textarea rows={2} value={incForm.description} onChange={(e) => setIncForm({ ...incForm, description: e.target.value })} placeholder="Details of the income" /></Field>
        </FormSection>
      </FormDialog>
    </div>
  );
}
