"use client";

import Link from "next/link";
import {
  ArrowDownToLine, ArrowRight, ArrowUpFromLine, Boxes, CircleDollarSign, HandCoins, PackageCheck, RefreshCw, ScrollText, TrendingDown, TrendingUp,
  Truck, Users, Wallet, Warehouse, AlertTriangle, ChevronRight,
} from "lucide-react";
import type { DashboardData } from "@/server/queries/dashboard";
import { useApi } from "@/hooks/use-api";
import { useCan, useCurrentUser } from "@/components/layout/user-context";
import { PageHeader, StatCard } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CollectionTrendChart, DailyMovementChart, MonthlyFinanceChart, MonthlyMovementChart, ShedOccupancyChart } from "@/components/dashboard/charts";
import { compactInr, formatDate, formatDateTime, formatTime, inr, num } from "@/lib/dates";

function ViewAll({ href, label = "View all" }: { href: string; label?: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-xs font-medium text-primary transition-colors hover:text-brand-700">
      {label} <ArrowRight className="size-3.5" />
    </Link>
  );
}

function ChartCard({ title, description, badge, children }: { title: string; description: string; badge?: string; children: React.ReactNode }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-[15px]">{title}</CardTitle>
          <CardDescription className="mt-1 text-xs">{description}</CardDescription>
        </div>
        {badge && <span className="shrink-0 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{badge}</span>}
      </CardHeader>
      <CardContent className="pt-1">{children}</CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const user = useCurrentUser();
  const can = useCan();
  const { data, error, isLoading, isValidating, mutate } = useApi<DashboardData>("/api/dashboard", { refreshInterval: 30000 });

  if (isLoading && !data) return <PageSkeleton />;
  if (error && !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Operations overview" description="Live view of storage, movements, collections and dues." />
        <ErrorState message={error instanceof Error ? error.message : "Dashboard data is unavailable."} onRetry={() => void mutate()} />
      </div>
    );
  }
  if (!data) return null;

  const k = data.kpis;
  const c = data.charts;
  const t = data.tables;
  const todayLabel = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date());
  const firstName = user.name.split(" ")[0];
  const highSheds = c.shedOccupancy.filter((s) => s.pct >= 75);
  const netMonth = k.monthIncome - k.monthExpenses;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={todayLabel}
        title={`Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening"}, ${firstName}`}
        description="Live view of storage capacity, potato movements, collections, loans and business expenses."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}>
              <RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh
            </Button>
            {can("billing.manage") && (
              <Button variant="outline" size="sm" asChild><Link href="/billing?action=payment"><CircleDollarSign /> Record payment</Link></Button>
            )}
            {can("bonds.create") && (
              <Button size="sm" asChild><Link href="/bonds?new=1"><ScrollText /> New bond</Link></Button>
            )}
          </>
        }
      />

      {/* Hero KPI row */}
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#111f43] via-[#17347a] to-[#2150c4] p-5 text-white shadow-card xl:col-span-4">
          <div className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-white/10 blur-2xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-10 size-52 rounded-full bg-emerald-400/20 blur-3xl" />
          <div className="relative">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-blue-100/70">Total storage capacity</p>
                <p className="mt-2 text-4xl font-semibold tracking-tight tabular-nums">{k.occupancyPct}%<span className="ml-2 text-sm font-normal text-blue-100/70">occupied</span></p>
              </div>
              <span className="flex size-11 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15"><Warehouse className="size-5 text-blue-100" /></span>
            </div>
            <div className="mt-5 h-2.5 w-full overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-300 via-cyan-300 to-blue-200 transition-all duration-700" style={{ width: `${Math.min(100, k.occupancyPct)}%` }} />
            </div>
            <div className="mt-5 grid grid-cols-3 gap-3">
              <div><p className="text-[10px] font-medium uppercase tracking-wider text-blue-100/60">Occupied</p><p className="mt-1 text-lg font-semibold tabular-nums">{num(k.occupiedPackets)}</p><p className="text-[10px] text-blue-100/55">packets</p></div>
              <div><p className="text-[10px] font-medium uppercase tracking-wider text-blue-100/60">Remaining</p><p className="mt-1 text-lg font-semibold tabular-nums text-emerald-200">{num(k.remainingPackets)}</p><p className="text-[10px] text-blue-100/55">packets</p></div>
              <div><p className="text-[10px] font-medium uppercase tracking-wider text-blue-100/60">Capacity</p><p className="mt-1 text-lg font-semibold tabular-nums">{num(k.totalCapacityPackets)}</p><p className="text-[10px] text-blue-100/55">packets</p></div>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[11px] text-blue-100/70">
              <span>{num(k.occupiedKg)} kg in storage of {num(k.totalCapacityKg)} kg</span>
              <Link href="/sheds" className="inline-flex items-center gap-1 font-medium text-white hover:text-emerald-200">Shed view <ChevronRight className="size-3.5" /></Link>
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3 xl:col-span-8">
          <Card className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-medium uppercase tracking-wider text-muted-foreground">Today&apos;s movement</p>
              <span className="flex size-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700 ring-1 ring-blue-100 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-500/20"><Truck className="size-[18px]" /></span>
            </div>
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs text-muted-foreground"><span className="flex size-7 items-center justify-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"><ArrowDownToLine className="size-3.5" /></span>Loading</span>
                <span className="text-right"><span className="block text-lg font-semibold leading-tight tabular-nums">{num(k.todayLoadingPackets)} <span className="text-[11px] font-normal text-muted-foreground">pkts</span></span><span className="text-[10px] text-muted-foreground">{k.todayLoadingTrucks} truck{k.todayLoadingTrucks === 1 ? "" : "s"}</span></span>
              </div>
              <div className="h-px bg-border/70" />
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs text-muted-foreground"><span className="flex size-7 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"><ArrowUpFromLine className="size-3.5" /></span>Unloading</span>
                <span className="text-right"><span className="block text-lg font-semibold leading-tight tabular-nums">{num(k.todayUnloadingPackets)} <span className="text-[11px] font-normal text-muted-foreground">pkts</span></span><span className="text-[10px] text-muted-foreground">{k.todayUnloadingTrucks} truck{k.todayUnloadingTrucks === 1 ? "" : "s"}</span></span>
              </div>
            </div>
            <p className="mt-4 text-[11px] text-muted-foreground">{num(k.storedPackets)} packets currently stored in {k.totalSheds} sheds.</p>
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-medium uppercase tracking-wider text-muted-foreground">Collections & dues</p>
              <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/20"><CircleDollarSign className="size-[18px]" /></span>
            </div>
            <div className="mt-4 space-y-2">
              <div className="flex items-baseline justify-between"><span className="text-xs text-muted-foreground">Total collected</span><span className="text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{compactInr(k.totalCollected)}</span></div>
              <div className="flex items-baseline justify-between"><span className="text-xs text-muted-foreground">Total outstanding</span><span className="text-lg font-semibold tabular-nums text-amber-600 dark:text-amber-400">{compactInr(k.totalOutstanding)}</span></div>
            </div>
            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${k.totalCollected + k.totalOutstanding > 0 ? (k.totalCollected / (k.totalCollected + k.totalOutstanding)) * 100 : 0}%` }} />
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">Today: <span className="font-semibold text-foreground">{inr(k.todayCollected)}</span> · {k.outstandingInvoices} pending invoices</p>
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-medium uppercase tracking-wider text-muted-foreground">Farmer loan portfolio</p>
              <span className="flex size-9 items-center justify-center rounded-xl bg-violet-50 text-violet-700 ring-1 ring-violet-100 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/20"><HandCoins className="size-[18px]" /></span>
            </div>
            <div className="mt-4">
              <p className="text-2xl font-semibold tracking-tight tabular-nums">{compactInr(k.totalLoanOutstanding)}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">Outstanding across {k.activeLoans} active loan{k.activeLoans === 1 ? "" : "s"}</p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg bg-muted/50 px-2.5 py-2"><p className="text-muted-foreground">Principal</p><p className="mt-0.5 font-semibold tabular-nums text-foreground">{compactInr(k.loanPrincipalOutstanding)}</p></div>
                <div className="rounded-lg bg-muted/50 px-2.5 py-2"><p className="text-muted-foreground">Interest</p><p className="mt-0.5 font-semibold tabular-nums text-foreground">{compactInr(k.loanInterestOutstanding)}</p></div>
              </div>
            </div>
            <p className="mt-3 text-[11px] text-muted-foreground">{k.overdueLoans > 0 ? <span className="font-medium text-rose-600 dark:text-rose-400">{k.overdueLoans} loan{k.overdueLoans === 1 ? "" : "s"} overdue</span> : "No overdue loan accounts"}</p>
          </Card>
        </div>
      </div>

      {/* Secondary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Total farmers" value={num(k.totalFarmers)} hint="Active farmer accounts" icon={<Users />} tone="blue" />
        <StatCard label="Active bonds" value={num(k.activeBonds)} hint={`${k.pendingBonds} pending loading · ${k.totalBonds} total bonds`} icon={<ScrollText />} tone="green" />
        <StatCard label="Stored packets" value={num(k.storedPackets)} hint={`${num(k.occupiedKg)} kg in cold storage`} icon={<Boxes />} tone="violet" />
        <StatCard label="Released packets" value={num(k.releasedPackets)} hint="Lifetime dispatched packets" icon={<PackageCheck />} tone="blue" />
        <StatCard label="Trucks entered" value={num(k.totalTrucksEntered)} hint={`${num(k.totalTrucksExited)} exited · ${k.trucksInside} inside now`} icon={<Truck />} tone="amber" />
        <StatCard label="Business expenses" value={compactInr(k.totalExpenses)} hint={`${compactInr(k.monthExpenses)} this month`} icon={<Wallet />} tone="rose" />
      </div>

      {/* Charts */}
      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard title="Monthly loading & unloading" description="Packet movement across the last six months" badge="6 months">
          <MonthlyMovementChart data={c.monthlyMovement} />
        </ChartCard>
        <ChartCard title="Shed-wise occupancy" description="Live utilisation of each storage shed" badge="Live">
          <ShedOccupancyChart data={c.shedOccupancy} />
        </ChartCard>
        <ChartCard title="Daily packet movement" description="Inbound loading and outbound releases over 14 days" badge="14 days">
          <DailyMovementChart data={c.dailyMovement} />
        </ChartCard>
        <ChartCard title="Monthly income & expenses" description="Operating income against business expenses" badge="6 months">
          <MonthlyFinanceChart data={c.monthlyFinance} />
        </ChartCard>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div><CardTitle className="text-[15px]">Payment collection trends</CardTitle><CardDescription className="mt-1 text-xs">Amount billed against payments collected each month</CardDescription></div>
            <ViewAll href="/billing" />
          </CardHeader>
          <CardContent><CollectionTrendChart data={c.collectionTrend} /></CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-[15px]">Operational watchlist</CardTitle>
            <CardDescription className="text-xs">Items that need attention today</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {highSheds.length > 0 ? highSheds.map((s) => (
              <Link key={s.id} href="/sheds" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/70 bg-amber-50/60 px-3 py-2.5 transition-colors hover:bg-amber-50 dark:border-amber-900/40 dark:bg-amber-950/20 dark:hover:bg-amber-950/35">
                <span className="flex min-w-0 items-center gap-2.5"><AlertTriangle className="size-4 shrink-0 text-amber-600" /><span className="min-w-0"><span className="block truncate text-[13px] font-medium">Shed {s.code} at {s.pct}%</span><span className="block text-[11px] text-muted-foreground">{s.capacityPackets - s.occupiedPackets} packets free</span></span></span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            )) : (
              <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/60 px-3 py-2.5 text-[13px] text-emerald-800 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-300">All sheds have comfortable free capacity.</div>
            )}
            <Link href="/bonds?status=pending" className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2.5 transition-colors hover:bg-muted/60">
              <span className="flex items-center gap-2.5"><ScrollText className="size-4 text-primary" /><span className="text-[13px] font-medium">{k.pendingBonds} bond{k.pendingBonds === 1 ? "" : "s"} awaiting loading</span></span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
            <Link href="/billing" className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2.5 transition-colors hover:bg-muted/60">
              <span className="flex items-center gap-2.5"><CircleDollarSign className="size-4 text-amber-600" /><span className="text-[13px] font-medium">{k.outstandingInvoices} invoices with {compactInr(k.totalOutstanding)} due</span></span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
            <Link href="/loans?status=overdue" className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2.5 transition-colors hover:bg-muted/60">
              <span className="flex items-center gap-2.5"><HandCoins className="size-4 text-violet-600" /><span className="text-[13px] font-medium">{k.overdueLoans} overdue loan account{k.overdueLoans === 1 ? "" : "s"}</span></span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
            <div className="rounded-xl border border-border bg-card px-3 py-3">
              <div className="flex items-center justify-between text-xs"><span className="text-muted-foreground">This month (income − expenses)</span><span className={`inline-flex items-center gap-1 font-semibold tabular-nums ${netMonth >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{netMonth >= 0 ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}{compactInr(netMonth)}</span></div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">Income {compactInr(k.monthIncome)} · Expenses {compactInr(k.monthExpenses)}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tables */}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle className="text-[15px]">Recent bond registrations</CardTitle><CardDescription className="mt-1 text-xs">Latest potato storage bonds created</CardDescription></div><ViewAll href="/bonds" /></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-border/70 bg-muted/25 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-5 py-2.5">Bond</th><th className="px-3 py-2.5">Farmer</th><th className="px-3 py-2.5">Variety</th><th className="px-3 py-2.5 text-right">Packets</th><th className="px-5 py-2.5">Status</th></tr></thead>
              <tbody>
                {t.recentBonds.map((b) => (
                  <tr key={b.id} className="border-b border-border/50 last:border-0 hover:bg-muted/30">
                    <td className="px-5 py-3"><Link href={`/bonds/${b.id}`} className="font-semibold text-primary hover:underline">{b.bondNumber}</Link><p className="text-[11px] text-muted-foreground">{formatDate(b.depositDate)}</p></td>
                    <td className="px-3 py-3"><p className="font-medium">{b.farmerName}</p><p className="text-[11px] text-muted-foreground">{b.farmerCode}</p></td>
                    <td className="px-3 py-3 text-[13px]">{b.variety}</td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums">{num(b.packetCount)}</td>
                    <td className="px-5 py-3"><StatusBadge kind="bond" status={b.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle className="text-[15px]">Recent truck movements</CardTitle><CardDescription className="mt-1 text-xs">Latest gate entries and exits</CardDescription></div><ViewAll href="/gate" /></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-border/70 bg-muted/25 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-5 py-2.5">Gate pass</th><th className="px-3 py-2.5">Vehicle</th><th className="px-3 py-2.5">Purpose</th><th className="px-3 py-2.5">Time</th><th className="px-5 py-2.5">Status</th></tr></thead>
              <tbody>
                {t.recentGate.map((g) => (
                  <tr key={g.id} className="border-b border-border/50 last:border-0 hover:bg-muted/30">
                    <td className="px-5 py-3"><Link href={`/gate?q=${encodeURIComponent(g.gateNumber)}`} className="font-semibold text-primary hover:underline">{g.gateNumber}</Link></td>
                    <td className="px-3 py-3"><p className="font-medium">{g.vehicleNumber}</p><p className="text-[11px] text-muted-foreground">{g.driverName ?? "—"}</p></td>
                    <td className="px-3 py-3 capitalize text-[13px]">{g.purpose}</td>
                    <td className="px-3 py-3 text-[12px] text-muted-foreground">{formatTime(g.entryAt)}<p className="text-[10px]">{formatDate(g.entryAt)}</p></td>
                    <td className="px-5 py-3"><StatusBadge kind="gate" status={g.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle className="text-[15px]">Recent loading transactions</CardTitle><CardDescription className="mt-1 text-xs">Incoming potato trucks received into storage</CardDescription></div><ViewAll href="/loading" /></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-border/70 bg-muted/25 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-5 py-2.5">Loading</th><th className="px-3 py-2.5">Bond / Farmer</th><th className="px-3 py-2.5">Truck</th><th className="px-3 py-2.5">Location</th><th className="px-3 py-2.5 text-right">Packets</th><th className="px-5 py-2.5">Loaded</th></tr></thead>
              <tbody>
                {t.recentLoading.map((l) => (
                  <tr key={l.id} className="border-b border-border/50 last:border-0 hover:bg-muted/30">
                    <td className="px-5 py-3 font-semibold text-primary">{l.loadingNumber}</td>
                    <td className="px-3 py-3"><Link href={`/bonds/${l.bondNumber}`} className="hidden" /><p className="font-medium">{l.farmerName}</p><p className="text-[11px] text-muted-foreground">{l.bondNumber}</p></td>
                    <td className="px-3 py-3 text-[12px]">{l.vehicleNumber ?? "—"}</td>
                    <td className="px-3 py-3 text-[12px]">{l.shedCode ? `${l.shedCode}/${l.chamberCode}` : "—"}</td>
                    <td className="px-3 py-3 text-right"><span className="font-medium tabular-nums">{num(l.packetCount)}</span><p className="text-[10px] text-muted-foreground">{num(l.totalWeightKg)} kg</p></td>
                    <td className="px-5 py-3 text-[12px] text-muted-foreground">{formatDate(l.loadedAt)}<p className="text-[10px]">{formatTime(l.loadedAt)}</p></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle className="text-[15px]">Recent unloading transactions</CardTitle><CardDescription className="mt-1 text-xs">Latest potato releases dispatched from storage</CardDescription></div><ViewAll href="/unloading" /></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-border/70 bg-muted/25 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-5 py-2.5">Unloading</th><th className="px-3 py-2.5">Bond / Farmer</th><th className="px-3 py-2.5">Truck</th><th className="px-3 py-2.5">Type</th><th className="px-3 py-2.5 text-right">Packets</th><th className="px-5 py-2.5">Released</th></tr></thead>
              <tbody>
                {t.recentUnloading.map((u) => (
                  <tr key={u.id} className="border-b border-border/50 last:border-0 hover:bg-muted/30">
                    <td className="px-5 py-3 font-semibold text-primary">{u.unloadingNumber}</td>
                    <td className="px-3 py-3"><p className="font-medium">{u.farmerName}</p><p className="text-[11px] text-muted-foreground">{u.bondNumber}</p></td>
                    <td className="px-3 py-3 text-[12px]">{u.vehicleNumber ?? "—"}</td>
                    <td className="px-3 py-3"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${u.releaseType === "full" ? "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" : "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"}`}>{u.releaseType === "full" ? "Full" : "Partial"}</span></td>
                    <td className="px-3 py-3 text-right"><span className="font-medium tabular-nums">{num(u.packetCount)}</span><p className="text-[10px] text-muted-foreground">{num(u.totalWeightKg)} kg</p></td>
                    <td className="px-5 py-3 text-[12px] text-muted-foreground">{formatDate(u.releasedAt)}<p className="text-[10px]">{formatTime(u.releasedAt)}</p></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle className="text-[15px]">Pending payments</CardTitle><CardDescription className="mt-1 text-xs">Invoices with the highest outstanding balances</CardDescription></div><ViewAll href="/billing?status=pending" /></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-border/70 bg-muted/25 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-5 py-2.5">Invoice</th><th className="px-3 py-2.5">Farmer</th><th className="px-3 py-2.5">Bond</th><th className="px-3 py-2.5 text-right">Total</th><th className="px-3 py-2.5 text-right">Balance</th><th className="px-5 py-2.5">Due</th></tr></thead>
              <tbody>
                {t.pendingPayments.length === 0 ? <tr><td colSpan={6} className="px-5 py-10 text-center text-sm text-muted-foreground">No pending payments. All invoices are settled.</td></tr> : t.pendingPayments.map((p) => (
                  <tr key={p.id} className="border-b border-border/50 last:border-0 hover:bg-muted/30">
                    <td className="px-5 py-3"><Link href={`/billing?invoice=${p.id}`} className="font-semibold text-primary hover:underline">{p.invoiceNumber}</Link></td>
                    <td className="px-3 py-3"><p className="font-medium">{p.farmerName}</p><p className="text-[11px] text-muted-foreground">{p.farmerCode}</p></td>
                    <td className="px-3 py-3 text-[12px] text-muted-foreground">{p.bondNumber ?? "—"}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-[13px]">{inr(p.totalAmount)}</td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-amber-600 dark:text-amber-400">{inr(p.balanceAmount)}</td>
                    <td className="px-5 py-3 text-[12px] text-muted-foreground">{formatDate(p.dueDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle className="text-[15px]">Recent farmer registrations</CardTitle><CardDescription className="mt-1 text-xs">Newest farmers added to the cold storage</CardDescription></div><ViewAll href="/farmers" /></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-border/70 bg-muted/25 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-5 py-2.5">Farmer</th><th className="px-3 py-2.5">Farmer ID</th><th className="px-3 py-2.5">Mobile</th><th className="px-3 py-2.5">Village</th><th className="px-5 py-2.5">Registered</th></tr></thead>
              <tbody>
                {t.recentFarmers.map((f) => (
                  <tr key={f.id} className="border-b border-border/50 last:border-0 hover:bg-muted/30">
                    <td className="px-5 py-3"><Link href={`/farmers/${f.id}`} className="font-medium hover:text-primary hover:underline">{f.fullName}</Link><p className="text-[11px] text-muted-foreground">{f.district}</p></td>
                    <td className="px-3 py-3 font-mono text-[12px] text-muted-foreground">{f.farmerCode}</td>
                    <td className="px-3 py-3 text-[13px]">{f.mobile}</td>
                    <td className="px-3 py-3 text-[13px]">{f.village ?? "—"}</td>
                    <td className="px-5 py-3 text-[12px] text-muted-foreground">{formatDate(f.registrationDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <p className="text-center text-[11px] text-muted-foreground">Dashboard data is read live from the database. Last updated {formatDateTime(data.generatedAt)}.</p>
    </div>
  );
}
