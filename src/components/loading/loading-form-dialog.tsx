"use client";

import * as React from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Info } from "lucide-react";
import { loadingSchema } from "@/lib/validations";
import { apiSend } from "@/lib/api";
import { useApi, refreshApi } from "@/hooks/use-api";
import { numReg, optNumReg } from "@/hooks/use-list";
import { useChamberOptions, useFarmerBondOptions, useFarmerOptions, useLocationOptions, useShedOptions } from "@/hooks/use-options";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Input, SelectNative, Textarea } from "@/components/ui/input";

export function LoadingFormDialog({ open, onOpenChange, initialBondId, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; initialBondId?: number | null; onSaved?: (r: { record: { id: number; loadingNumber: string }; remainingPackets: number; invoice?: unknown }) => void }) {
  const [err, setErr] = React.useState<string | null>(null);
  const [farmerId, setFarmerId] = React.useState<string>("");
  const { data: farmers } = useFarmerOptions();
  const { data: sheds } = useShedOptions();
  const { data: bondDetail } = useApi<{ bond: { id: number; farmerId: number; bondNumber: string; status: string }; farmer: { fullName: string } }>(open && initialBondId ? `/api/bonds/${initialBondId}` : null);
  const { data: bondOptions } = useFarmerBondOptions(farmerId);
  const { data: chambersRaw } = useChamberOptions();
  const { data: locationsRaw } = useLocationOptions();

  const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm<Record<string, any>>({
    resolver: zodResolver(loadingSchema) as unknown as Resolver<Record<string, any>>,
    defaultValues: { bondId: "", packetCount: "", packetWeightKg: 50, shedId: "", chamberId: "", locationId: "", vehicleNumber: "", driverName: "", driverMobile: "", truckOwner: "", loadingCharges: 0, labourCharges: 0, labourDetails: "", supervisor: "", remarks: "", securityStaff: "" },
  });

  const bondId = watch("bondId");
  const shedId = watch("shedId");
  const chamberId = watch("chamberId");
  const packetWeightKg = watch("packetWeightKg");
  const chambers = (chambersRaw ?? []).filter((c) => c.shedId === Number(shedId));
  const locations = (locationsRaw ?? []).filter((l) => l.chamberId === Number(chamberId));
  const selectedBond = (bondOptions ?? []).find((b) => b.id === Number(bondId));
  const pendingToLoad = selectedBond ? Math.max(0, Number(selectedBond.packetCount) - Number(selectedBond.receivedPackets)) : 0;

  React.useEffect(() => {
    if (!open) return;
    setErr(null);
    const fid = bondDetail?.bond.farmerId ? String(bondDetail.bond.farmerId) : "";
    setFarmerId(fid);
    reset({
      bondId: initialBondId ? initialBondId : "", packetCount: "", packetWeightKg: bondDetail ? 50 : 50, shedId: "", chamberId: "", locationId: "", vehicleNumber: "", driverName: "", driverMobile: "", truckOwner: "",
      loadingCharges: 0, labourCharges: 0, labourDetails: "", supervisor: "", remarks: "", securityStaff: "",
    });
  }, [open, initialBondId, bondDetail, reset]);

  React.useEffect(() => {
    if (!bondId || !selectedBond) return;
    setValue("packetWeightKg", Number(selectedBond.packetWeightKg));
    setValue("shedId", selectedBond.shedId ? String(selectedBond.shedId) : "");
    setValue("chamberId", selectedBond.chamberId ? String(selectedBond.chamberId) : "");
    if (pendingToLoad > 0) setValue("packetCount", pendingToLoad);
  }, [bondId, bondOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSubmit = handleSubmit(async (values) => {
    setErr(null);
    try {
      const res = await apiSend<{ record: { id: number; loadingNumber: string }; remainingPackets: number }>("/api/loading", "POST", { ...values, bondId: Number(values.bondId), shedId: Number(values.shedId), chamberId: Number(values.chamberId), locationId: values.locationId || null });
      toast.success(`Loading ${res.record.loadingNumber} recorded`, { description: `${values.packetCount} packets stored. Bond now has ${res.remainingPackets} packets in storage.` });
      await refreshApi("/api/loading", "/api/bonds", "/api/packets", "/api/invoices", "/api/dashboard", "/api/sheds", "/api/gate");
      onSaved?.(res);
      onOpenChange(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not record loading";
      setErr(msg); toast.error(msg);
    }
  });

  const E = (k: string) => errors[k]?.message as string | undefined;

  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title="Record potato loading" description="Receive a truck load into storage. Packets, bond balances, storage location and invoices update together." onSubmit={onSubmit} loading={isSubmitting} submitLabel="Record loading" wide error={err}>
      <FormSection title="Bond & quantity">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Farmer" error={!initialBondId ? "Select a farmer to choose a bond" : undefined} hint={initialBondId ? bondDetail?.farmer.fullName : undefined}>
            <SelectNative value={farmerId} disabled={Boolean(initialBondId)} onChange={(e) => { setFarmerId(e.target.value); setValue("bondId", ""); }}>
              <option value="">Select farmer</option>{(farmers ?? []).map((f) => <option key={f.id} value={f.id}>{f.name} · {f.code} · {f.mobile}</option>)}
            </SelectNative>
          </Field>
          <Field label="Bond" required error={E("bondId")} hint={selectedBond ? `${selectedBond.variety} · ${selectedBond.status.replace(/_/g, " ")} · ${pendingToLoad} packets pending to load` : "Select a farmer first"}>
            <SelectNative {...register("bondId", numReg)} disabled={!farmerId}>
              <option value="">Select bond</option>{(bondOptions ?? []).map((b) => <option key={b.id} value={b.id}>{b.bondNumber} · {b.variety} · {Math.max(0, Number(b.packetCount) - Number(b.receivedPackets))} pending</option>)}
            </SelectNative>
          </Field>
          <Field label="Packets in this load" required error={E("packetCount")} hint={selectedBond ? `Maximum ${pendingToLoad} packets can be loaded against this bond` : undefined}>
            <Input type="number" min={1} max={pendingToLoad || undefined} step={1} placeholder="e.g. 60" {...register("packetCount", numReg)} />
          </Field>
          <Field label="Weight per packet (kg)" required error={E("packetWeightKg")}><Input type="number" min={0.1} step="0.01" {...register("packetWeightKg", numReg)} /></Field>
        </div>
        {selectedBond && <div className="flex items-start gap-2 rounded-lg border border-primary/15 bg-primary/[0.04] px-3 py-2 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0 text-primary" /><span>Every packet is created with a unique packet code and QR code. Full packet records can be traced from the Packet Inventory page.</span></div>}
      </FormSection>

      <FormSection title="Storage location">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Shed" required error={E("shedId")}>
            <SelectNative {...register("shedId", numReg)} onChange={(e) => { setValue("shedId", e.target.value); setValue("chamberId", ""); setValue("locationId", ""); }}>
              <option value="">Select shed</option>{(sheds ?? []).map((s) => <option key={s.id} value={s.id}>Shed {s.code} · {s.name}</option>)}
            </SelectNative>
          </Field>
          <Field label="Chamber" required error={E("chamberId")}>
            <SelectNative {...register("chamberId", numReg)} disabled={!shedId} onChange={(e) => { setValue("chamberId", e.target.value); setValue("locationId", ""); }}>
              <option value="">Select chamber</option>{chambers.map((c) => <option key={c.id} value={c.id}>Chamber {c.code} · {c.name}</option>)}
            </SelectNative>
          </Field>
          <Field label="Location (optional)" error={E("locationId")}>
            <SelectNative {...register("locationId", optNumReg)} disabled={!chamberId}>
              <option value="">Auto / not specified</option>{locations.map((l) => <option key={l.id} value={l.id}>Floor {l.floor} · Row {l.rowLabel}</option>)}
            </SelectNative>
          </Field>
        </div>
      </FormSection>

      <FormSection title="Truck & labour">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Truck number" required error={E("vehicleNumber")}><Input placeholder="e.g. HP 12 A 3456" {...register("vehicleNumber")} className="uppercase" /></Field>
          <Field label="Truck owner" error={E("truckOwner")}><Input placeholder="Owner name (optional)" {...register("truckOwner")} /></Field>
          <Field label="Driver name" error={E("driverName")}><Input placeholder="Driver name (optional)" {...register("driverName")} /></Field>
          <Field label="Driver mobile" error={E("driverMobile")}><Input inputMode="numeric" maxLength={10} placeholder="Optional" {...register("driverMobile")} /></Field>
          <Field label="Loading charges (₹)" error={E("loadingCharges")}><Input type="number" min={0} step="0.01" {...register("loadingCharges", numReg)} /></Field>
          <Field label="Labour charges (₹)" error={E("labourCharges")}><Input type="number" min={0} step="0.01" {...register("labourCharges", numReg)} /></Field>
          <Field label="Supervisor" error={E("supervisor")}><Input placeholder="Supervisor name (optional)" {...register("supervisor")} /></Field>
          <Field label="Security staff" error={E("securityStaff")}><Input placeholder="Gate security staff (optional)" {...register("securityStaff")} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Labour details" error={E("labourDetails")}><Input placeholder="e.g. 6 labourers, 3 hours" {...register("labourDetails")} /></Field>
          <Field label="Remarks" error={E("remarks")}><Textarea rows={2} placeholder="Any loading note (optional)" {...register("remarks")} /></Field>
        </div>
      </FormSection>
    </FormDialog>
  );
}
