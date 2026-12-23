"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { CalendarCheck2, IndianRupee, Pencil, Plus, RefreshCw, Search, UserCheck, UsersRound, Wallet } from "lucide-react";
import { toast } from "sonner";
import { useApi, refreshApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useListQuery } from "@/hooks/use-list";
import { attendanceSchema, employeeSchema, labourRecordSchema, labourSchema, salarySchema } from "@/lib/validations";
import { apiSend, type ListResponse } from "@/lib/api";
import { toDateStr } from "@/lib/dates";
import { fmt } from "@/lib/format";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/form";
import { FormDialog } from "@/components/shared/form-dialog";
import { Field, FormSection } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

type EmployeeRow = { id: number; employeeCode: string; fullName: string; mobile: string | null; address: string | null; designation: string; department: string | null; salary: number; joinDate: string; isActive: boolean; todayAttendance: string | null; paidThisMonth: number };
type AttendanceRow = { employeeId: number; employeeCode: string; fullName: string; designation: string; department: string | null; status: string | null; notes: string | null; attendanceId: number | null };
type AttendanceRes = { date: string; rows: AttendanceRow[]; summary: { present: number; absent: number; halfDay: number; leave: number } };
type LabourRow = { id: number; labourCode: string; fullName: string; mobile: string | null; address: string | null; labourType: string; dailyWage: number; joinDate: string; isActive: boolean; pendingWages: number; totalPaid: number };
type LabourRecordRow = { id: number; labourId: number; labourCode: string; labourName: string; workDate: string; workType: string; wageAmount: number; amountPaid: number; paidAt: string | null; paymentMethod: string | null; remarks: string | null; referenceType: string | null; referenceId: number | null };
type LabourRecordList = ListResponse<LabourRecordRow> & { pendingAmount: number };

const empBlank = () => ({ fullName: "", mobile: "", address: "", designation: "", department: "Operations", salary: "15000", joinDate: toDateStr() });
const labBlank = () => ({ fullName: "", mobile: "", address: "", labourType: "general", dailyWage: "500", joinDate: toDateStr() });
const months = ["present", "absent", "half_day", "leave"];

function attBadge(status: string | null) {
  if (!status) return <span className="inline-flex rounded-full bg-muted px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">Not marked</span>;
  const map: Record<string, string> = { present: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300", absent: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300", half_day: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300", leave: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" };
  return <span className={cn("inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold capitalize", map[status] ?? "bg-muted text-muted-foreground")}>{status.replace("_", " ")}</span>;
}

