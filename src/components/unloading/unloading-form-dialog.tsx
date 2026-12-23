"use client";

import * as React from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Info } from "lucide-react";
import { unloadingSchema } from "@/lib/validations";
import { apiSend } from "@/lib/api";
import { useApi, refreshApi } from "@/hooks/use-api";
import { numReg } from "@/hooks/use-list";
import { useFarmerBondOptions, useFarmerOptions } from "@/hooks/use-options";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { inr } from "@/lib/dates";

export function UnloadingFormDialog({ open, onOpenChange, initialBondId, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; initialBondId?: number | null; onSaved?: (r: { record: { id: number; unloadingNumber: string }; bondStatus: string; remainingPackets: number }) => void }) {
  const [err, setErr] = React.useState<string | null>(null);
  const [farmerId, setFarmerId] = React.useState("");
  const { data: farmers } = useFarmerOptions();
  const { data: bondDetail } = useApi<{ bond: { id: number; farmerId: number; status: string }; farmer: { fullName: string } }>(open && initialBondId ? `/api/bonds/${initialBondId}` : null);
  const { data: bondOptions } = useFarmerBondOptions(farmerId);
  const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm<Record<string, any>>({
    resolver: zodResolver(unloadingSchema) as unknown as Resolver<Record<string, any>>,
    defaultValues: { bondId: "", packetCount: "", vehicleNumber: "", driverName: "", driverMobile: "", truckOwner: "", labourCharges: 0, transportCharges: 0, labourDetails: "", supervisor: "", releaseAuthorizedBy: "", paymentVerified: false, remarks: "", securityStaff: "" },
  });
  const bondId = watch("bondId");
  const usableBonds = (bondOptions ?? []).filter((b) => Number(b.remainingPackets) > 0);
  const selectedBond = usableBonds.find((b) => b.id === Number(bondId));

  React.useEffect(() => {
    if (!open) return;
    setErr(null);
    setFarmerId(bondDetail?.bond.farmerId ? String(bondDetail.bond.farmerId) : "");
    reset({ bondId: initialBondId ?? "", packetCount: "", vehicleNumber: "", driverName: "", driverMobile: "", truckOwner: "", labourCharges: 0, transportCharges: 0, labourDetails: "", supervisor: "", releaseAuthorizedBy: "", paymentVerified: false, remarks: "", securityStaff: "" });
  }, [open, initialBondId, bondDetail, reset]);

  React.useEffect(() => {
    if (selectedBond && Number(selectedBond.remainingPackets) > 0) setValue("packetCount", Number(selectedBond.remainingPackets));
  }, [bondId]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSubmit = handleSubmit(async (values) => {
    setErr(null);
    try {
      const res = await apiSend<{ record: { id: number; unloadingNumber: string }; bondStatus: string; remainingPackets: number }>("/api/unloading", "POST", { ...values, bondId: Number(values.bondId) });
      toast.success(`Release ${res.record.unloadingNumber} completed`, { description: `Bond is now ${res.bondStatus.replace(/_/g, " ")} with ${res.remainingPackets} packets in storage.` });
      await refreshApi("/api/unloading", "/api/bonds", "/api/packets", "/api/invoices", "/api/dashboard", "/api/sheds", "/api/gate", "/api/receipts");
      onSaved?.(res);
      onOpenChange(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not complete the release";
      setErr(msg); toast.error(msg);
    }
  });
  const E = (k: string) => errors[k]?.message as string | undefined;

  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title="Release potatoes from storage" description="Dispatch packets from a bond. Stock, packet ledger, bond status, invoice charges and gate pass update together." onSubmit={onSubmit} loading={isSubmitting} submitLabel="Confirm release" wide error={err}>
      <FormSection title="Bond & quantity">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Farmer" hint={initialBondId ? bondDetail?.farmer.fullName : undefined}>
            <SelectNative value={farmerId} disabled={Boolean(initialBondId)} onChange={(e) => { setFarmerId(e.target.value); setValue("bondId", ""); }}>
              <option value="">Select farmer</option>{(farmers ?? []).map((f) => <option key={f.id} value={f.id}>{f.name} · {f.code} · {f.mobile}</option>)}
            </SelectNative>
          </Field>
          <Field label="Bond" required error={E("bondId")} hint={selectedBond ? `${selectedBond.variety} · ${selectedBond.remainingPackets} packets available · invoice balance ${inr(selectedBond.invoiceBalance ?? 0)}` : "Only bonds with stock in storage are listed"}>
            <SelectNative {...register("bondId", numReg)} disabled={!farmerId}>
              <option value="">Select bond</option>{usableBonds.map((b) => <option key={b.id} value={b.id}>{b.bondNumber} · {b.variety} · {b.remainingPackets} packets in storage</option>)}
            </SelectNative>
          </Field>
          <Field label="Packets to release" required error={E("packetCount")} hint={selectedBond ? `Up to ${selectedBond.remainingPackets} packets. Release all to close the bond.` : undefined}>
            <Input type="number" min={1} max={selectedBond?.remainingPackets ?? undefined} step={1} placeholder="e.g. 40" {...register("packetCount", numReg)} />
          </Field>
          <Field label="Release authorized by" required error={E("releaseAuthorizedBy")}><Input placeholder="Authorising staff name" {...register("releaseAuthorizedBy")} /></Field>
        </div>
        {selectedBond && <div className="flex items-start gap-2 rounded-lg border border-amber-200/70 bg-amber-50/60 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-300"><Info className="mt-0.5 size-3.5 shrink-0" /><span>Packets are released in loading order (oldest first). Confirming this release will set the bond to fully released if no stock remains.</span></div>}
      </FormSection>
      <FormSection title="Truck & transport">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Truck number" required error={E("vehicleNumber")}><Input placeholder="e.g. HP 12 A 3456" {...register("vehicleNumber")} className="uppercase" /></Field>
          <Field label="Truck owner" error={E("truckOwner")}><Input placeholder="Owner name (optional)" {...register("truckOwner")} /></Field>
          <Field label="Driver name" error={E("driverName")}><Input placeholder="Driver name (optional)" {...register("driverName")} /></Field>
          <Field label="Driver mobile" error={E("driverMobile")}><Input inputMode="numeric" maxLength={10} placeholder="Optional" {...register("driverMobile")} /></Field>
          <Field label="Unloading labour charges (₹)" error={E("labourCharges")}><Input type="number" min={0} step="0.01" {...register("labourCharges", numReg)} /></Field>
          <Field label="Transport charges (₹)" error={E("transportCharges")}><Input type="number" min={0} step="0.01" {...register("transportCharges", numReg)} /></Field>
          <Field label="Supervisor" error={E("supervisor")}><Input placeholder="Supervisor name (optional)" {...register("supervisor")} /></Field>
          <Field label="Security staff" error={E("securityStaff")}><Input placeholder="Gate security staff (optional)" {...register("securityStaff")} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Labour details" error={E("labourDetails")}><Input placeholder="e.g. 5 labourers, 2 hours" {...register("labourDetails")} /></Field>
          <Field label="Remarks" error={E("remarks")}><Textarea rows={2} placeholder="Optional release note" {...register("remarks")} /></Field>
        </div>
        <label className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 rounded border-border accent-brand-600" {...register("paymentVerified")} />
          <span><span className="block font-medium">Payment / settlement verified</span><span className="block text-xs text-muted-foreground">Confirm that outstanding dues or a settlement plan were checked before dispatch.</span></span>
        </label>
      </FormSection>
    </FormDialog>
  );
}
