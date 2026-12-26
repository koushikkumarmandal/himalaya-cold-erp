"use client";

import * as React from "react";
import { CircleDollarSign, HandCoins, Plus, Printer, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { apiSend, type ListResponse } from "@/lib/api";
import { bondClaimSchema, claimPaymentSchema } from "@/lib/validations";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection, ErrorState, PageSkeleton } from "@/components/shared/form";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { fmt } from "@/lib/format";
import { inr } from "@/lib/dates";

type ClaimRow = {
  claim: {
    id: number;
    claimNumber: string;
    receiptNumber: string;
    bondId: number;
    shedId: number;
    farmerName: string;
    claimedPackets: number;
    storageRate: number;
    totalAmount: number;
    paidAmount: number;
    paymentMethod: string;
    paymentStatus: string;
    transactionReference: string | null;
    createdAt: string;
  };
  bondNumber: string;
  variety: string;
  shedCode: string;
  shedName: string;
  receiptId: number | null;
};

type BondOption = {
  id: number;
  bondNumber: string;
  farmerName: string;
  variety: string;
  packetCount: number;
  claimedPackets: number;
  storageRate: number;
  status: string;
};

type ShedOption = {
  id: number;
  code: string;
  name: string;
  capacityPackets: number;
  occupiedPackets: number;
  availablePackets: number;
};

