"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Bell, CheckCheck, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useApi, refreshApi } from "@/hooks/use-api";
import { apiSend } from "@/lib/api";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type Notification = {
  id: number;
  title: string;
  message: string;
  type: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
};

function timeAgo(value: string): string {
  const diff = Date.now() - new Date(value).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(value));
}

const TYPE_STYLES: Record<string, { icon: React.ElementType; className: string }> = {
  info: { icon: Info, className: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300" },
  success: { icon: CheckCircle2, className: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300" },
  warning: { icon: TriangleAlert, className: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300" },
  error: { icon: AlertCircle, className: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" },
};

export function Notifications() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const { data, mutate } = useApi<{ rows: Notification[]; unread: number }>("/api/notifications", { refreshInterval: 60000 });
  const rows = data?.rows ?? [];
  const unread = data?.unread ?? 0;

  async function markAll() {
    setBusy(true);
    try {
      await apiSend("/api/notifications/read", "POST", {});
      await mutate();
      await refreshApi("/api/notifications");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update notifications");
    } finally {
      setBusy(false);
    }
  }

  async function openItem(n: Notification) {
    try {
      if (!n.isRead) {
        await apiSend("/api/notifications/read", "POST", { id: n.id });
        await mutate();
      }
    } catch {
      // Navigation should still work even if the read marker fails.
    }
    setOpen(false);
    if (n.link) router.push(n.link);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
          <Bell className="size-[18px]" />
          {unread > 0 && (
            <span className="absolute right-1 top-1 flex min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-4 text-white ring-2 ring-background">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Notifications</p>
            <p className="text-[11px] text-muted-foreground">{unread > 0 ? `${unread} unread update${unread === 1 ? "" : "s"}` : "You are all caught up"}</p>
          </div>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={markAll} disabled={busy || unread === 0}>
            <CheckCheck className="size-3.5" /> Mark all read
          </Button>
        </div>
        <div className="max-h-[400px] overflow-y-auto p-1.5">
          {rows.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-2xl bg-muted text-muted-foreground"><Bell className="size-4" /></div>
              <p className="text-sm font-medium">No notifications yet</p>
              <p className="mt-1 text-xs text-muted-foreground">Operational alerts and updates will appear here.</p>
            </div>
          ) : (
            rows.slice(0, 15).map((n) => {
              const style = TYPE_STYLES[n.type] ?? TYPE_STYLES.info;
              const Icon = style.icon;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => openItem(n)}
                  className={cn("group flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-muted/70", !n.isRead && "bg-primary/[0.035]")}
                >
                  <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg", style.className)}><Icon className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className={cn("text-[13px] leading-snug", n.isRead ? "font-medium text-foreground/85" : "font-semibold text-foreground")}>{n.title}</span>
                      {!n.isRead && <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">{n.message}</span>
                    <span className="mt-1 block text-[10px] font-medium text-muted-foreground/80">{timeAgo(n.createdAt)}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
