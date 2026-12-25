"use client";

import * as React from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Info } from "lucide-react";
import { bondSchema } from "@/lib/validations";
import { apiSend } from "@/lib/api";
import { refreshApi } from "@/hooks/use-api";
import { numReg, optNumReg } from "@/hooks/use-list";
import { useChamberOptions, useLocationOptions, useSeasonOptions, useShedOptions } from "@/hooks/use-options";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { toDateStr, inr } from "@/lib/dates";

export type BondCreateResult = { bond: { id: number; bondNumber: string }; invoice?: { id: number } };

export function BondFormDialog({ open, onOpenChange, initialFarmerId, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; initialFarmerId?: number | null; onSaved?: (r: BondCreateResult) => void }) {
  const [err, setErr] = React.useState<string | null>(null);
  const { data: seasons } = useSeasonOptions();
  const { data: sheds } = useShedOptions();
  const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm<Record<string, any>>({
    resolver: zodResolver(bondSchema) as unknown as Resolver<Record<string, any>>,
    defaultValues: { farmerName: "", farmerMobile: "", seasonId: "", variety: "", depositDate: toDateStr(), packetCount: "", packetWeightKg: 50, storageRate: "", discount: 0, advanceAmount: 0, advanceMethod: "cash", shedId: "", chamberId: "", locationId: "", shelfLabel: "", vehicleNumber: "", remarks: "" },
  });

  const seasonId = watch("seasonId");
  const shedId = watch("shedId");
  const chamberId = watch("chamberId");
  const packetCount = Number(watch("packetCount") || 0);
  const storageRate = Number(watch("storageRate") || 0);
  const { data: chambersRaw } = useChamberOptions();
  const { data: locationsRaw } = useLocationOptions();
  const chambers = (chambersRaw ?? []).filter((c) => c.shedId === Number(shedId));
  const locations = (locationsRaw ?? []).filter((l) => l.chamberId === Number(chamberId));

  React.useEffect(() => {
    if (!open) return;
    setErr(null);
    const current = seasons?.find((s) => s.isCurrent) ?? seasons?.find((s) => s.status === "active") ?? seasons?.[0];
    reset({
      farmerId: initialFarmerId || undefined, farmerName: "", farmerMobile: "", seasonId: current?.id ?? "", variety: "", depositDate: toDateStr(), packetCount: "", packetWeightKg: 50,
      storageRate: current?.storageRatePerPacket ?? "", discount: 0, advanceAmount: 0, advanceMethod: "cash", shedId: "", chamberId: "", locationId: "", shelfLabel: "", vehicleNumber: "", remarks: "",
    });
  }, [open, initialFarmerId, seasons, reset]);

  React.useEffect(() => {
    if (!open || !seasonId) return;
    const s = seasons?.find((x) => x.id === Number(seasonId));
    if (s) setValue("storageRate", s.storageRatePerPacket);
  }, [seasonId, seasons, open, setValue]);

  const onSubmit = handleSubmit(async (values) => {
    setErr(null);
    try {
      const payload = { ...values, farmerId: initialFarmerId || null, seasonId: Number(values.seasonId), shedId: values.shedId || null, chamberId: values.chamberId || null, locationId: values.locationId || null };
      const res = await apiSend<BondCreateResult>("/api/bonds", "POST", payload);
      toast.success(`Bond ${res.bond.bondNumber} created`, { description: res.invoice ? "Invoice and deposit receipt are generated." : undefined });
      await refreshApi("/api/bonds", "/api/invoices", "/api/farmers", "/api/packets", "/api/dashboard", "/api/receipts");
      onSaved?.(res);
      onOpenChange(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not create the bond";
      setErr(msg); toast.error(msg);
    }
  });

  const E = (k: string) => errors[k]?.message as string | undefined;

  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title="Create potato bond" description="Register a farmer's potato deposit. Numbering, invoice and deposit receipt are generated automatically." onSubmit={onSubmit} loading={isSubmitting} submitLabel="Create bond" wide error={err}>
      <FormSection title="Bond, farmer & truck details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Farmer name" required error={E("farmerName")}>
            <Input placeholder="e.g. Ramesh Kumar" {...register("farmerName")} />
          </Field>
          <Field label="Farmer mobile (optional)" error={E("farmerMobile")}>
            <Input placeholder="10-digit mobile" {...register("farmerMobile")} />
          </Field>
          <Field label="Truck number" error={E("vehicleNumber")}>
            <Input placeholder="e.g. UP25AB1234" className="uppercase font-mono" {...register("vehicleNumber")} />
          </Field>
          <Field label="Room / Shelf number" error={E("shelfLabel")}>
            <Input placeholder="e.g. Room 2 / Shelf A-12" {...register("shelfLabel")} />
          </Field>
          <Field label="Season" required error={E("seasonId")}>
            <SelectNative {...register("seasonId", numReg)}><option value="">Select season</option>{(seasons ?? []).map((s) => <option key={s.id} value={s.id} disabled={s.status === "closed"}>{s.name}{s.status === "closed" ? " (closed)" : s.isCurrent ? " · current" : ""}</option>)}</SelectNative>
          </Field>
          <Field label="Potato variety" required error={E("variety")}><Input placeholder="e.g. Jyoti, Chipsona, Kufri" {...register("variety")} /></Field>
          <Field label="Deposit date" required error={E("depositDate")}><Input type="date" {...register("depositDate")} /></Field>
          <Field label="Packet quantity" required error={E("packetCount")} hint="Total bags/packets planned for this bond"><Input type="number" min={1} step={1} placeholder="e.g. 200" {...register("packetCount", numReg)} /></Field>
          <Field label="Weight per packet (kg)" required error={E("packetWeightKg")}><Input type="number" min={0.1} step="0.01" {...register("packetWeightKg", numReg)} /></Field>
          <Field label="Storage rate per packet (₹)" required error={E("storageRate")} hint="Defaults to the season rate"><Input type="number" min={0} step="0.01" {...register("storageRate", numReg)} /></Field>
          <Field label="Discount (₹)" error={E("discount")}><Input type="number" min={0} step="0.01" {...register("discount", numReg)} /></Field>
        </div>
        {packetCount > 0 && storageRate >= 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-primary/15 bg-primary/[0.04] px-3 py-2 text-xs text-muted-foreground"><Info className="size-3.5 shrink-0 text-primary" /> Estimated storage charges: <span className="font-semibold text-foreground">{inr(packetCount * storageRate)}</span> for {packetCount} packets at {inr(storageRate, 2)} per packet.</div>
        )}
      </FormSection>

      <FormSection title="Storage placement (optional)" description="Reserve a shed and chamber at bond creation. Loading can still choose a location later.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Shed" error={E("shedId")}>
            <SelectNative {...register("shedId", optNumReg)} onChange={(e) => { setValue("shedId", e.target.value); setValue("chamberId", ""); setValue("locationId", ""); }}>
              <option value="">Not allocated</option>{(sheds ?? []).map((s) => <option key={s.id} value={s.id}>Shed {s.code} · {s.name}</option>)}
            </SelectNative>
          </Field>
          <Field label="Chamber" error={E("chamberId")}>
            <SelectNative {...register("chamberId", optNumReg)} disabled={!shedId} onChange={(e) => { setValue("chamberId", e.target.value); setValue("locationId", ""); }}>
              <option value="">Not allocated</option>{chambers.map((c) => <option key={c.id} value={c.id}>Chamber {c.code} · {c.name}</option>)}
            </SelectNative>
          </Field>
          <Field label="Location" error={E("locationId")}>
            <SelectNative {...register("locationId", optNumReg)} disabled={!chamberId}>
              <option value="">Not allocated</option>{locations.map((l) => <option key={l.id} value={l.id}>Floor {l.floor} · Row {l.rowLabel}</option>)}
            </SelectNative>
          </Field>
          <Field label="Shelf / Rack" error={E("shelfLabel")}>
            <Input placeholder="e.g. Shelf A-12" {...register("shelfLabel")} />
          </Field>
          <Field label="Truck number" error={E("vehicleNumber")}>
            <Input placeholder="e.g. UP25AB1234" className="uppercase font-mono" {...register("vehicleNumber")} />
          </Field>
        </div>
      </FormSection>

      <FormSection title="Advance payment (optional)">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Advance amount (₹)" error={E("advanceAmount")}><Input type="number" min={0} step="0.01" {...register("advanceAmount", numReg)} /></Field>
          <Field label="Payment method" error={E("advanceMethod")}>
            <SelectNative {...register("advanceMethod")}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option><option value="other">Other</option></SelectNative>
          </Field>
        </div>
        <Field label="Storage terms & conditions" error={E("storageTerms")}><Textarea rows={2} placeholder="Leave blank to use default company storage terms" {...register("storageTerms")} /></Field>
        <Field label="Remarks" error={E("remarks")}><Textarea rows={2} placeholder="Any note about this deposit (optional)" {...register("remarks")} /></Field>
      </FormSection>
    </FormDialog>
  );
}