export default function ClaimsPage() {
  const can = useCan();
  const [q, setQ] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const { data, error, isLoading, isValidating, mutate } = useApi<
    ListResponse<ClaimRow> & { companyUpiId: string | null; companyName: string }
  >(`/api/claims?q=${encodeURIComponent(q)}&status=${encodeURIComponent(statusFilter)}`);
  const { data: bondsData } = useApi<{ rows: BondOption[] }>("/api/bonds?pageSize=200");
  const { data: shedsData } = useApi<{ sheds: ShedOption[] }>("/api/sheds");

  const [open, setOpen] = React.useState(false);
  const [bondSearch, setBondSearch] = React.useState("");
  const [form, setForm] = React.useState({
    bondId: "",
    shedId: "",
    claimedPackets: "",
    storageRate: "10",
    paidAmount: "",
    paymentMethod: "cash",
    transactionReference: "",
    notes: "",
  });

  React.useEffect(() => {
    if (typeof window === "undefined" || !bondsData?.rows?.length) return;
    const bid = new URLSearchParams(window.location.search).get("bondId");
    if (!bid) return;
    const b = bondsData.rows.find((x) => x.id === Number(bid));
    if (b && !open) {
      const rem = Math.max(0, b.packetCount - (b.claimedPackets ?? 0));
      const rate = String(b.storageRate ?? 10);
      setForm({
        bondId: String(b.id),
        shedId: "",
        claimedPackets: rem > 0 ? String(rem) : "",
        storageRate: rate,
        paidAmount: rem > 0 ? String(rem * Number(rate)) : "",
        paymentMethod: "cash",
        transactionReference: "",
        notes: "",
      });
      setOpen(true);
    }
  }, [bondsData, open]);
  const [payRow, setPayRow] = React.useState<ClaimRow | null>(null);
  const [payForm, setPayForm] = React.useState({ amount: "", paymentMethod: "cash", transactionReference: "", notes: "" });
  const [busy, setBusy] = React.useState(false);
  const [formErr, setFormErr] = React.useState<string | null>(null);

  const eligibleBonds = React.useMemo(() => {
    const list = (bondsData?.rows ?? []).filter((b) => b.status !== "cancelled" && b.packetCount - (b.claimedPackets ?? 0) > 0);
    if (!bondSearch.trim()) return list;
    const s = bondSearch.toLowerCase();
    return list.filter((b) => b.bondNumber.toLowerCase().includes(s) || (b.farmerName ?? "").toLowerCase().includes(s));
  }, [bondsData, bondSearch]);

  const selectedBond = (bondsData?.rows ?? []).find((b) => b.id === Number(form.bondId));
  const unclaimed = selectedBond ? Math.max(0, selectedBond.packetCount - (selectedBond.claimedPackets ?? 0)) : 0;
  const totalCharge = Math.max(0, Number(form.claimedPackets || 0) * Number(form.storageRate || 0));

  async function submitClaim() {
    setFormErr(null);
    const parsed = bondClaimSchema.safeParse(form);
    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message ?? "Check the claim fields");
      return;
    }
    setBusy(true);
    try {
      const res = await apiSend<{ claim: { claimNumber: string; receiptNumber: string } }>("/api/claims", "POST", parsed.data);
      toast.success(`Claim ${res.claim.claimNumber} confirmed`, {
        description: `Receipt ${res.claim.receiptNumber} generated and shed allocated.`,
      });
      setOpen(false);
      await refreshApi("/api/claims", "/api/bonds", "/api/sheds", "/api/dashboard");
      await mutate();
    } catch (e) {
      const m = e instanceof Error ? e.message : "Could not process bond claim";
      setFormErr(m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  async function submitPayment() {
    if (!payRow) return;
    setFormErr(null);
    const parsed = claimPaymentSchema.safeParse(payForm);
    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message ?? "Check payment amount");
      return;
    }
    setBusy(true);
    try {
      await apiSend(`/api/claims/${payRow.claim.id}/pay`, "POST", parsed.data);
      toast.success(`Payment recorded for ${payRow.claim.claimNumber}`);
      setPayRow(null);
      await refreshApi("/api/claims", "/api/dashboard");
      await mutate();
    } catch (e) {
      const m = e instanceof Error ? e.message : "Could not record payment";
      setFormErr(m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  if (isLoading && !data) return <PageSkeleton />;
  if (error && !data) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Storage & Dispatch" title="Bond Claiming" description="Claim deposited potato bonds, collect storage charges and allocate sheds." />
        <ErrorState message={error instanceof Error ? error.message : "Could not load claims."} onRetry={() => void mutate()} />
      </div>
    );
  }

  const rows = data?.rows ?? [];
  const totalClaimedPkts = rows.reduce((s, r) => s + r.claim.claimedPackets, 0);
  const totalBilled = rows.reduce((s, r) => s + Number(r.claim.totalAmount), 0);
  const totalCollected = rows.reduce((s, r) => s + Number(r.claim.paidAmount), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Storage & Dispatch"
        title="Bond Claiming"
        description="Search a farmer's bond, claim full or partial packets, collect storage charges and allocate directly into a shed."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}>
              <RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh
            </Button>
            {can("bonds.create") && (
              <Button
                size="sm"
                onClick={() => {
                  setBondSearch("");
                  setForm({ bondId: "", shedId: "", claimedPackets: "", storageRate: "10", paidAmount: "", paymentMethod: "cash", transactionReference: "", notes: "" });
                  setFormErr(null);
                  setOpen(true);
                }}
              >
                <Plus className="size-4" /> New Bond Claim
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Claimed packets (shown)" value={`${fmt.num(totalClaimedPkts)} pkts`} hint={`${rows.length} claim transactions`} icon={<HandCoins />} tone="blue" />
        <StatCard label="Total billed" value={inr(totalBilled)} hint="Storage charges across claims" icon={<CircleDollarSign />} tone="violet" />
        <StatCard label="Collected" value={inr(totalCollected)} hint={`Outstanding: ${inr(Math.max(0, totalBilled - totalCollected))}`} icon={<CircleDollarSign />} tone="green" />
      </div>

      <Card>
        <CardHeader className="flex-col gap-3 border-b border-border/70 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Claim Transactions</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search Claim, Bond ID, Farmer…"
                className="h-8 w-60 pl-8 text-xs"
              />
            </div>
            <SelectNative value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-8 w-36 text-xs">
              <option value="all">All statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="unpaid">Unpaid</option>
            </SelectNative>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">No bond claims found. Click &ldquo;New Bond Claim&rdquo; to process a claim.</p>
          ) : (
            <div className="divide-y divide-border/70">
              {rows.map((r) => {
                const c = r.claim;
                const due = Math.max(0, Number(c.totalAmount) - Number(c.paidAmount));
                return (
                  <div key={c.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-primary">{c.claimNumber}</span>
                        <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium">{r.bondNumber}</span>
                        <span className="rounded bg-muted px-2 py-0.5 text-xs font-medium">Shed {r.shedCode}</span>
                        <StatusBadge kind="invoice" status={c.paymentStatus} />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Farmer: <span className="font-medium text-foreground">{c.farmerName}</span> ·{" "}
                        <span className="font-semibold text-foreground">{fmt.num(c.claimedPackets)} packets</span> @ {inr(c.storageRate)} ={" "}
                        <span className="font-semibold text-foreground">{inr(c.totalAmount)}</span> · Paid: {inr(c.paidAmount)} ({c.paymentMethod.toUpperCase()})
                        {due > 0 ? ` · Due: ${inr(due)}` : ""}
                      </p>
                      <p className="text-[11px] text-muted-foreground">Receipt: {c.receiptNumber} · {fmt.datetime(c.createdAt)}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`/api/documents/claim/${c.id}?format=a4`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-muted"
                      >
                        <Printer className="size-3.5" /> A4 Receipt
                      </a>
                      <a
                        href={`/api/documents/claim/${c.id}?format=thermal`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-muted"
                      >
                        <Printer className="size-3.5" /> Thermal
                      </a>
                      {can("billing.manage") && due > 0.01 && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setPayRow(r);
                            setPayForm({ amount: String(due), paymentMethod: "cash", transactionReference: "", notes: "" });
                            setFormErr(null);
                          }}
                        >
                          Collect {inr(due)}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* New Bond Claim Dialog */}
      <FormDialog
        open={open}
        onOpenChange={(v) => !busy && setOpen(v)}
        title="Process Bond Claim & Shed Allocation"
        description="Select an unclaimed bond, verify shed capacity, and record storage payment."
        onSubmit={() => void submitClaim()}
        loading={busy}
        submitLabel="Confirm Claim & Allocate Shed"
        wide
        error={formErr}
      >
        <FormSection title="1. Select Bond">
          <Input
            value={bondSearch}
            onChange={(e) => setBondSearch(e.target.value)}
            placeholder="Filter bonds by Bond ID or Farmer Name…"
            className="mb-2"
          />
          <Field label="Potato Bond" required>
            <SelectNative
              value={form.bondId}
              onChange={(e) => {
                const bid = e.target.value;
                const b = (bondsData?.rows ?? []).find((x) => x.id === Number(bid));
                const rem = b ? Math.max(0, b.packetCount - (b.claimedPackets ?? 0)) : 0;
                const rate = b ? String(b.storageRate) : form.storageRate;
                setForm((f) => ({
                  ...f,
                  bondId: bid,
                  claimedPackets: rem > 0 ? String(rem) : "",
                  storageRate: rate,
                  paidAmount: rem > 0 ? String(rem * Number(rate)) : "",
                }));
              }}
            >
              <option value="">Select bond</option>
              {eligibleBonds.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.bondNumber} · {b.farmerName} · {b.packetCount - (b.claimedPackets ?? 0)} unclaimed pkts ({b.variety})
                </option>
              ))}
            </SelectNative>
          </Field>
          {selectedBond && (
            <div className="rounded-lg border bg-muted/30 p-3 text-xs">
              Original: <b>{fmt.num(selectedBond.packetCount)} pkts</b> · Already Claimed: <b>{fmt.num(selectedBond.claimedPackets ?? 0)} pkts</b> · Remaining Unclaimed:{" "}
              <b className="text-primary">{fmt.num(unclaimed)} pkts</b>
            </div>
          )}
        </FormSection>

        <FormSection title="2. Shed Allocation & Charges">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Claimed Packets" required>
              <Input
                type="number"
                min={1}
                max={unclaimed || undefined}
                value={form.claimedPackets}
                onChange={(e) => {
                  const pkts = e.target.value;
                  const amt = Number(pkts || 0) * Number(form.storageRate || 0);
                  setForm((f) => ({ ...f, claimedPackets: pkts, paidAmount: String(amt) }));
                }}
              />
            </Field>
            <Field label="Storage Rate / Packet (₹)" required>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={form.storageRate}
                onChange={(e) => {
                  const rate = e.target.value;
                  const amt = Number(form.claimedPackets || 0) * Number(rate || 0);
                  setForm((f) => ({ ...f, storageRate: rate, paidAmount: String(amt) }));
                }}
              />
            </Field>
            <Field label="Allocate to Shed" required>
              <SelectNative value={form.shedId} onChange={(e) => setForm({ ...form, shedId: e.target.value })}>
                <option value="">Select shed</option>
                {(shedsData?.sheds ?? []).map((sh) => (
                  <option key={sh.id} value={sh.id} disabled={sh.availablePackets <= 0}>
                    Shed {sh.code} · {sh.name} ({fmt.num(sh.availablePackets)} pkts available)
                  </option>
                ))}
              </SelectNative>
            </Field>
            <Field label="Total Storage Charge">
              <div className="flex h-9 items-center rounded-md border bg-muted/40 px-3 text-sm font-bold text-primary">
                {inr(totalCharge)}
              </div>
            </Field>
          </div>
        </FormSection>

        <FormSection title="3. Payment Details">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Amount Paid (₹)" required>
              <Input type="number" min={0} step="0.01" value={form.paidAmount} onChange={(e) => setForm({ ...form, paidAmount: e.target.value })} />
            </Field>
            <Field label="Payment Method" required>
              <SelectNative value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
                <option value="other">Other</option>
              </SelectNative>
            </Field>
            <Field label="Transaction Ref (Optional)">
              <Input value={form.transactionReference} onChange={(e) => setForm({ ...form, transactionReference: e.target.value })} placeholder="UPI / Bank Ref" />
            </Field>
          </div>
          {form.paymentMethod === "upi" && data?.companyUpiId && totalCharge > 0 && (
            <div className="mt-2 flex items-center gap-3 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/qr?text=${encodeURIComponent(`upi://pay?pa=${data.companyUpiId}&pn=${data.companyName}&am=${totalCharge.toFixed(2)}&cu=INR`)}`}
                alt="UPI QR"
                className="size-20 rounded border bg-white p-1"
              />
              <div>
                <p className="font-semibold">Scan UPI QR to Pay {inr(totalCharge)}</p>
                <p className="text-muted-foreground">UPI ID: {data.companyUpiId}</p>
              </div>
            </div>
          )}
        </FormSection>
      </FormDialog>

      {/* Collect Balance Payment Dialog */}
      <FormDialog
        open={Boolean(payRow)}
        onOpenChange={(v) => !busy && !v && setPayRow(null)}
        title={`Collect Payment · ${payRow?.claim.claimNumber ?? ""}`}
        onSubmit={() => void submitPayment()}
        loading={busy}
        submitLabel="Record Payment"
        error={formErr}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount (₹)" required>
            <Input type="number" min={0.01} step="0.01" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
          </Field>
          <Field label="Payment Method" required>
            <SelectNative value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cheque">Cheque</option>
              <option value="other">Other</option>
            </SelectNative>
          </Field>
        </div>
        <Field label="Transaction Reference">
          <Input value={payForm.transactionReference} onChange={(e) => setPayForm({ ...payForm, transactionReference: e.target.value })} />
        </Field>
      </FormDialog>
    </div>
  );
}
