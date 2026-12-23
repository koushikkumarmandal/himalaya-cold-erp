"use client";

import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { CalendarRange, FileDown, FileSpreadsheet, FileText, Filter, RefreshCw } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useCan } from "@/components/layout/user-context";
import { useSeasonOptions } from "@/hooks/use-options";
import { reportValue } from "@/lib/api";
import { fmt } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState, PageSkeleton } from "@/components/shared/form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";

type ReportDef = { type: string; title: string; description: string; group: string; usesDates: boolean; usesSeason: boolean };
type ReportColumn = { key: string; label: string; format?: string; align?: "left" | "right" | "center" };
type ReportResult = {
  type: string; title: string; description: string; generatedAt: string; filters: { from: string | null; to: string | null; seasonId: number | null };
  columns: ReportColumn[]; rows: Record<string, unknown>[]; summary: { label: string; value: number | string; format?: string }[]; truncated?: boolean;
};

export default function ReportsPage() {
  const can = useCan();
  const { data: defs, error: defsError } = useApi<ReportDef[]>("/api/reports/definitions");
  const { data: seasons } = useSeasonOptions();
  const [type, setType] = React.useState("farmer");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [seasonId, setSeasonId] = React.useState("");
  const selected = defs?.find((d) => d.type === type);

  const params = new URLSearchParams();
  params.set("type", type);
  if (from) params.set("dateFrom", from);
  if (to) params.set("dateTo", to);
  if (seasonId) params.set("seasonId", seasonId);
  const qs = params.toString();
  const { data: result, error, isLoading, isValidating, mutate } = useApi<ReportResult>(`/api/reports?${qs}`, { keepPreviousData: true });

  const groups = React.useMemo(() => {
    const map = new Map<string, ReportDef[]>();
    for (const d of defs ?? []) { if (!map.has(d.group)) map.set(d.group, []); map.get(d.group)!.push(d); }
    return Array.from(map.entries());
  }, [defs]);

  const columns = React.useMemo<ColumnDef<Record<string, unknown>, any>[]>(() => (result?.columns ?? []).map((c) => ({
    id: c.key,
    header: c.label,
    enableSorting: true,
    meta: { className: c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "" },
    cell: ({ row }) => <span className={cn("text-[13px]", c.format === "currency" || c.format === "number" || c.format === "kg" ? "tabular-nums" : "", c.align === "right" && "block text-right")}>{reportValue(row.original[c.key], c.format)}</span>,
  })), [result?.columns]);

  if (!defs && !defsError) return <PageSkeleton />;
  if (defsError) return <div className="space-y-5"><PageHeader eyebrow="Finance" title="Reports & analytics" description="Generate operational and financial reports." /><ErrorState message="Could not load report definitions. Check that you have permission to view reports." /></div>;

  const exportBase = `/api/reports/export?${qs}`;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Finance" title="Reports & analytics" description="Fifteen operational and financial reports. View live on screen, then export to Excel or PDF." actions={
        <>
          <Button variant="outline" size="sm" onClick={() => void mutate()} disabled={isValidating}><RefreshCw className={isValidating ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh</Button>
          {can("reports.export") && <>
            <Button variant="outline" size="sm" asChild><a href={`${exportBase}&format=xlsx`} target="_blank" rel="noreferrer"><FileSpreadsheet /> Export Excel</a></Button>
            <Button size="sm" asChild><a href={`${exportBase}&format=pdf`} target="_blank" rel="noreferrer"><FileText /> Export PDF</a></Button>
          </>}
        </>
      } />

      <div className="grid gap-4 xl:grid-cols-[280px_1fr]">
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <CardHeader className="border-b border-border/70 bg-muted/20 py-3"><CardTitle className="text-[13px] uppercase tracking-wider text-muted-foreground">Report library</CardTitle></CardHeader>
            <CardContent className="p-2 xl:max-h-[560px] xl:overflow-y-auto">
              <div className="mb-2 xl:hidden"><SelectNative value={type} onChange={(e) => setType(e.target.value)} aria-label="Select report">{groups.map(([g, items]) => <optgroup key={g} label={g}>{items.map((d) => <option key={d.type} value={d.type}>{d.title}</option>)}</optgroup>)}</SelectNative></div>
              <div className="hidden space-y-4 xl:block">
                {groups.map(([g, items]) => (
                  <div key={g}>
                    <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{g}</p>
                    <div className="space-y-0.5">{items.map((d) => (
                      <button key={d.type} type="button" onClick={() => setType(d.type)} className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors", type === d.type ? "bg-primary/10 text-primary" : "text-foreground/80 hover:bg-muted")}>
                        <FileDown className={cn("size-3.5 shrink-0", type === d.type ? "text-primary" : "text-muted-foreground")} /> {d.title.replace(" report", "")}
                      </button>
                    ))}</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card>
            <CardContent className="p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                <div><p className="text-sm font-semibold">{selected?.title ?? "Report"}</p><p className="mt-0.5 text-xs text-muted-foreground">{selected?.description}</p></div>
                <div className="flex flex-wrap items-end gap-2">
                  {selected?.usesDates !== false && (
                    <>
                      <div><label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">From</label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[140px] text-xs" /></div>
                      <div><label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">To</label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[140px] text-xs" /></div>
                    </>
                  )}
                  {selected?.usesSeason && (
                    <div><label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Season</label><SelectNative value={seasonId} onChange={(e) => setSeasonId(e.target.value)} className="h-9 w-[150px]"><option value="">All seasons</option>{(seasons ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectNative></div>
                  )}
                  {(from || to || seasonId) && <Button variant="ghost" size="sm" className="h-9" onClick={() => { setFrom(""); setTo(""); setSeasonId(""); }}><Filter className="size-3.5" /> Clear filters</Button>}
                </div>
              </div>
            </CardContent>
          </Card>

          {error && !result ? <ErrorState message={error instanceof Error ? error.message : "Could not run this report."} onRetry={() => void mutate()} /> : result ? (
            <>
              {(result.summary?.length ?? 0) > 0 && (
                <div className={cn("grid gap-3 sm:grid-cols-2", (result.summary?.length ?? 0) > 4 ? "xl:grid-cols-5" : "xl:grid-cols-4")}>
                  {result.summary.map((s) => (
                    <div key={s.label} className="rounded-xl border border-border/80 bg-card px-4 py-3 shadow-soft">
                      <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{s.label}</p>
                      <p className="mt-1.5 truncate text-lg font-semibold tabular-nums text-foreground">{reportValue(s.value, s.format)}</p>
                    </div>
                  ))}
                </div>
              )}

              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
                  <div><p className="text-sm font-semibold">{result.title}</p><p className="text-[11px] text-muted-foreground">Generated {fmt.datetime(result.generatedAt)} · {fmt.num(result.rows.length)} row{result.rows.length === 1 ? "" : "s"}{result.truncated ? " (first 5,000 rows shown)" : ""}</p></div>
                  <div className="flex flex-wrap gap-1.5">
                    {result.filters.from && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[10px] font-medium text-muted-foreground"><CalendarRange className="size-3" /> From {fmt.date(result.filters.from)}</span>}
                    {result.filters.to && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[10px] font-medium text-muted-foreground"><CalendarRange className="size-3" /> To {fmt.date(result.filters.to)}</span>}
                  </div>
                </div>
                <DataTable
                  columns={columns} data={result.rows} loading={isLoading || (isValidating && !result.rows.length)} clientPageSize={15}
                  emptyTitle="No data for this report" emptyDescription="No records match the selected filters. Clear the filters or choose a wider date range."
                  toolbar={<p className="text-xs text-muted-foreground">Use column headers to sort the current view. Export for the full report with all rows.</p>}
                />
              </Card>
            </>
          ) : <PageSkeleton />}
        </div>
      </div>
    </div>
  );
}
