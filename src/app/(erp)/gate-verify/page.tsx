"use client";

import * as React from "react";
import jsQR from "jsqr";
import { AlertTriangle, Camera, CameraOff, CheckCircle2, QrCode, ScanLine, ShieldCheck, Truck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, apiSend, type ListResponse } from "@/lib/api";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmt } from "@/lib/format";
import { inr } from "@/lib/dates";
import { cn } from "@/lib/utils";

type GatepassLookup = {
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
    remarks: string | null;
    status: string;
    expiresAt: string | null;
    createdAt: string;
  };
  creator: { id: number; name: string; email: string } | null;
  items: Array<{
    id: number;
    bondId: number;
    bondNumber: string;
    farmerName: string | null;
    variety: string;
    shedCode: string;
    shedName: string;
    packetQuantity: number;
  }>;
  verifications: Array<{
    id: number;
    verificationStatus: string;
    rejectionReason: string | null;
    scannedAt: string;
    approvedAt: string | null;
    gatekeeperName: string | null;
  }>;
};

type VerificationHistoryRow = {
  id: number;
  gatepassId: number;
  gatepassNumber: string;
  truckNumber: string;
  totalPackets: number;
  verificationStatus: string;
  rejectionReason: string | null;
  scannedAt: string;
  approvedAt: string | null;
  gatekeeperName: string | null;
};

