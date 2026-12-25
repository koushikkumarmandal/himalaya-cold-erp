"use client";

import * as React from "react";
import { Plus, Printer, QrCode, RefreshCw, Search, Truck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { gatepassCreateSchema } from "@/lib/validations";
import { apiSend, type ListResponse } from "@/lib/api";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { fmt } from "@/lib/format";
import { inr, toDateStr } from "@/lib/dates";
import { cn } from "@/lib/utils";

type GatepassRow = {
  gatepass: {
    id: number;
    gatepassNumber: string;
    receiptNumber: string;
    truckNumber: string;
    driverName: string | null;
    driverMobile: string | null;
    loadingDate: string;
    loadingTime: string | null;
    totalPackets: number;
    totalCharges: number;
    paymentStatus: string;
    status: string;
    createdAt: string;
  };
  bondCount: number;
  bondNumbers: string;
  farmerNames: string;
};

type EligibleAllocation = {
  allocationId: number;
  allocationNumber: string;
  bondId: number;
  bondNumber: string;
  farmerName: string;
  variety: string;
  shedId: number;
  shedCode: string;
  shedName: string;
  allocatedPackets: number;
  remainingPackets: number;
  availableToDispatch: number;
};

const STATUS_STYLE: Record<string, string> = {
  pending_verification: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  exit_approved: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  rejected: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  cancelled: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
  expired: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
  draft: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
};

export default function GatePage() {
  const can = useCan();
  const [q, setQ] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const { data, error, isLoading, isValidating, mutate } = useApi<ListResponse<GatepassRow>>(
    `/api/gatepasses?q=${encodeURIComponent(q)}&status=${encodeURIComponent(statusFilter)}`,
  );
  const { data: eligible, mutate: mutateEligible } = useApi<EligibleAllocation[]>("/api/gatepasses/eligible-allocations");

  const [open, setOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<Record<number, string>>({});
  const [form, setForm] = React.useState({
    truckNumber: "",
    driverName: "",
    driverMobile: "",
    loadingDate: toDateStr(),
    loadingTime: "",
    totalCharges: "0",
    paymentStatus: "paid" as "paid" | "partial" | "unpaid",
    remarks: "",
  });
  const [createdQr, setCreatedQr] = React.useState<{ id: number; gatepassNumber: string; qrPayload: string; qrToken: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [formErr, setFormErr] = React.useState<string | null>(null);

  const selectedItems = React.useMemo(() => {
    const out: Array<{ bondId: number; shedAllocationId: number; packetQuantity: number }> = [];
    for (const alloc of eligible ?? []) {
      const qty = Number(selected[alloc.allocationId] || 0);
      if (qty > 0) {
        out.push({ bondId: alloc.bondId, shedAllocationId: alloc.allocationId, packetQuantity: qty });
      }
    }
    return out;
  }, [eligible, selected]);

  const totalSelectedPackets = selectedItems.reduce((s, i) => s + i.packetQuantity, 0);

  async function submitGatepass() {
    setFormErr(null);
    const parsed = gatepassCreateSchema.safeParse({ ...form, items: selectedItems });
    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message ?? "Check gatepass details");
      return;
    }
    setBusy(true);
    try {
      const res = await apiSend<{ gatepass: { id: number; gatepassNumber: string }; qrPayload: string; qrToken: string }>(
        "/api/gatepasses",
        "POST",
        parsed.data,
      );
      toast.success(`Gatepass ${res.gatepass.gatepassNumber} created`, {
        description: "Awaiting gatekeeper QR verification for final truck exit.",
      });
      setOpen(false);
      setCreatedQr({
        id: res.gatepass.id,
        gatepassNumber: res.gatepass.gatepassNumber,
        qrPayload: res.qrPayload,
        qrToken: res.qrToken,
      });
      await refreshApi("/api/gatepasses", "/api/gatepasses/eligible-allocations", "/api/dashboard");
      await mutate();
      await mutateEligible();
    } catch (e) {
      const m = e instanceof Error ? e.message : "Could not create gatepass";
      setFormErr(m);
      toast.error(m);
    } finally {
      setBusy(false);
    }
  }

  async function cancelGp(id: number) {
    setBusy(true);
    try {
      await apiSend(`/api/gatepasses/${id}/cancel`, "POST", {});
      toast.success("Gatepass cancelled");
      await refreshApi("/api/gatepasses", "/api/gatepasses/eligible-allocations", "/api/dashboard");
      await mutate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not cancel gatepass");
    } finally {
      setBusy(false);
    }
  }

  if (isLoading && !data) return <PageSkeleton />;
  if (error && !data) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Storage & Dispatch" title="Gatepass Management" description="Generate multi-bond dispatch gatepasses with unique verification QR codes." />
        <ErrorState message={error instanceof Error ? error.message : "Could not load gatepasses."} onRetry={() => void mutate()} />
      </div>
    );
  }

  const rows = data?.rows ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Storage & Dispatch"
        title="Gatepass Management"
        description="Select one or multiple claimed bonds from sheds, enter truck details, and generate a unique QR-coded dispatch gatepass."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => { void mutate(); void mutateEligible(); }} disabled={isValidating}>
              <RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh
            </Button>
            {can("gate.manage") && (
              <Button
                size="sm"
                onClick={() => {
                  setSelected({});
                  setForm({ truckNumber: "", driverName: "", driverMobile: "", loadingDate: toDateStr(), loadingTime: new Date().toTimeString().slice(0, 5), totalCharges: "0", paymentStatus: "paid", remarks: "" });
                  setFormErr(null);
                  setOpen(true);
                }}
              >
                <Plus /> Generate Gatepass
              </Button>
            )}
          </>
        }
      />

      <Card>
        <CardHeader className="flex-col gap-3 border-b border-border/70 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base">Dispatch Gatepasses</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Gatepass ID or Truck…" className="h-8 w-56 pl-8 text-xs" />
            </div>
            <SelectNative value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-8 w-44 text-xs">
              <option value="all">All statuses</option>
              <option value="pending_verification">Pending Verification</option>
              <option value="exit_approved">Exit Approved</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
              <option value="expired">Expired</option>
            </SelectNative>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">No gatepasses generated yet.</p>
          ) : (
            <div className="divide-y divide-border/70">
              {rows.map((r) => {
                const gp = r.gatepass;
                return (
                  <div key={gp.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-primary">{gp.gatepassNumber}</span>
                        <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs font-semibold">
                          <Truck className="size-3" /> {gp.truckNumber}
                        </span>
                        <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize", STATUS_STYLE[gp.status] ?? "bg-muted")}>
                          {gp.status.replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Bonds: <span className="font-medium text-foreground">{r.bondNumbers || "—"}</span> · Farmers: {r.farmerNames || "—"} ·{" "}
                        <span className="font-semibold text-foreground">{fmt.num(gp.totalPackets)} packets</span> · Payment: {gp.paymentStatus.toUpperCase()} ({inr(gp.totalCharges)})
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Receipt: {gp.receiptNumber} · Loading: {gp.loadingDate} {gp.loadingTime || ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`/api/documents/gatepass/${gp.id}?format=a4`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-muted"
                      >
                        <Printer className="size-3.5" /> A4 Slip
                      </a>
                      <a
                        href={`/api/documents/gatepass/${gp.id}?format=thermal`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-muted"
                      >
                        <Printer className="size-3.5" /> Thermal
                      </a>
                      {can("gate.manage") && gp.status === "pending_verification" && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void cancelGp(gp.id)}>
                          <XCircle className="size-3.5" /> Cancel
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

      {/* Multi-bond Gatepass Creation Dialog */}
      <FormDialog
        open={open}
        onOpenChange={(v) => !busy && setOpen(v)}
        title="Generate Multi-Bond Gatepass"
        description="Select one or more bond shed allocations and enter truck dispatch details. Inventory updates only after Gatekeeper approval."
        onSubmit={() => void submitGatepass()}
        loading={busy}
        submitLabel={`Generate Gatepass (${totalSelectedPackets} pkts)`}
        wide
        error={formErr}
      >
        <FormSection title="1. Select Bonds & Packet Quantities">
          {!(eligible ?? []).length ? (
            <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
              No claimed bond allocations with available packets. Claim a bond first in Bond Claiming.
            </p>
          ) : (
            <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border p-2">
              {(eligible ?? []).map((a) => (
                <div key={a.allocationId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 p-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-primary">
                      {a.bondNumber} <span className="font-normal text-foreground">· {a.farmerName}</span>
                    </p>
                    <p className="text-muted-foreground">
                      Shed {a.shedCode} · {a.variety} · Available to dispatch: <b className="text-foreground">{fmt.num(a.availableToDispatch)} pkts</b>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      max={a.availableToDispatch}
                      placeholder="0"
                      value={selected[a.allocationId] ?? ""}
                      onChange={(e) => setSelected((s) => ({ ...s, [a.allocationId]: e.target.value }))}
                      className="h-8 w-24 text-right font-mono"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-[11px]"
                      onClick={() => setSelected((s) => ({ ...s, [a.allocationId]: String(a.availableToDispatch) }))}
                    >
                      All
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </FormSection>

        <FormSection title="2. Truck & Dispatch Details">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Truck Number" required>
              <Input value={form.truckNumber} onChange={(e) => setForm({ ...form, truckNumber: e.target.value.toUpperCase() })} placeholder="UP25AB1234" className="font-mono uppercase" />
            </Field>
            <Field label="Driver Name">
              <Input value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} placeholder="Optional" />
            </Field>
            <Field label="Driver Mobile">
              <Input value={form.driverMobile} onChange={(e) => setForm({ ...form, driverMobile: e.target.value })} placeholder="Optional" />
            </Field>
            <Field label="Loading Date" required>
              <Input type="date" value={form.loadingDate} onChange={(e) => setForm({ ...form, loadingDate: e.target.value })} />
            </Field>
            <Field label="Loading Time">
              <Input type="time" value={form.loadingTime} onChange={(e) => setForm({ ...form, loadingTime: e.target.value })} />
            </Field>
            <Field label="Payment Status">
              <SelectNative value={form.paymentStatus} onChange={(e) => setForm({ ...form, paymentStatus: e.target.value as "paid" | "partial" | "unpaid" })}>
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="unpaid">Unpaid</option>
              </SelectNative>
            </Field>
          </div>
          <Field label="Admin Remarks">
            <Textarea rows={2} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} placeholder="Optional dispatch notes" />
          </Field>
        </FormSection>
      </FormDialog>

      {/* Generated QR Modal */}
      <Dialog open={Boolean(createdQr)} onOpenChange={(v) => !v && setCreatedQr(null)}>
        <DialogContent className="max-w-sm text-center">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-center gap-2">
              <QrCode className="size-5 text-primary" /> Gatepass QR Generated
            </DialogTitle>
          </DialogHeader>
          {createdQr && (
            <div className="space-y-4 py-2">
              <p className="text-lg font-bold text-primary">{createdQr.gatepassNumber}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/qr?text=${encodeURIComponent(createdQr.qrPayload)}`} alt="Gatepass QR" className="mx-auto size-48 rounded-xl border bg-white p-2" />
              <p className="text-xs text-muted-foreground">Gatekeeper scans this one-time QR code at the exit gate to approve dispatch.</p>
              <div className="flex justify-center gap-2">
                <a
                  href={`/api/documents/gatepass/${createdQr.id}?format=a4&token=${encodeURIComponent(createdQr.qrToken)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground"
                >
                  <Printer className="size-3.5" /> Print A4 Slip
                </a>
                <a
                  href={`/api/documents/gatepass/${createdQr.id}?format=thermal&token=${encodeURIComponent(createdQr.qrToken)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-medium"
                >
                  <Printer className="size-3.5" /> Thermal Slip
                </a>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
