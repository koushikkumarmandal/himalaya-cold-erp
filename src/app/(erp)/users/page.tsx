"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { History, KeyRound, Pencil, Plus, RefreshCw, ShieldCheck, UserCog, Users } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery } from "@/hooks/use-list";
import { userCreateSchema, userUpdateSchema } from "@/lib/validations";
import { apiSend, type ListResponse } from "@/lib/api";
import { fmt } from "@/lib/format";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

type UserRow = { id: number; name: string; email: string; phone: string | null; isActive: boolean; lastLoginAt: string | null; createdAt: string; roleId: number | null; roleCode: string | null; roleName: string | null };
type RoleRow = { id: number; code: string; name: string; description: string | null; permissions: { roleId: number; code: string; module: string; action: string; description: string | null }[] };
type AuditRow = { id: number; action: string; module: string; entityId: number | null; description: string; metadata: unknown; userEmail: string | null; userName: string | null; createdAt: string };

const emptyUser = { name: "", email: "", phone: "", password: "", roleId: "", isActive: true };
const AUDIT_MODULES = ["bonds", "loading", "unloading", "gate", "farmers", "invoices", "payments", "loans", "employees", "labour", "labour_records", "seasons", "sheds", "chambers", "locations", "users", "settings", "expenses", "income"];