export default function GateVerifyPage() {
  const can = useCan();
  const [code, setCode] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<GatepassLookup | null>(null);
  const [rejectOpen, setRejectOpen] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState("");
  const [camActive, setCamActive] = React.useState(false);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);

  const { data: pendingList, mutate: mutatePending } = useApi<ListResponse<{ gatepass: { id: number; gatepassNumber: string; truckNumber: string; totalPackets: number; status: string } }>>("/api/gatepasses?pageSize=8");
  const { data: history, mutate: mutateHistory } = useApi<VerificationHistoryRow[]>("/api/gatepasses/verifications");

  const stopCamera = React.useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCamActive(false);
  }, []);

  React.useEffect(() => () => stopCamera(), [stopCamera]);

  const lookup = React.useCallback(async (rawCode: string) => {
    const q = rawCode.trim();
    if (!q) return;
    setErr(null);
    setLoading(true);
    try {
      const data = await apiFetch<GatepassLookup>(`/api/gatepasses/lookup?code=${encodeURIComponent(q)}`);
      setResult(data);
      setCode(data.gatepass.gatepassNumber);
      await mutateHistory();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gatepass not found";
      setErr(msg);
      setResult(null);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [mutateHistory]);

  React.useEffect(() => {
    if (!camActive || !streamRef.current || !videoRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    void video.play().catch(() => {});

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let rafId = 0;
    let cancelled = false;

    const scanFrame = () => {
      if (cancelled || !streamRef.current) return;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 && ctx) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: "dontInvert" });
        if (decoded?.data) {
          stopCamera();
          void lookup(decoded.data);
          return;
        }
      }
      rafId = requestAnimationFrame(scanFrame);
    };
    rafId = requestAnimationFrame(scanFrame);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [camActive, stopCamera, lookup]);

  async function startCamera() {
    setErr(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErr("Camera access is not supported in this browser (or requires HTTPS). Enter the gatepass number manually.");
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      }
      streamRef.current = stream;
      setCamActive(true);
    } catch {
      setErr("Could not access camera. Allow camera permission in browser settings or enter the gatepass code manually.");
      stopCamera();
    }
  }

  async function handleApprove() {
    if (!result) return;
    setBusy(true);
    try {
      const updated = await apiSend<GatepassLookup>(`/api/gatepasses/${result.gatepass.id}/approve`, "POST", {});
      setResult(updated);
      toast.success(`Exit approved for ${updated.gatepass.gatepassNumber}!`, {
        description: "Shed inventory and bond balances updated automatically.",
      });
      await refreshApi("/api/gatepasses", "/api/sheds", "/api/bonds", "/api/dashboard");
      await mutatePending();
      await mutateHistory();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not approve exit");
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    if (!result || !rejectReason.trim()) return;
    setBusy(true);
    try {
      const updated = await apiSend<GatepassLookup>(`/api/gatepasses/${result.gatepass.id}/reject`, "POST", { reason: rejectReason });
      setResult(updated);
      setRejectOpen(false);
      setRejectReason("");
      toast.warning(`Gatepass ${updated.gatepass.gatepassNumber} rejected.`);
      await refreshApi("/api/gatepasses", "/api/dashboard");
      await mutatePending();
      await mutateHistory();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not reject gatepass");
    } finally {
      setBusy(false);
    }
  }

  const gp = result?.gatepass;
  const isExpired = Boolean(gp?.expiresAt && new Date(gp.expiresAt) < new Date());
  const canAct = Boolean(gp && gp.status === "pending_verification" && !isExpired && can("gate.manage"));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Security & Exit"
        title="Gatekeeper Verification"
        description="Scan the unique gatepass QR code using a mobile camera or scanner, inspect all bond-wise packets, and Approve or Reject truck exit."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Scanner Panel */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ScanLine className="size-4 text-primary" /> QR Scanner &amp; Lookup
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void lookup(code);
              }}
              className="flex gap-2"
            >
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Scan QR token or enter GP-2627-00001"
                className="font-mono"
                autoFocus
              />
              <Button type="submit" disabled={loading || !code.trim()}>
                {loading ? "Checking…" : "Scan"}
              </Button>
            </form>

            {!camActive ? (
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => void startCamera()}>
                <Camera className="size-4" /> Open Mobile Camera QR Scanner
              </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={stopCamera}>
                <CameraOff className="size-4" /> Stop Camera
              </Button>
            )}

            {camActive && (
              <div className="overflow-hidden rounded-xl border bg-black">
                <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline />
              </div>
            )}

            {err && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                {err}
              </p>
            )}

            <div className="border-t pt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Recent Gatepasses</p>
              <div className="divide-y rounded-lg border">
                {(pendingList?.rows ?? []).slice(0, 6).map((r) => (
                  <button
                    key={r.gatepass.id}
                    type="button"
                    onClick={() => void lookup(r.gatepass.gatepassNumber)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-muted/50"
                  >
                    <div>
                      <p className="font-semibold text-primary">{r.gatepass.gatepassNumber}</p>
                      <p className="text-muted-foreground">{r.gatepass.truckNumber} · {fmt.num(r.gatepass.totalPackets)} pkts</p>
                    </div>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold capitalize">
                      {r.gatepass.status.replace(/_/g, " ")}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Gatepass Receipt Details */}
        <Card className="lg:col-span-7">
          <CardHeader className="border-b border-border/70">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-primary" /> Gatepass Receipt &amp; Exit Decision
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6">
            {!result || !gp ? (
              <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
                <QrCode className="mb-3 size-12 opacity-30" />
                <p className="text-sm font-medium text-foreground">Ready to verify</p>
                <p className="mt-1 max-w-sm text-xs">Scan a gatepass QR code to inspect bond-wise packet quantities, truck details, and payment status.</p>
              </div>
            ) : (
              <div className="space-y-5">
                {gp.status === "exit_approved" && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                    <CheckCircle2 className="size-4 shrink-0" />
                    Already used — Exit was approved. QR code cannot be reused.
                  </div>
                )}
                {(gp.status === "rejected" || gp.status === "cancelled" || gp.status === "expired" || isExpired) && (
                  <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                    <AlertTriangle className="size-4 shrink-0" />
                    Gatepass is {isExpired && gp.status === "pending_verification" ? "expired" : gp.status} — Exit is NOT authorized.
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">Gatepass &amp; Receipt</p>
                    <p className="text-xl font-bold text-primary">{gp.gatepassNumber}</p>
                    <p className="text-xs text-muted-foreground">Receipt: {gp.receiptNumber}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Total Packets</p>
                    <p className="text-2xl font-bold">{fmt.num(gp.totalPackets)} pkts</p>
                    <p className="text-[11px] uppercase text-muted-foreground">{gp.status.replace(/_/g, " ")}</p>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border p-3 text-xs">
                    <p className="font-semibold uppercase text-muted-foreground">Truck &amp; Driver</p>
                    <p className="mt-1 flex items-center gap-1.5 text-sm font-bold"><Truck className="size-4 text-primary" /> {gp.truckNumber}</p>
                    <p className="text-muted-foreground">{gp.driverName || "—"} {gp.driverMobile ? `· ${gp.driverMobile}` : ""}</p>
                  </div>
                  <div className="rounded-lg border p-3 text-xs">
                    <p className="font-semibold uppercase text-muted-foreground">Loading &amp; Payment</p>
                    <p className="mt-1 font-semibold">{gp.loadingDate} {gp.loadingTime || ""}</p>
                    <p className="text-muted-foreground">Payment: {gp.paymentStatus.toUpperCase()} ({inr(gp.totalCharges)}) · Auth: {result.creator?.name || "Admin"}</p>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Bond-wise Packet Breakdown</p>
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/40 text-[11px] uppercase text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2">Bond ID</th>
                          <th className="px-3 py-2">Farmer Name</th>
                          <th className="px-3 py-2">Shed</th>
                          <th className="px-3 py-2 text-right">Packets</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {result.items.map((it) => (
                          <tr key={it.id}>
                            <td className="px-3 py-2 font-semibold text-primary">{it.bondNumber}</td>
                            <td className="px-3 py-2">{it.farmerName || "—"}</td>
                            <td className="px-3 py-2">Shed {it.shedCode}</td>
                            <td className="px-3 py-2 text-right font-bold">{fmt.num(it.packetQuantity)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {canAct && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Button size="lg" className="w-full bg-emerald-600 hover:bg-emerald-700" disabled={busy} onClick={() => void handleApprove()}>
                      <CheckCircle2 className="size-4" /> {busy ? "Approving…" : "Approve Exit"}
                    </Button>
                    <Button size="lg" variant="destructive" className="w-full" disabled={busy} onClick={() => setRejectOpen(true)}>
                      <XCircle className="size-4" /> Reject Exit
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Verification History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Gatekeeper Verification History</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y">
            {(history ?? []).slice(0, 10).map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                <div>
                  <span className="font-semibold text-primary">{h.gatepassNumber}</span> · {h.truckNumber} · {fmt.num(h.totalPackets)} pkts
                  {h.rejectionReason ? <span className="ml-2 text-rose-600">Reason: {h.rejectionReason}</span> : null}
                </div>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase", h.verificationStatus === "approved" ? "bg-emerald-50 text-emerald-700" : h.verificationStatus === "rejected" ? "bg-rose-50 text-rose-700" : "bg-muted")}>
                    {h.verificationStatus}
                  </span>
                  <span>{h.gatekeeperName ?? "Gatekeeper"} · {fmt.datetime(h.scannedAt)}</span>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Rejection Reason Modal */}
      <Dialog open={rejectOpen} onOpenChange={(v) => !busy && setRejectOpen(v)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject Gatepass Exit</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <Textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Enter reason for rejecting this truck exit (required)…"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRejectOpen(false)} disabled={busy}>Cancel</Button>
              <Button variant="destructive" disabled={busy || rejectReason.trim().length < 3} onClick={() => void handleReject()}>
                Confirm Reject
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
