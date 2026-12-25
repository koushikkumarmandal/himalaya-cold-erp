"use client";

import * as React from "react";
import { Building2, Database, Save, ShieldCheck, Snowflake } from "lucide-react";
import { toast } from "sonner";
import { useApi } from "@/hooks/use-api";
import { useCan, useCurrentUser } from "@/components/layout/user-context";
import { settingsSchema } from "@/lib/validations";
import { apiSend } from "@/lib/api";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { Field, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";

type Settings = {
  id: number; companyName: string; tagline: string | null; logoUrl: string | null; address: string; phone: string | null; email: string | null;
  gstin: string | null; pan: string | null; upiId: string | null; defaultTaxRate: number; bondTerms: string | null; updatedAt: string;
};

export default function SettingsPage() {
  const can = useCan();
  const user = useCurrentUser();
  const editable = can("settings.manage");
  const { data, error, isLoading, mutate } = useApi<Settings>("/api/settings");
  const [form, setForm] = React.useState({ companyName: "", tagline: "", logoUrl: "", address: "", phone: "", email: "", gstin: "", pan: "", upiId: "", defaultTaxRate: "0", bondTerms: "" });
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);

  React.useEffect(() => {
    if (!data || dirty) return;
    setForm({ companyName: data.companyName ?? "", tagline: data.tagline ?? "", logoUrl: data.logoUrl ?? "", address: data.address ?? "", phone: data.phone ?? "", email: data.email ?? "", gstin: data.gstin ?? "", pan: data.pan ?? "", upiId: data.upiId ?? "", defaultTaxRate: String(data.defaultTaxRate ?? 0), bondTerms: data.bondTerms ?? "" });
  }, [data, dirty]);

  function set<K extends keyof typeof form>(key: K, value: string) { setDirty(true); setForm((f) => ({ ...f, [key]: value })); }

  async function save() {
    setErr(null);
    const parsed = settingsSchema.safeParse(form);
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the settings"); return; }
    setBusy(true);
    try {
      await apiSend("/api/settings", "PATCH", parsed.data);
      toast.success("Company settings saved", { description: "New bonds, invoices and receipts use these details." });
      setDirty(false);
      await mutate();
    } catch (e) { const m = e instanceof Error ? e.message : "Could not save settings"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }

  if (isLoading && !data) return <PageSkeleton />;
  if (error && !data) return <div className="space-y-5"><PageHeader eyebrow="Administration" title="Settings" description="Company profile, billing defaults and system information." /><ErrorState message={error instanceof Error ? error.message : "Could not load settings."} onRetry={() => void mutate()} /></div>;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Administration" title="Settings" description="Company profile, billing defaults, bond terms and system information. These details appear on bonds, invoices, receipts and reports." actions={
        editable ? <Button size="sm" onClick={() => void save()} disabled={busy || !dirty}><Save /> {busy ? "Saving…" : dirty ? "Save changes" : "Saved"}</Button> : undefined
      } />

      {!editable && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-300">Your role can view settings but cannot change them. Contact an administrator for updates.</div>}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader><CardTitle className="flex items-center gap-2 text-[15px]"><Building2 className="size-4 text-primary" /> Company profile</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <FormSection title="Business identity">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Company name" required><Input value={form.companyName} disabled={!editable} onChange={(e) => set("companyName", e.target.value)} placeholder="e.g. Himalaya Cold Storage" /></Field>
                <Field label="Tagline"><Input value={form.tagline} disabled={!editable} onChange={(e) => set("tagline", e.target.value)} placeholder="e.g. Trusted potato storage since 1998" /></Field>
                <Field label="Phone"><Input value={form.phone} disabled={!editable} onChange={(e) => set("phone", e.target.value)} placeholder="Office phone number" /></Field>
                <Field label="Email"><Input type="email" value={form.email} disabled={!editable} onChange={(e) => set("email", e.target.value)} placeholder="Office email address" /></Field>
              </div>
              <Field label="Registered address" required><Textarea rows={3} value={form.address} disabled={!editable} onChange={(e) => set("address", e.target.value)} placeholder="Street, village, tehsil, district, state, PIN" /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="GSTIN" hint="Printed on invoices when provided"><Input value={form.gstin} disabled={!editable} onChange={(e) => set("gstin", e.target.value.toUpperCase())} placeholder="15-character GSTIN" className="font-mono uppercase" /></Field>
                <Field label="PAN"><Input value={form.pan} disabled={!editable} onChange={(e) => set("pan", e.target.value.toUpperCase())} placeholder="10-character PAN" className="font-mono uppercase" /></Field>
              </div>
              <Field label="Logo URL" hint="Optional public image URL used on printed documents"><Input value={form.logoUrl} disabled={!editable} onChange={(e) => set("logoUrl", e.target.value)} placeholder="https://…" /></Field>
            </FormSection>
            <FormSection title="Billing & bond defaults">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Company UPI ID" hint="Used to generate UPI payment QR codes on shed bills & gate passes"><Input value={form.upiId} disabled={!editable} onChange={(e) => set("upiId", e.target.value)} placeholder="e.g. himalayacold@upi" className="font-mono" /></Field>
                <Field label="Default tax rate (%)" required hint="Applied to new invoices where tax is enabled."><Input type="number" min={0} max={100} step="0.01" value={form.defaultTaxRate} disabled={!editable} onChange={(e) => set("defaultTaxRate", e.target.value)} /></Field>
              </div>
              <Field label="Bond terms and conditions"><Textarea rows={5} value={form.bondTerms} disabled={!editable} onChange={(e) => set("bondTerms", e.target.value)} placeholder="Terms printed on the back of potato storage bonds" /></Field>
            </FormSection>
            {err && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">{err}</p>}
            {editable && <div className="flex justify-end"><Button onClick={() => void save()} disabled={busy || !dirty}><Save /> {busy ? "Saving…" : dirty ? "Save changes" : "Saved"}</Button></div>}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-[15px]"><ShieldCheck className="size-4 text-emerald-600" /> Your session</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/20 p-3">
                <span className="flex size-10 items-center justify-center rounded-full bg-gradient-to-br from-brand-600 to-brand-800 text-xs font-bold text-white">{user.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}</span>
                <div className="min-w-0"><p className="truncate font-semibold">{user.name}</p><p className="truncate text-xs text-muted-foreground">{user.email}</p></div>
              </div>
              <div className="flex items-center justify-between text-xs"><span className="text-muted-foreground">Role</span><span className="font-semibold">{user.roleName}</span></div>
              <div className="flex items-center justify-between text-xs"><span className="text-muted-foreground">Permissions granted</span><span className="font-semibold">{user.permissions.length}</span></div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">Permissions are checked on the server for every request. Changes to your role apply on the next request.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-[15px]"><Database className="size-4 text-primary" /> Database</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-[13px] leading-relaxed text-muted-foreground">
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200/70 bg-emerald-50/60 p-3 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                <Snowflake className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                <div><p className="font-semibold text-emerald-800 dark:text-emerald-300">Local embedded PostgreSQL</p><p className="mt-0.5 text-xs">Data is stored locally in <span className="font-mono">.data/pglite</span> and persists across restarts. No cloud database account is needed.</p></div>
              </div>
              <p>For deployment, set the <span className="font-mono text-xs">DATABASE_URL</span> environment variable to a Neon PostgreSQL connection string and run <span className="font-mono text-xs">npm run db:migrate</span> before first start. The app switches to the cloud database automatically.</p>
              <p className="text-[11px]">Passwords use bcrypt hashing. Sign-in is rate limited. Every important business action is written to the audit log.</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