export default function WorkforcePage() {
  const can = useCan();
  const manage = can("workforce.manage");
  const [tab, setTab] = React.useState("employees");
  const { data: empData, error: empErr, isLoading: empLoading, isValidating, mutate: mutateEmp } = useApi<{ rows: EmployeeRow[]; total: number }>("/api/employees");
  const [attDate, setAttDate] = React.useState(toDateStr());
  const attQ = useApi<AttendanceRes>(`/api/attendance?date=${attDate}`);
  const { data: labData, isLoading: labLoading, mutate: mutateLab } = useApi<{ rows: LabourRow[]; total: number }>("/api/labour");
  const [recPaid, setRecPaid] = React.useState("");
  const [recFrom, setRecFrom] = React.useState("");
  const [recTo, setRecTo] = React.useState("");
  const recList = useListQuery({ paid: recPaid || undefined, dateFrom: recFrom || undefined, dateTo: recTo || undefined }, 15);
  const recQ = useApi<LabourRecordList>(tab === "labour" ? `/api/labour/records?${recList.qs}` : null);
  const [empSearch, setEmpSearch] = React.useState("");
  const employees = empData?.rows ?? [];
  const filteredEmployees = React.useMemo(() => { const q = empSearch.trim().toLowerCase(); return q ? employees.filter((e) => `${e.fullName} ${e.employeeCode} ${e.designation} ${e.department ?? ""}`.toLowerCase().includes(q)) : employees; }, [employees, empSearch]);
  const labourers = labData?.rows ?? [];

  /* Dialog state */
  const [empOpen, setEmpOpen] = React.useState(false);
  const [empEdit, setEmpEdit] = React.useState<EmployeeRow | null>(null);
  const [empForm, setEmpForm] = React.useState(empBlank());
  const [empActive, setEmpActive] = React.useState(true);
  const [attOpen, setAttOpen] = React.useState(false);
  const [attTarget, setAttTarget] = React.useState<EmployeeRow | null>(null);
  const [attForm, setAttForm] = React.useState({ date: toDateStr(), status: "present", notes: "" });
  const [salOpen, setSalOpen] = React.useState(false);
  const [salTarget, setSalTarget] = React.useState<EmployeeRow | null>(null);
  const [salForm, setSalForm] = React.useState({ month: toDateStr().slice(0, 7), amount: "", paidOn: toDateStr(), method: "cash", notes: "" });
  const [labOpen, setLabOpen] = React.useState(false);
  const [labEdit, setLabEdit] = React.useState<LabourRow | null>(null);
  const [labForm, setLabForm] = React.useState(labBlank());
  const [labActive, setLabActive] = React.useState(true);
  const [recOpen, setRecOpen] = React.useState(false);
  const [recForm, setRecForm] = React.useState({ labourId: "", workDate: toDateStr(), workType: "loading", wageAmount: "", remarks: "" });
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [payingId, setPayingId] = React.useState<number | null>(null);

  function fail(e: unknown, fallback: string) { return e instanceof Error ? e.message : fallback; }
  async function reloadAll() { await refreshApi("/api/employees", "/api/attendance", "/api/labour", "/api/finance", "/api/dashboard"); await mutateEmp(); await attQ.mutate(); await mutateLab(); if (tab === "labour") await recQ.mutate(); }

  function openEmpNew() { setEmpEdit(null); setEmpForm(empBlank()); setEmpActive(true); setErr(null); setEmpOpen(true); }
  function openEmpEdit(e: EmployeeRow) { setEmpEdit(e); setEmpForm({ fullName: e.fullName, mobile: e.mobile ?? "", address: e.address ?? "", designation: e.designation, department: e.department ?? "", salary: String(e.salary), joinDate: e.joinDate }); setEmpActive(e.isActive); setErr(null); setEmpOpen(true); }
  async function saveEmp() {
    setErr(null);
    const parsed = employeeSchema.safeParse(empForm);
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the employee details"); return; }
    setBusy(true);
    try { await apiSend(empEdit ? `/api/employees/${empEdit.id}` : "/api/employees", empEdit ? "PATCH" : "POST", empEdit ? { ...parsed.data, isActive: empActive } : parsed.data); toast.success(empEdit ? "Employee updated" : "Employee added"); setEmpOpen(false); await reloadAll(); }
    catch (e) { const m = fail(e, "Could not save employee"); setErr(m); toast.error(m); } finally { setBusy(false); }
  }
  function openMark(e: EmployeeRow) { setAttTarget(e); setAttForm({ date: toDateStr(), status: (["present", "absent", "half_day", "leave"].includes(e.todayAttendance ?? "") ? e.todayAttendance : "present") as string, notes: "" }); setErr(null); setAttOpen(true); }
  async function saveAtt() {
    if (!attTarget) return; setErr(null);
    const parsed = attendanceSchema.safeParse(attForm);
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check attendance details"); return; }
    setBusy(true);
    try { await apiSend(`/api/employees/${attTarget.id}/attendance`, "POST", parsed.data); toast.success(`${attTarget.fullName} marked ${parsed.data.status.replace("_", " ")} for ${fmt.date(parsed.data.date)}`); setAttOpen(false); await reloadAll(); }
    catch (e) { const m = fail(e, "Could not mark attendance"); setErr(m); toast.error(m); } finally { setBusy(false); }
  }
  async function quickAtt(employeeId: number, status: string) {
    setPayingId(employeeId);
    try { await apiSend(`/api/employees/${employeeId}/attendance`, "POST", { date: attDate, status, notes: null }); toast.success("Attendance updated"); await reloadAll(); }
    catch (e) { toast.error(fail(e, "Could not mark attendance")); } finally { setPayingId(null); }
  }
  function openSalary(e: EmployeeRow) { setSalTarget(e); setSalForm({ month: toDateStr().slice(0, 7), amount: String(e.salary), paidOn: toDateStr(), method: "cash", notes: "" }); setErr(null); setSalOpen(true); }
  async function saveSalary() {
    if (!salTarget) return; setErr(null);
    const parsed = salarySchema.safeParse(salForm);
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check salary details"); return; }
    setBusy(true);
    try { await apiSend(`/api/employees/${salTarget.id}/salary`, "POST", parsed.data); toast.success(`Salary paid to ${salTarget.fullName}`, { description: "Expense voucher created automatically." }); setSalOpen(false); await reloadAll(); }
    catch (e) { const m = fail(e, "Could not pay salary"); setErr(m); toast.error(m); } finally { setBusy(false); }
  }

  function openLabNew() { setLabEdit(null); setLabForm(labBlank()); setLabActive(true); setErr(null); setLabOpen(true); }
  function openLabEdit(l: LabourRow) { setLabEdit(l); setLabForm({ fullName: l.fullName, mobile: l.mobile ?? "", address: l.address ?? "", labourType: l.labourType, dailyWage: String(l.dailyWage), joinDate: l.joinDate }); setLabActive(l.isActive); setErr(null); setLabOpen(true); }
  async function saveLab() {
    setErr(null);
    const parsed = labourSchema.safeParse(labForm);
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the labourer details"); return; }
    setBusy(true);
    try { await apiSend(labEdit ? `/api/labour/${labEdit.id}` : "/api/labour", labEdit ? "PATCH" : "POST", labEdit ? { ...parsed.data, isActive: labActive } : parsed.data); toast.success(labEdit ? "Labourer updated" : "Labourer registered"); setLabOpen(false); await reloadAll(); }
    catch (e) { const m = fail(e, "Could not save labourer"); setErr(m); toast.error(m); } finally { setBusy(false); }
  }
  function openRec() { const first = labourers.find((l) => l.isActive); setRecForm({ labourId: first ? String(first.id) : "", workDate: toDateStr(), workType: "loading", wageAmount: first ? String(first.dailyWage) : "", remarks: "" }); setErr(null); setRecOpen(true); }
  async function saveRec() {
    setErr(null);
    const parsed = labourRecordSchema.safeParse({ ...recForm, labourId: Number(recForm.labourId) });
    if (!parsed.success) { setErr(parsed.error.issues[0]?.message ?? "Check the work record"); return; }
    setBusy(true);
    try { await apiSend("/api/labour/records", "POST", parsed.data); toast.success("Work record added"); setRecOpen(false); await reloadAll(); }
    catch (e) { const m = fail(e, "Could not add work record"); setErr(m); toast.error(m); } finally { setBusy(false); }
  }
  async function payRec(r: LabourRecordRow) {
    setPayingId(r.id);
    try { await apiSend(`/api/labour/records/${r.id}/pay`, "POST", { method: "cash" }); toast.success(`Wage paid to ${r.labourName}`, { description: "Labour expense recorded automatically." }); await reloadAll(); }
    catch (e) { toast.error(fail(e, "Could not pay wage")); } finally { setPayingId(null); }
  }

  const empCols: ColumnDef<EmployeeRow, any>[] = [
    { id: "name", header: "Employee", cell: ({ row }) => <div><p className="font-semibold">{row.original.fullName}</p><p className="text-[11px] text-muted-foreground"><span className="font-mono">{row.original.employeeCode}</span> · {row.original.designation}</p></div> },
    { id: "contact", header: "Contact", cell: ({ row }) => <div><p className="text-[13px]">{row.original.mobile ?? "—"}</p><p className="text-[11px] text-muted-foreground">{row.original.address ?? ""}</p></div> },
    { id: "dept", header: "Department", cell: ({ row }) => <span className="text-[13px]">{row.original.department ?? "—"}</span> },
    { id: "salary", header: "Salary", cell: ({ row }) => <div><p className="font-medium tabular-nums">{fmt.inr(row.original.salary)}</p><p className="text-[11px] text-muted-foreground">Paid this month {fmt.inr(row.original.paidThisMonth)}</p></div>, meta: { className: "text-right" } },
    { id: "joined", header: "Joined", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{fmt.date(row.original.joinDate)}</span> },
    { id: "att", header: "Today", cell: ({ row }) => attBadge(row.original.todayAttendance) },
    { id: "status", header: "Status", cell: ({ row }) => <span className={cn("inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold", row.original.isActive ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>{row.original.isActive ? "Active" : "Inactive"}</span> },
    { id: "actions", header: "", enableSorting: false, cell: ({ row }) => manage ? (
      <div className="flex items-center justify-end gap-1">
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => openMark(row.original)} title="Mark attendance"><CalendarCheck2 className="size-3.5" /> Attendance</Button>
        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => openSalary(row.original)} disabled={!row.original.isActive} title="Pay salary"><IndianRupee className="size-3.5" /> Salary</Button>
        <Button variant="ghost" size="icon-sm" onClick={() => openEmpEdit(row.original)} title="Edit employee"><Pencil /></Button>
      </div>
    ) : null },
  ];

  const filteredLabour = React.useMemo(() => { const q = empSearch.trim().toLowerCase(); return q ? labourers.filter((l) => `${l.fullName} ${l.labourCode} ${l.labourType}`.toLowerCase().includes(q)) : labourers; }, [labourers, empSearch]);
  const labCols: ColumnDef<LabourRow, any>[] = [
    { id: "labour", header: "Labourer", cell: ({ row }) => <div><p className="font-semibold">{row.original.fullName}</p><p className="text-[11px] text-muted-foreground"><span className="font-mono">{row.original.labourCode}</span> · {fmt.title(row.original.labourType)}</p></div> },
    { id: "contact", header: "Contact", cell: ({ row }) => <div><p className="text-[13px]">{row.original.mobile ?? "—"}</p><p className="text-[11px] text-muted-foreground">{row.original.address ?? ""}</p></div> },
    { id: "wage", header: "Daily wage", cell: ({ row }) => <span className="font-medium tabular-nums">{fmt.inr(row.original.dailyWage)}</span>, meta: { className: "text-right" } },
    { id: "pending", header: "Pending wages", cell: ({ row }) => <span className={cn("font-semibold tabular-nums", Number(row.original.pendingWages) > 0 ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>{fmt.inr(row.original.pendingWages)}</span>, meta: { className: "text-right" } },
    { id: "paid", header: "Total paid", cell: ({ row }) => <span className="tabular-nums">{fmt.inr(row.original.totalPaid)}</span>, meta: { className: "text-right" } },
    { id: "joined", header: "Joined", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{fmt.date(row.original.joinDate)}</span> },
    { id: "status", header: "Status", cell: ({ row }) => <span className={cn("inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold", row.original.isActive ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>{row.original.isActive ? "Active" : "Inactive"}</span> },
    { id: "actions", header: "", enableSorting: false, cell: ({ row }) => manage ? <div className="flex justify-end"><Button variant="ghost" size="icon-sm" onClick={() => openLabEdit(row.original)} title="Edit labourer"><Pencil /></Button></div> : null },
  ];

  const attColumns: ColumnDef<AttendanceRow, any>[] = [
    { id: "emp", header: "Employee", cell: ({ row }) => <div><p className="font-semibold">{row.original.fullName}</p><p className="text-[11px] text-muted-foreground"><span className="font-mono">{row.original.employeeCode}</span> · {row.original.designation}</p></div> },
    { id: "dept", header: "Department", cell: ({ row }) => <span className="text-[13px]">{row.original.department ?? "—"}</span> },
    { id: "status", header: "Attendance", cell: ({ row }) => attBadge(row.original.status) },
    ...(manage ? [{ id: "mark", header: "Mark for selected date", enableSorting: false, cell: ({ row }: { row: { original: AttendanceRow } }) => (
      <div className="flex flex-wrap gap-1.5">{months.map((m) => (
        <button key={m} type="button" disabled={payingId === row.original.employeeId} onClick={() => void quickAtt(row.original.employeeId, m)} className={cn("rounded-md border px-2 py-1 text-[10px] font-semibold capitalize transition-colors disabled:opacity-50", row.original.status === m ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground")}>{m.replace("_", " ")}</button>
      ))}</div>
    ) }] as ColumnDef<AttendanceRow, any>[] : []),
  ];

  const recCols: ColumnDef<LabourRecordRow, any>[] = [
    { id: "date", header: "Work date", cell: ({ row }) => <span className="text-[12px] text-muted-foreground">{fmt.date(row.original.workDate)}</span> },
    { id: "labour", header: "Labourer", cell: ({ row }) => <div><p className="font-medium">{row.original.labourName}</p><p className="text-[11px] text-muted-foreground"><span className="font-mono">{row.original.labourCode}</span> · {fmt.title(row.original.workType)}</p></div> },
    { id: "wage", header: "Wage", cell: ({ row }) => <div className="text-right"><p className="font-semibold tabular-nums">{fmt.inr(row.original.wageAmount)}</p><p className="text-[11px] text-muted-foreground">Paid {fmt.inr(row.original.amountPaid)}</p></div>, meta: { className: "text-right" } },
    { id: "status", header: "Status", cell: ({ row }) => Number(row.original.amountPaid) >= Number(row.original.wageAmount) ? <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">Paid</span> : <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">Pending</span> },
    { id: "paid", header: "Payment", cell: ({ row }) => <span className="text-[11px] text-muted-foreground">{row.original.paidAt ? `${fmt.date(row.original.paidAt)} · ${fmt.title(row.original.paymentMethod ?? "cash")}` : "—"}</span> },
    { id: "action", header: "", enableSorting: false, cell: ({ row }) => manage && Number(row.original.amountPaid) < Number(row.original.wageAmount) ? <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={payingId === row.original.id} onClick={() => void payRec(row.original)}>{payingId === row.original.id ? "Paying…" : "Pay wage"}</Button> : null },
  ];

  const pendingWages = labourers.reduce((s, l) => s + Number(l.pendingWages), 0);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Administration" title="Workforce" description="Employees, daily attendance, monthly salaries, labourers and wage payments." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => { void reloadAll(); }} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {manage && tab === "employees" && <Button size="sm" onClick={openEmpNew}><Plus /> Add employee</Button>}
          {manage && tab === "labour" && <><Button variant="outline" size="sm" onClick={openRec}><Plus /> Add work record</Button><Button size="sm" onClick={openLabNew}><Plus /> Add labourer</Button></>}
        </>
      } />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList><TabsTrigger value="employees">Employees ({employees.length})</TabsTrigger><TabsTrigger value="attendance">Attendance</TabsTrigger><TabsTrigger value="labour">Labour & wages</TabsTrigger></TabsList>

        <TabsContent value="employees" className="mt-4 space-y-4">
          {empErr && !empData ? <ErrorState message={empErr instanceof Error ? empErr.message : "Could not load employees."} onRetry={() => void mutateEmp()} /> : (
            <Card className="overflow-hidden">
              <DataTable columns={empCols} data={filteredEmployees} loading={empLoading} clientPageSize={10} emptyTitle="No employees found" emptyDescription="Add your first employee to track attendance and salaries." emptyAction={manage ? <Button size="sm" onClick={openEmpNew}><Plus /> Add employee</Button> : undefined}
                toolbar={<div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={empSearch} onChange={(e) => setEmpSearch(e.target.value)} placeholder="Filter by name, code, designation…" className="h-9 pl-9" /></div>} />
            </Card>
          )}
        </TabsContent>

        <TabsContent value="attendance" className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Present" value={fmt.num(attQ.data?.summary.present ?? 0)} hint={`Attendance marked on ${fmt.date(attDate)}`} icon={<UserCheck />} tone="green" />
            <StatCard label="Absent" value={fmt.num(attQ.data?.summary.absent ?? 0)} hint="Employees absent on this date" icon={<UsersRound />} tone="rose" />
            <StatCard label="Half day" value={fmt.num(attQ.data?.summary.halfDay ?? 0)} hint="Part-day attendance" icon={<CalendarCheck2 />} tone="amber" />
            <StatCard label="On leave" value={fmt.num(attQ.data?.summary.leave ?? 0)} hint="Approved leave" icon={<CalendarCheck2 />} tone="blue" />
          </div>
          <Card className="p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><p className="text-sm font-semibold">Daily attendance register</p><p className="text-xs text-muted-foreground">Pick a date, then use the buttons in each row to mark attendance. Marking again updates the same day.</p></div>
              <div><label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Attendance date</label><Input type="date" value={attDate} onChange={(e) => setAttDate(e.target.value)} className="h-9 w-[160px]" /></div>
            </div>
          </Card>
          {attQ.error && !attQ.data ? <ErrorState message={attQ.error instanceof Error ? attQ.error.message : "Could not load attendance."} onRetry={() => void attQ.mutate()} /> : (
            <Card className="overflow-hidden">
              <DataTable columns={attColumns} data={attQ.data?.rows ?? []} loading={attQ.isLoading || (attQ.isValidating && !attQ.data)} clientPageSize={10} initialSorting={[]} emptyTitle="No active employees" emptyDescription="Add active employees to mark attendance." />
            </Card>
          )}
        </TabsContent>

        <TabsContent value="labour" className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Registered labourers" value={fmt.num(labourers.length)} hint={`${fmt.num(labourers.filter((l) => l.isActive).length)} active`} icon={<UsersRound />} tone="blue" />
            <StatCard label="Pending wages" value={fmt.inr(pendingWages)} hint="Unpaid work records across all labourers" icon={<Wallet />} tone={pendingWages > 0 ? "amber" : "green"} />
            <StatCard label="Total wages paid" value={fmt.inr(labourers.reduce((s, l) => s + Number(l.totalPaid), 0))} hint="All-time paid labour wages" icon={<IndianRupee />} tone="green" />
          </div>
          <Card className="overflow-hidden">
            <div className="border-b border-border/70 px-4 py-3"><p className="text-sm font-semibold">Labourers</p><p className="text-xs text-muted-foreground">Daily wage workers for loading, unloading and general work.</p></div>
            <DataTable columns={labCols} data={filteredLabour} loading={labLoading} clientPageSize={8} emptyTitle="No labourers registered" emptyDescription="Add labourers to record their work and wages." emptyAction={manage ? <Button size="sm" onClick={openLabNew}><Plus /> Add labourer</Button> : undefined}
              toolbar={<div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={empSearch} onChange={(e) => setEmpSearch(e.target.value)} placeholder="Filter labourers…" className="h-9 pl-9" /></div>} />
          </Card>
          <Card className="overflow-hidden">
            <DataTable columns={recCols} data={recQ.data?.rows ?? []} loading={recQ.isLoading || (recQ.isValidating && !recQ.data)} total={recQ.data?.total ?? 0} page={recList.page} pageSize={recList.pageSize} onPageChange={recList.setPage} onPageSizeChange={recList.setPageSize}
              emptyTitle={recPaid || recFrom || recTo ? "No work records match your filters" : "No labour work recorded yet"}
              emptyDescription="Add a work record with the wage amount, then pay the wage to post a labour expense."
              emptyAction={manage ? <Button size="sm" onClick={openRec}><Plus /> Add work record</Button> : undefined}
              toolbar={
                <>
                  <div><p className="text-sm font-semibold">Work & wage records</p><p className="text-xs text-muted-foreground">Pending amount in filter: <span className="font-semibold text-amber-600">{fmt.inr(recQ.data?.pendingAmount ?? 0)}</span></p></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SelectNative value={recPaid} onChange={(e) => setRecPaid(e.target.value)} className="h-9 w-[140px]" aria-label="Payment status filter"><option value="">All records</option><option value="pending">Pending only</option><option value="paid">Paid only</option></SelectNative>
                    <Input type="date" value={recFrom} onChange={(e) => setRecFrom(e.target.value)} className="h-9 w-[138px] text-xs" aria-label="From date" />
                    <span className="text-xs text-muted-foreground">to</span>
                    <Input type="date" value={recTo} onChange={(e) => setRecTo(e.target.value)} className="h-9 w-[138px] text-xs" aria-label="To date" />
                    {(recPaid || recFrom || recTo) && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={() => { setRecPaid(""); setRecFrom(""); setRecTo(""); }}>Clear</Button>}
                  </div>
                </>
              } />
          </Card>
        </TabsContent>
      </Tabs>

      {/* Employee add/edit */}
      <FormDialog open={empOpen} onOpenChange={(v) => !busy && setEmpOpen(v)} title={empEdit ? `Edit employee · ${empEdit.employeeCode}` : "Add employee"} description="Employee codes are generated automatically. Salaries are paid monthly and posted as administrative expenses." onSubmit={() => void saveEmp()} loading={busy} submitLabel={empEdit ? "Save changes" : "Add employee"} error={err}>
        <FormSection title="Employee details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" required><Input value={empForm.fullName} onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })} placeholder="Employee full name" /></Field>
            <Field label="Designation" required><Input value={empForm.designation} onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })} placeholder="e.g. Cold room operator" /></Field>
            <Field label="Department"><Input value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} placeholder="e.g. Operations" /></Field>
            <Field label="Monthly salary (₹)" required><Input type="number" min={0} step="0.01" value={empForm.salary} onChange={(e) => setEmpForm({ ...empForm, salary: e.target.value })} /></Field>
            <Field label="Mobile"><Input value={empForm.mobile} onChange={(e) => setEmpForm({ ...empForm, mobile: e.target.value })} inputMode="numeric" maxLength={10} placeholder="Optional" /></Field>
            <Field label="Joining date" required><Input type="date" value={empForm.joinDate} onChange={(e) => setEmpForm({ ...empForm, joinDate: e.target.value })} /></Field>
          </div>
          <Field label="Address"><Textarea rows={2} value={empForm.address} onChange={(e) => setEmpForm({ ...empForm, address: e.target.value })} placeholder="Optional" /></Field>
          {empEdit && <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={empActive} onChange={(e) => setEmpActive(e.target.checked)} className="size-4 rounded accent-brand-600" /><span>Employee is active</span></label>}
        </FormSection>
      </FormDialog>

      {/* Attendance dialog */}
      <FormDialog open={attOpen} onOpenChange={(v) => !busy && setAttOpen(v)} title={`Mark attendance · ${attTarget?.fullName ?? ""}`} description="Select the date and attendance status. Marking the same date again updates the existing entry." onSubmit={() => void saveAtt()} loading={busy} submitLabel="Save attendance" error={err}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date" required><Input type="date" value={attForm.date} onChange={(e) => setAttForm({ ...attForm, date: e.target.value })} /></Field>
          <Field label="Status" required><SelectNative value={attForm.status} onChange={(e) => setAttForm({ ...attForm, status: e.target.value })}><option value="present">Present</option><option value="absent">Absent</option><option value="half_day">Half day</option><option value="leave">Leave</option></SelectNative></Field>
        </div>
        <Field label="Notes"><Input value={attForm.notes} onChange={(e) => setAttForm({ ...attForm, notes: e.target.value })} placeholder="Optional note" /></Field>
      </FormDialog>

      {/* Salary dialog */}
      <FormDialog open={salOpen} onOpenChange={(v) => !busy && setSalOpen(v)} title={`Pay salary · ${salTarget?.fullName ?? ""}`} description="Salary can be paid once per month. An administrative expense voucher is created automatically." onSubmit={() => void saveSalary()} loading={busy} submitLabel="Pay salary" error={err}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Month" required hint="Format YYYY-MM"><Input type="month" value={salForm.month} onChange={(e) => setSalForm({ ...salForm, month: e.target.value })} /></Field>
          <Field label="Amount (₹)" required><Input type="number" min={1} step="0.01" value={salForm.amount} onChange={(e) => setSalForm({ ...salForm, amount: e.target.value })} /></Field>
          <Field label="Payment date" required><Input type="date" value={salForm.paidOn} onChange={(e) => setSalForm({ ...salForm, paidOn: e.target.value })} /></Field>
          <Field label="Payment method" required><SelectNative value={salForm.method} onChange={(e) => setSalForm({ ...salForm, method: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="cheque">Cheque</option><option value="other">Other</option></SelectNative></Field>
        </div>
        <Field label="Notes"><Input value={salForm.notes} onChange={(e) => setSalForm({ ...salForm, notes: e.target.value })} placeholder="Optional note" /></Field>
      </FormDialog>

      {/* Labour add/edit */}
      <FormDialog open={labOpen} onOpenChange={(v) => !busy && setLabOpen(v)} title={labEdit ? `Edit labourer · ${labEdit.labourCode}` : "Add labourer"} description="Labourers are daily wage workers. Labour codes are generated automatically." onSubmit={() => void saveLab()} loading={busy} submitLabel={labEdit ? "Save changes" : "Add labourer"} error={err}>
        <FormSection title="Labourer details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" required><Input value={labForm.fullName} onChange={(e) => setLabForm({ ...labForm, fullName: e.target.value })} /></Field>
            <Field label="Work type"><SelectNative value={labForm.labourType} onChange={(e) => setLabForm({ ...labForm, labourType: e.target.value })}><option value="general">General</option><option value="loading">Loading</option><option value="unloading">Unloading</option></SelectNative></Field>
            <Field label="Daily wage (₹)" required><Input type="number" min={0} step="0.01" value={labForm.dailyWage} onChange={(e) => setLabForm({ ...labForm, dailyWage: e.target.value })} /></Field>
            <Field label="Joining date" required><Input type="date" value={labForm.joinDate} onChange={(e) => setLabForm({ ...labForm, joinDate: e.target.value })} /></Field>
            <Field label="Mobile"><Input value={labForm.mobile} onChange={(e) => setLabForm({ ...labForm, mobile: e.target.value })} inputMode="numeric" maxLength={10} placeholder="Optional" /></Field>
            <Field label="Address"><Input value={labForm.address} onChange={(e) => setLabForm({ ...labForm, address: e.target.value })} placeholder="Optional" /></Field>
          </div>
          {labEdit && <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={labActive} onChange={(e) => setLabActive(e.target.checked)} className="size-4 rounded accent-brand-600" /><span>Labourer is active</span></label>}
        </FormSection>
      </FormDialog>

      {/* Work record dialog */}
      <FormDialog open={recOpen} onOpenChange={(v) => !busy && setRecOpen(v)} title="Add labour work record" description="Record a day or task of work. Payment can be made now or later from the work records list." onSubmit={() => void saveRec()} loading={busy} submitLabel="Add work record" error={err}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Labourer" required><SelectNative value={recForm.labourId} onChange={(e) => { const id = e.target.value; const l = labourers.find((x) => String(x.id) === id); setRecForm({ ...recForm, labourId: id, wageAmount: l ? String(l.dailyWage) : recForm.wageAmount }); }}><option value="">Select labourer</option>{labourers.filter((l) => l.isActive).map((l) => <option key={l.id} value={l.id}>{l.fullName} · {l.labourCode} · {fmt.title(l.labourType)}</option>)}</SelectNative></Field>
          <Field label="Work date" required><Input type="date" value={recForm.workDate} onChange={(e) => setRecForm({ ...recForm, workDate: e.target.value })} /></Field>
          <Field label="Work type" required><SelectNative value={recForm.workType} onChange={(e) => setRecForm({ ...recForm, workType: e.target.value })}><option value="loading">Loading</option><option value="unloading">Unloading</option><option value="general">General</option><option value="maintenance">Maintenance</option></SelectNative></Field>
          <Field label="Wage amount (₹)" required><Input type="number" min={1} step="0.01" value={recForm.wageAmount} onChange={(e) => setRecForm({ ...recForm, wageAmount: e.target.value })} /></Field>
        </div>
        <Field label="Remarks"><Input value={recForm.remarks} onChange={(e) => setRecForm({ ...recForm, remarks: e.target.value })} placeholder="Optional work details" /></Field>
      </FormDialog>
    </div>
  );
}
