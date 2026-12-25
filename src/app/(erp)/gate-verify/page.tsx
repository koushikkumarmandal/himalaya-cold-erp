"use client";

import * as React from "react";
import { Camera, CameraOff, CheckCircle2, QrCode, ScanLine, ShieldCheck, Truck } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, apiSend, type ListResponse } from "@/lib/api";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { PageHeader } from "@/components/shared/page-header";
import { DocumentLinks } from "@/components/shared/document-buttons";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fmt } from "@/lib/format";
import { inr } from "@/lib/dates";
import { cn } from "@/lib/utils";

type GateLookup = {
  gate: {
    id: number;
    gateNumber: string;
    vehicleNumber: string;
    driverName: string | null;
    driverMobile: string | null;
    purpose: string;
    vendorName: string | null;
    packetCount: number;
    billAmount: number;
    paymentStatus: string;
    status: string;
    verificationStatus: string;
    verifiedAt: string | null;
    entryAt: string;
    exitAt: string | null;
    remarks: string | null;
  };
  farmerName: string | null;
  farmerCode: string | null;
  farmerMobile: string | null;
  bondNumber: string | null;
  bondVariety: string | null;
  bondPackets: number | null;
  upiUri: string | null;
  companyUpiId: string | null;
};

type GateSummaryRow = {
  id: number;
  gateNumber: string;
  vehicleNumber: string;
  vendorName: string | null;
  farmerName: string | null;
  packetCount: number;
  billAmount: number;
  verificationStatus: string;
  entryAt: string;
};

