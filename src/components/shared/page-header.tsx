import * as React from "react";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  eyebrow?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">{eyebrow}</p>}
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const TONES = {
  blue: { bg: "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-blue-300", ring: "ring-brand-100 dark:ring-brand-500/20", bar: "bg-brand-600 dark:bg-blue-400" },
  green: { bg: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300", ring: "ring-emerald-100 dark:ring-emerald-500/20", bar: "bg-emerald-600 dark:bg-emerald-400" },
  amber: { bg: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300", ring: "ring-amber-100 dark:ring-amber-500/20", bar: "bg-amber-500 dark:bg-amber-400" },
  rose: { bg: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300", ring: "ring-rose-100 dark:ring-rose-500/20", bar: "bg-rose-500 dark:bg-rose-400" },
  violet: { bg: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300", ring: "ring-violet-100 dark:ring-violet-500/20", bar: "bg-violet-500 dark:bg-violet-400" },
  slate: { bg: "bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300", ring: "ring-slate-100 dark:ring-slate-500/20", bar: "bg-slate-500 dark:bg-slate-400" },
} as const;

export type StatTone = keyof typeof TONES;

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "blue",
  progress,
  className,
  footer,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: StatTone;
  progress?: number;
  className?: string;
  footer?: React.ReactNode;
}) {
  const t = TONES[tone];
  return (
    <div className={cn("group relative overflow-hidden rounded-2xl border border-border/80 bg-card p-5 shadow-soft transition-shadow hover:shadow-card", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
          <div className="mt-2 truncate text-[21px] font-semibold leading-7 tracking-tight text-foreground tabular-nums">{value}</div>
        </div>
        {icon && <div className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 [&_svg]:size-[18px]", t.bg, t.ring)}>{icon}</div>}
      </div>
      {progress !== undefined && (
        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full transition-all duration-700", t.bar)} style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
        </div>
      )}
      {hint && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      {footer}
    </div>
  );
}
