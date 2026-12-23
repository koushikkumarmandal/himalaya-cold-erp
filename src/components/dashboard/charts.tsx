"use client";

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { compactInr, inr, num } from "@/lib/dates";

const BLUE = "#214dd4";
const GREEN = "#16a34a";
const AMBER = "#f59e0b";
const ROSE = "#e11d48";
const SLATE = "#64748b";
const GRID = "rgba(100,116,139,0.16)";
const AXIS = { fontSize: 11, fill: "#94a3b8" };

function TipBox({ active, payload, label, money }: { active?: boolean; payload?: { name?: string; value?: number | string; color?: string; dataKey?: string }[]; label?: string; money?: boolean }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-[150px] rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs shadow-xl">
      {label && <p className="mb-1.5 font-semibold text-foreground">{label}</p>}
      <div className="space-y-1">
        {payload.map((p) => (
          <div key={String(p.dataKey ?? p.name)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-full" style={{ background: p.color }} />
              {String(p.name).replace(/^\w/, (c) => c.toUpperCase())}
            </span>
            <span className="font-semibold tabular-nums text-foreground">{money ? inr(Number(p.value)) : num(Number(p.value))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MonthlyMovementChart({ data }: { data: { label: string; loading: number; unloading: number }[] }) {
  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
          <defs>
            <linearGradient id="gradLoad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={BLUE} stopOpacity={0.28} /><stop offset="100%" stopColor={BLUE} stopOpacity={0.02} /></linearGradient>
            <linearGradient id="gradUnload" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={GREEN} stopOpacity={0.24} /><stop offset="100%" stopColor={GREEN} stopOpacity={0.02} /></linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} dy={8} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={54} tickFormatter={(v) => num(v)} />
          <Tooltip content={<TipBox />} cursor={{ stroke: GRID }} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={(value) => <span className="text-muted-foreground">{value}</span>} />
          <Area type="monotone" dataKey="loading" name="Loaded packets" stroke={BLUE} strokeWidth={2.4} fill="url(#gradLoad)" dot={false} activeDot={{ r: 4 }} />
          <Area type="monotone" dataKey="unloading" name="Released packets" stroke={GREEN} strokeWidth={2.4} fill="url(#gradUnload)" dot={false} activeDot={{ r: 4 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function occColor(pct: number) {
  if (pct >= 90) return ROSE;
  if (pct >= 75) return AMBER;
  return GREEN;
}

export function ShedOccupancyChart({ data }: { data: { code: string; name: string; pct: number; occupiedPackets: number; capacityPackets: number }[] }) {
  return (
    <div>
      <div className="h-[196px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 36, left: 4, bottom: 0 }} barCategoryGap={14}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={GRID} />
            <XAxis type="number" domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}%`} />
            <YAxis type="category" dataKey="code" tick={{ fontSize: 12, fill: "#64748b", fontWeight: 600 }} tickLine={false} axisLine={false} width={30} />
            <Tooltip
              cursor={{ fill: "rgba(100,116,139,0.06)" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as { code: string; name: string; pct: number; occupiedPackets: number; capacityPackets: number };
                return (
                  <div className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs shadow-xl">
                    <p className="font-semibold text-foreground">{d.name}</p>
                    <p className="mt-1 text-muted-foreground">Occupancy <span className="font-semibold text-foreground">{d.pct}%</span></p>
                    <p className="text-muted-foreground">{num(d.occupiedPackets)} of {num(d.capacityPackets)} packets</p>
                  </div>
                );
              }}
            />
            <Bar dataKey="pct" radius={[0, 6, 6, 0]} barSize={16} background={{ fill: "rgba(100,116,139,0.10)", radius: 6 } as never} label={{ position: "right", formatter: (v: number) => `${v}%`, fontSize: 11, fill: "#64748b", fontWeight: 600 } as never}>
              {data.map((d) => <Cell key={d.code} fill={occColor(d.pct)} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald-600" /> Available (&lt; 75%)</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-amber-500" /> Near capacity (75–89%)</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-rose-500" /> Full (90%+)</span>
      </div>
    </div>
  );
}

export function DailyMovementChart({ data }: { data: { label: string; inbound: number; outbound: number }[] }) {
  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" dy={8} minTickGap={18} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={54} tickFormatter={(v) => num(v)} />
          <Tooltip content={<TipBox />} cursor={{ stroke: GRID }} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={(value) => <span className="text-muted-foreground">{value}</span>} />
          <Line type="monotone" dataKey="inbound" name="Inbound" stroke={BLUE} strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} />
          <Line type="monotone" dataKey="outbound" name="Outbound" stroke={AMBER} strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MonthlyFinanceChart({ data }: { data: { label: string; income: number; expenses: number }[] }) {
  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -4, bottom: 0 }} barGap={4}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} dy={8} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={58} tickFormatter={(v) => compactInr(v).replace("₹", "")} />
          <Tooltip content={<TipBox money />} cursor={{ fill: "rgba(100,116,139,0.06)" }} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={(value) => <span className="text-muted-foreground">{value}</span>} />
          <Bar dataKey="income" name="Income" fill={GREEN} radius={[5, 5, 0, 0]} barSize={14} />
          <Bar dataKey="expenses" name="Expenses" fill={ROSE} radius={[5, 5, 0, 0]} barSize={14} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CollectionTrendChart({ data }: { data: { label: string; collected: number; billed: number }[] }) {
  return (
    <div className="h-[250px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -2, bottom: 0 }}>
          <defs>
            <linearGradient id="gradCollected" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={BLUE} stopOpacity={0.28} /><stop offset="100%" stopColor={BLUE} stopOpacity={0.02} /></linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} dy={8} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={58} tickFormatter={(v) => compactInr(v).replace("₹", "")} />
          <Tooltip content={<TipBox money />} cursor={{ stroke: GRID }} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingTop: 8 }} formatter={(value) => <span className="text-muted-foreground">{value}</span>} />
          <Area type="monotone" dataKey="billed" name="Billed" stroke={SLATE} strokeWidth={2} strokeDasharray="5 4" fill="transparent" dot={false} />
          <Area type="monotone" dataKey="collected" name="Collected" stroke={BLUE} strokeWidth={2.4} fill="url(#gradCollected)" dot={false} activeDot={{ r: 4 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