export default function UsersPage() {
  const can = useCan();
  const manage = can("users.manage");
  const [tab, setTab] = React.useState("users");
  const usersQ = useApi<UserRow[]>("/api/users");
  const rolesQ = useApi<RoleRow[]>("/api/roles");
  const [auditModule, setAuditModule] = React.useState("");
  const auditList = useListQuery({ module: auditModule || undefined }, 25);
  const auditQ = useApi<ListResponse<AuditRow> & { total: number }>(tab === "audit" && can("audit.view") ? `/api/audit?${auditList.qs}` : null);
  const users = usersQ.data ?? [];
  const roles = rolesQ.data ?? [];

  const [open, setOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<UserRow | null>(null);
  const [form, setForm] = React.useState(emptyUser);
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  function openNew() { setEditing(null); setForm({ ...emptyUser, roleId: roles[0] ? String(roles[0].id) : "" }); setErr(null); setOpen(true); }
  function openEdit(u: UserRow) { setEditing(u); setForm({ name: u.name, email: u.email, phone: u.phone ?? "", password: "", roleId: u.roleId ? String(u.roleId) : "", isActive: u.isActive }); setErr(null); setOpen(true); }

  async function submit() {
    setErr(null);
    setBusy(true);
    try {
      if (editing) {
        const parsed = userUpdateSchema.safeParse({ name: form.name, phone: form.phone, roleId: Number(form.roleId), isActive: form.isActive, password: form.password });
        if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the user details"); return; }
        await apiSend(`/api/users/${editing.id}`, "PATCH", parsed.data);
        toast.success(`User ${form.name} updated`);
      } else {
        const parsed = userCreateSchema.safeParse({ ...form, roleId: Number(form.roleId) });
        if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the user details"); return; }
        await apiSend("/api/users", "POST", parsed.data);
        toast.success(`User ${form.name} created`, { description: "They can sign in with the email and password you set." });
      }
      setOpen(false);
      await usersQ.mutate();
    } catch (e) { const m = e instanceof Error ? e.message : "Could not save user"; setErr(m); toast.error(m); } finally { setBusy(false); }
  }

  async function toggleActive(u: UserRow, isActive: boolean) {
    try { await apiSend(`/api/users/${u.id}`, "PATCH", { isActive }); toast.success(isActive ? `${u.name} activated` : `${u.name} deactivated`); await usersQ.mutate(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not update user"); }
  }

  const userCols: ColumnDef<UserRow, any>[] = [
    { id: "user", header: "User", cell: ({ row }) => <div className="flex items-center gap-3"><span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">{row.original.name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase()}</span><div><p className="font-semibold">{row.original.name}</p><p className="text-[11px] text-muted-foreground">{row.original.email}</p></div></div> },
    { id: "role", header: "Role", cell: ({ row }) => <span className="inline-flex rounded-full bg-primary/8 px-2.5 py-1 text-[11px] font-semibold text-primary">{row.original.roleName ?? "No role"}</span> },
    { id: "phone", header: "Phone", cell: ({ row }) => <span className="text-[13px]">{row.original.phone ?? "—"}</span> },
    { id: "lastLogin", header: "Last sign-in", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{row.original.lastLoginAt ? fmt.datetime(row.original.lastLoginAt) : "Never signed in"}</span> },
    { id: "status", header: "Status", cell: ({ row }) => <span className={cn("inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold", row.original.isActive ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>{row.original.isActive ? "Active" : "Inactive"}</span> },
    { id: "actions", header: "", enableSorting: false, cell: ({ row }) => manage ? <div className="flex items-center justify-end gap-1"><Button variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={() => void toggleActive(row.original, !row.original.isActive)}>{row.original.isActive ? "Deactivate" : "Activate"}</Button><Button variant="ghost" size="icon-sm" title="Edit user" onClick={() => openEdit(row.original)}><Pencil /></Button></div> : null },
  ];

  const auditCols: ColumnDef<AuditRow, any>[] = [
    { id: "time", header: "Time", cell: ({ row }) => <div><p className="text-[12px]">{fmt.datetime(row.original.createdAt)}</p><p className="text-[10px] text-muted-foreground">#{row.original.id}</p></div> },
    { id: "user", header: "User", cell: ({ row }) => <div><p className="text-[13px] font-medium">{row.original.userName ?? "System"}</p><p className="text-[11px] text-muted-foreground">{row.original.userEmail ?? "—"}</p></div> },
    { id: "action", header: "Action", cell: ({ row }) => <span className="inline-flex rounded-full bg-muted px-2.5 py-1 text-[10px] font-semibold capitalize">{row.original.action.replace(/_/g, " ")}</span> },
    { id: "module", header: "Module", cell: ({ row }) => <span className="text-[12px] font-medium capitalize text-muted-foreground">{row.original.module.replace(/_/g, " ")}</span> },
    { id: "desc", header: "Description", cell: ({ row }) => <span className="text-[13px]">{row.original.description}</span> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Administration" title="Users & roles" description="Staff accounts, role-based permissions and the complete audit trail of business actions." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => { void usersQ.mutate(); void rolesQ.mutate(); if (tab === "audit") void auditQ.mutate(); }} disabled={usersQ.isValidating}><RefreshCw className={usersQ.isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {manage && <Button size="sm" onClick={openNew}><Plus /> Add user</Button>}
        </>
      } />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Staff accounts" value={fmt.num(users.length)} hint={`${fmt.num(users.filter((u) => u.isActive).length)} active · ${fmt.num(users.filter((u) => !u.isActive).length)} inactive`} icon={<Users />} tone="blue" />
        <StatCard label="Roles" value={fmt.num(roles.length)} hint="Role-based access control on every API request" icon={<ShieldCheck />} tone="green" />
        <StatCard label="Signed in recently" value={fmt.num(users.filter((u) => u.lastLoginAt).length)} hint="Accounts with at least one successful sign-in" icon={<UserCog />} tone="violet" />
        <StatCard label="Security model" value="JWT + RBAC" hint="Fresh permission checks from database on each request" icon={<KeyRound />} tone="amber" />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList><TabsTrigger value="users">Users ({users.length})</TabsTrigger><TabsTrigger value="roles">Roles & permissions ({roles.length})</TabsTrigger>{can("audit.view") && <TabsTrigger value="audit">Audit log</TabsTrigger>}</TabsList>

        <TabsContent value="users" className="mt-4">
          {usersQ.error && !usersQ.data ? <ErrorState message="Could not load users." onRetry={() => void usersQ.mutate()} /> : (
            <Card className="overflow-hidden">
              <DataTable columns={userCols} data={users} loading={usersQ.isLoading} clientPageSize={10} emptyTitle="No users found" emptyDescription="Add a staff account and assign a role." emptyAction={manage ? <Button size="sm" onClick={openNew}><Plus /> Add user</Button> : undefined} />
            </Card>
          )}
        </TabsContent>

        <TabsContent value="roles" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {roles.map((r) => {
              const grouped = new Map<string, string[]>();
              for (const p of r.permissions) { if (!grouped.has(p.module)) grouped.set(p.module, []); grouped.get(p.module)!.push(p.action); }
              return (
                <Card key={r.id}>
                  <CardHeader className="flex-row items-start justify-between space-y-0 pb-3">
                    <div><CardTitle className="flex flex-wrap items-center gap-2 text-[15px]">{r.name} <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">{r.code}</span></CardTitle><p className="mt-1 text-xs text-muted-foreground">{r.description ?? "Role permissions"}</p></div>
                    <span className="shrink-0 rounded-full bg-primary/8 px-2.5 py-1 text-[10px] font-semibold text-primary">{r.permissions.length} permissions</span>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {Array.from(grouped.entries()).map(([mod, actions]) => (
                      <div key={mod} className="flex items-start justify-between gap-3 border-b border-border/50 pb-2 last:border-0 last:pb-0">
                        <span className="text-[12px] font-medium capitalize text-foreground">{mod.replace(/_/g, " ")}</span>
                        <div className="flex flex-wrap justify-end gap-1">{actions.sort().map((a) => <span key={a} className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium capitalize text-muted-foreground">{a.replace(/_/g, " ")}</span>)}</div>
                      </div>
                    ))}
                    {r.permissions.length === 0 && <p className="text-xs text-muted-foreground">No permissions assigned to this role.</p>}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {can("audit.view") && (
          <TabsContent value="audit" className="mt-4">
            {auditQ.error && !auditQ.data ? <ErrorState message={auditQ.error instanceof Error ? auditQ.error.message : "Could not load audit log."} onRetry={() => void auditQ.mutate()} /> : (
              <Card className="overflow-hidden">
                <DataTable
                  columns={auditCols} data={auditQ.data?.rows ?? []} loading={auditQ.isLoading || (auditQ.isValidating && !auditQ.data)} total={auditQ.data?.total ?? 0} page={auditList.page} pageSize={auditList.pageSize}
                  onPageChange={auditList.setPage} onPageSizeChange={auditList.setPageSize} emptyTitle="No audit entries" emptyDescription="Business actions such as bond creation, loading, payments and user changes are recorded here."
                  toolbar={
                    <>
                      <p className="flex items-center gap-2 text-sm font-semibold"><History className="size-4 text-muted-foreground" /> Business audit trail</p>
                      <div className="flex items-center gap-2">
                        <SelectNative value={auditModule} onChange={(e) => setAuditModule(e.target.value)} className="h-9 w-[170px]" aria-label="Filter audit by module"><option value="">All modules</option>{AUDIT_MODULES.map((m) => <option key={m} value={m}>{fmt.title(m)}</option>)}</SelectNative>
                        <span className="text-xs text-muted-foreground">{fmt.num(auditQ.data?.total ?? 0)} entries</span>
                      </div>
                    </>
                  }
                />
              </Card>
            )}
          </TabsContent>
        )}
      </Tabs>

      <FormDialog open={open} onOpenChange={(v) => !busy && setOpen(v)} title={editing ? `Edit user · ${editing.email}` : "Add staff user"} description={editing ? "Update name, role, phone number, active status or reset the password." : "Create a staff account. Share the email and password securely with the user."} onSubmit={() => void submit()} loading={busy} submitLabel={editing ? "Save changes" : "Create user"} error={err}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Anil Sharma" /></Field>
          <Field label="Email address" required><Input type="email" value={form.email} disabled={Boolean(editing)} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@himalayacold.in" /></Field>
          <Field label="Phone"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="numeric" maxLength={10} placeholder="Optional" /></Field>
          <Field label="Role" required><SelectNative value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}><option value="">Select role</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</SelectNative></Field>
          <Field label={editing ? "Reset password (optional)" : "Password"} required={!editing} hint="At least 8 characters. Leave blank to keep the current password when editing." className="sm:col-span-2"><Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={editing ? "Enter a new password only to reset it" : "Minimum 8 characters"} /></Field>
        </div>
        {editing && <label className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-sm"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="mt-0.5 size-4 rounded accent-brand-600" /><span><span className="block font-medium">Account is active</span><span className="block text-xs text-muted-foreground">Inactive users cannot sign in. The last active Super Admin cannot be deactivated.</span></span></label>}
      </FormDialog>
    </div>
  );
}