export default function GateVerifyPage() {
  const can = useCan();
  const [code, setCode] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [verifying, setVerifying] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<GateLookup | null>(null);
  const [camActive, setCamActive] = React.useState(false);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);

  const { data: recent, mutate: mutateRecent } = useApi<ListResponse<GateSummaryRow>>("/api/gate?pageSize=10");

  const stopCamera = React.useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setCamActive(false);
  }, []);

  React.useEffect(() => () => stopCamera(), [stopCamera]);

  async function lookup(rawCode: string) {
    const q = rawCode.trim();
    if (!q) return;
    setErr(null);
    setLoading(true);
    try {
      const data = await apiFetch<GateLookup>(`/api/gate/lookup?code=${encodeURIComponent(q)}`);
      setResult(data);
      setCode(data.gate.gateNumber);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gate pass not found";
      setErr(msg);
      setResult(null);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  async function startCamera() {
    setErr(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErr("Camera access is not supported in this browser. Use the scan input box instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setCamActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
      if (!Detector) {
        toast.info("Live QR auto-detect is not supported in this browser; enter the gate pass number manually.");
        return;
      }
      const detector = new Detector({ formats: ["qr_code"] });
      const scanTick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes.length > 0 && codes[0].rawValue) {
            stopCamera();
            await lookup(codes[0].rawValue);
            return;
          }
        } catch {
          // ignore frame decode error
        }
        if (streamRef.current) requestAnimationFrame(() => void scanTick());
      };
      requestAnimationFrame(() => void scanTick());
    } catch {
      setErr("Could not access camera. Check browser permissions or enter the gate pass code manually.");
      stopCamera();
    }
  }

  async function handleVerify() {
    if (!result) return;
    setVerifying(true);
    try {
      const updated = await apiSend<GateLookup>(`/api/gate/${result.gate.id}/verify`, "POST", {});
      setResult(updated);
      toast.success(`Gate pass ${updated.gate.gateNumber} verified!`);
      await refreshApi("/api/gate", "/api/shed-allocations", "/api/dashboard");
      await mutateRecent();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not verify gate pass");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Gatepass verification"
        description="Scan a gate pass QR code or enter the gate pass number to inspect truck, packet, farmer/vendor and bill details, then click to verify."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Scanner & Lookup */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ScanLine className="size-4 text-primary" /> Scan or enter gate pass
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
                placeholder="Scan QR or enter GATE-2627-00001"
                className="font-mono"
                autoFocus
              />
              <Button type="submit" disabled={loading || !code.trim()}>
                {loading ? "Checking…" : "Lookup"}
              </Button>
            </form>

            <div className="flex items-center gap-2">
              {!camActive ? (
                <Button type="button" variant="outline" size="sm" onClick={() => void startCamera()}>
                  <Camera className="size-4" /> Start QR camera scanner
                </Button>
              ) : (
                <Button type="button" variant="outline" size="sm" onClick={stopCamera}>
                  <CameraOff className="size-4" /> Stop camera
                </Button>
              )}
            </div>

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
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Recent gate passes</p>
              <div className="divide-y rounded-lg border">
                {(recent?.rows ?? []).slice(0, 6).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => void lookup(g.gateNumber)}
                    className="flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors hover:bg-muted/50"
                  >
                    <div>
                      <p className="font-semibold text-primary">{g.gateNumber}</p>
                      <p className="text-muted-foreground">{g.vehicleNumber} · {g.vendorName || g.farmerName || "—"} · {fmt.num(g.packetCount)} pkts</p>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        g.verificationStatus === "verified"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
                      )}
                    >
                      {g.verificationStatus === "verified" ? "Verified" : "Pending"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Gate Pass Details & Verify Action */}
        <Card className="lg:col-span-7">
          <CardHeader className="flex-row items-center justify-between border-b border-border/70">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-primary" /> Gate pass details
            </CardTitle>
            {result && <DocumentLinks type="gate-pass" id={result.gate.id} size="sm" />}
          </CardHeader>
          <CardContent className="p-6">
            {!result ? (
              <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
                <QrCode className="mb-3 size-12 opacity-30" />
                <p className="text-sm font-medium text-foreground">No gate pass selected</p>
                <p className="mt-1 max-w-sm text-xs">Scan a gate pass QR code or pick one from the recent list to view potato packet, truck, farmer/vendor and bill details.</p>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">Gate Pass Number</p>
                    <p className="text-xl font-bold text-primary">{result.gate.gateNumber}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge kind="gate" status={result.gate.status} />
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold",
                        result.gate.verificationStatus === "verified"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
                      )}
                    >
                      {result.gate.verificationStatus === "verified" ? (
                        <>
                          <CheckCircle2 className="size-3.5" /> Verified
                        </>
                      ) : (
                        "Pending Verification"
                      )}
                    </span>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] font-medium uppercase text-muted-foreground">Truck Number</p>
                    <p className="mt-1 flex items-center gap-2 text-base font-bold">
                      <Truck className="size-4 text-primary" /> {result.gate.vehicleNumber}
                    </p>
                    <p className="text-xs text-muted-foreground">Driver: {result.gate.driverName || "—"} {result.gate.driverMobile ? `· ${result.gate.driverMobile}` : ""}</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] font-medium uppercase text-muted-foreground">Potato Packets</p>
                    <p className="mt-1 text-base font-bold">{fmt.num(result.gate.packetCount)} packets</p>
                    <p className="text-xs text-muted-foreground">
                      {result.bondNumber ? `Bond ${result.bondNumber}` : "No bond"} {result.bondVariety ? `· ${result.bondVariety}` : ""}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] font-medium uppercase text-muted-foreground">Farmer / Vendor Name</p>
                    <p className="mt-1 text-sm font-semibold">{result.gate.vendorName || result.farmerName || "—"}</p>
                    {result.farmerName && result.gate.vendorName && result.gate.vendorName !== result.farmerName && (
                      <p className="text-xs text-muted-foreground">Farmer: {result.farmerName} ({result.farmerCode})</p>
                    )}
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[11px] font-medium uppercase text-muted-foreground">Bill Charges &amp; Payment</p>
                    <p className="mt-1 text-base font-bold">{inr(result.gate.billAmount)}</p>
                    <p className="text-xs capitalize text-muted-foreground">Status: {result.gate.paymentStatus}</p>
                  </div>
                </div>

                {result.upiUri && result.gate.paymentStatus !== "paid" && (
                  <div className="flex items-center gap-4 rounded-xl border border-primary/20 bg-primary/5 p-4">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/qr?text=${encodeURIComponent(result.upiUri)}`} alt="UPI Bill QR" className="size-24 rounded-lg border bg-white p-1" />
                    <div className="text-xs">
                      <p className="text-sm font-semibold">UPI Bill Payment QR</p>
                      <p className="text-muted-foreground">Scan to pay {inr(result.gate.billAmount)} to {result.companyUpiId}</p>
                    </div>
                  </div>
                )}

                {result.gate.verificationStatus === "verified" ? (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                    <CheckCircle2 className="size-5 shrink-0" />
                    <span>Gate pass verified {result.gate.verifiedAt ? `on ${fmt.datetime(result.gate.verifiedAt)}` : ""}.</span>
                  </div>
                ) : (
                  can("gate.manage") && (
                    <Button size="lg" className="w-full" disabled={verifying} onClick={() => void handleVerify()}>
                      <CheckCircle2 className="size-4" />
                      {verifying ? "Verifying…" : "Click to Verify Gate Pass"}
                    </Button>
                  )
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
