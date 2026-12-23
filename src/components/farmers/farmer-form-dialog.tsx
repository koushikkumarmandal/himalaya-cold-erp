"use client";

import * as React from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { farmerSchema } from "@/lib/validations";
import { apiSend } from "@/lib/api";
import { refreshApi } from "@/hooks/use-api";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Input, Textarea } from "@/components/ui/input";

export type FarmerRecord = {
  id: number; farmerCode: string; fullName: string; fatherName: string | null; mobile: string; altMobile: string | null;
  village: string | null; postOffice: string | null; policeStation: string | null; district: string | null; state: string | null;
  pinCode: string | null; address: string | null; photoUrl: string | null; idDocumentUrl: string | null; bankName: string | null;
  accountNumber: string | null; ifscCode: string | null; branchName: string | null; upiId: string | null;
  registrationDate: string; isActive: boolean;
};

const EMPTY = {
  fullName: "", fatherName: "", mobile: "", altMobile: "", village: "", postOffice: "", policeStation: "", district: "",
  state: "Himachal Pradesh", pinCode: "", address: "", bankName: "", accountNumber: "", ifscCode: "", branchName: "", upiId: "",
};

export function FarmerFormDialog({ open, onOpenChange, farmer, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; farmer?: FarmerRecord | null; onSaved?: (f: FarmerRecord) => void }) {
  const [err, setErr] = React.useState<string | null>(null);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<Record<string, any>>({
    resolver: zodResolver(farmerSchema) as unknown as Resolver<Record<string, any>>,
    defaultValues: EMPTY,
  });

  React.useEffect(() => {
    if (!open) return;
    setErr(null);
    if (farmer) {
      const v: Record<string, unknown> = { ...EMPTY };
      for (const k of Object.keys(EMPTY)) v[k] = (farmer as unknown as Record<string, unknown>)[k] ?? (EMPTY as Record<string, string>)[k];
      reset(v);
    } else {
      reset(EMPTY);
    }
  }, [open, farmer, reset]);

  const onSubmit = handleSubmit(async (values) => {
    setErr(null);
    try {
      const saved = await apiSend<FarmerRecord>(farmer ? `/api/farmers/${farmer.id}` : "/api/farmers", farmer ? "PATCH" : "POST", values);
      toast.success(farmer ? "Farmer details updated" : `Farmer ${saved.farmerCode} registered`);
      await refreshApi("/api/farmers", "/api/options?type=farmers", "/api/dashboard");
      onSaved?.(saved);
      onOpenChange(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not save the farmer";
      setErr(msg);
      toast.error(msg);
    }
  });

  const E = (k: string) => (errors[k]?.message as string | undefined);

  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title={farmer ? `Edit farmer · ${farmer.farmerCode}` : "Register new farmer"} description={farmer ? "Update contact, address or bank details." : "Create a farmer profile. A unique farmer ID is generated automatically."} onSubmit={onSubmit} loading={isSubmitting} submitLabel={farmer ? "Save changes" : "Register farmer"} wide error={err}>
      <FormSection title="Personal details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required error={E("fullName")}><Input placeholder="e.g. Ramesh Kumar" {...register("fullName")} /></Field>
          <Field label="Father's name" error={E("fatherName")}><Input placeholder="Father's full name" {...register("fatherName")} /></Field>
          <Field label="Mobile number" required error={E("mobile")} hint="10-digit Indian mobile number"><Input inputMode="numeric" maxLength={10} placeholder="98765 43210" {...register("mobile")} /></Field>
          <Field label="Alternate mobile" error={E("altMobile")}><Input inputMode="numeric" maxLength={10} placeholder="Optional" {...register("altMobile")} /></Field>
        </div>
      </FormSection>
      <FormSection title="Address">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Village" error={E("village")}><Input placeholder="Village name" {...register("village")} /></Field>
          <Field label="Post office" error={E("postOffice")}><Input placeholder="Post office" {...register("postOffice")} /></Field>
          <Field label="Police station" error={E("policeStation")}><Input placeholder="Police station" {...register("policeStation")} /></Field>
          <Field label="District" error={E("district")}><Input placeholder="District" {...register("district")} /></Field>
          <Field label="State" error={E("state")}><Input placeholder="State" {...register("state")} /></Field>
          <Field label="PIN code" error={E("pinCode")}><Input inputMode="numeric" maxLength={6} placeholder="6-digit PIN" {...register("pinCode")} /></Field>
        </div>
        <Field label="Full address" error={E("address")}><Textarea rows={2} placeholder="House, street, landmark" {...register("address")} /></Field>
      </FormSection>
      <FormSection title="Bank details (optional)" description="Used for farmer payouts and loan repayments.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Bank name" error={E("bankName")}><Input placeholder="Bank name" {...register("bankName")} /></Field>
          <Field label="Branch" error={E("branchName")}><Input placeholder="Branch name" {...register("branchName")} /></Field>
          <Field label="Account number" error={E("accountNumber")}><Input placeholder="Account number" {...register("accountNumber")} /></Field>
          <Field label="IFSC code" error={E("ifscCode")}><Input placeholder="e.g. SBIN0001234" {...register("ifscCode")} /></Field>
          <Field label="UPI ID" error={E("upiId")} className="sm:col-span-2"><Input placeholder="name@bank" {...register("upiId")} /></Field>
        </div>
      </FormSection>
    </FormDialog>
  );
}
