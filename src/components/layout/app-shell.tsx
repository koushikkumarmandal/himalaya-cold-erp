"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Snowflake, X } from "lucide-react";
import { NAV_GROUPS, findNavItem, type NavGroup } from "@/components/layout/nav";
import { UserProvider, useCan, type SessionUser } from "@/components/layout/user-context";
import { GlobalSearch } from "@/components/layout/global-search";
import { Notifications } from "@/components/layout/notifications";
import { UserMenu } from "@/components/layout/user-menu";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function Brand() {
  return (
    <Link href="/dashboard" className="flex items-center gap-3">
      <span className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 via-brand-600 to-brand-800 shadow-lg shadow-brand-950/40 ring-1 ring-white/15">
        <Snowflake className="size-5 text-white" />
        <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-sidebar bg-emerald-400" />
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-bold leading-tight tracking-tight text-white">Himalaya</span>
        <span className="block text-[10px] font-medium uppercase tracking-[0.18em] text-sidebar-muted">Cold Storage ERP</span>
      </span>
    </Link>
  );
}

function SidebarNav({ groups, pathname, onNavigate }: { groups: { group: NavGroup; items: NavGroup["items"] }[]; pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4 no-scrollbar">
      {groups.map(({ group, items }) => (
        <div key={group.label}>
          <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-sidebar-muted/70">{group.label}</p>
          <div className="space-y-0.5">
            {items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={cn(
                    "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-all",
                    active ? "bg-sidebar-accent text-white shadow-sm" : "text-sidebar-muted hover:bg-white/[0.055] hover:text-white",
                  )}
                >
                  {active && <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-emerald-400" />}
                  <Icon className={cn("size-[17px] shrink-0 transition-colors", active ? "text-emerald-300" : "text-sidebar-muted/80 group-hover:text-white")} />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function Shell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const pathname = usePathname();
  const can = useCan();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const current = findNavItem(pathname);
  const groups = React.useMemo(
    () =>
      NAV_GROUPS.map((group) => ({ group, items: group.items.filter((item) => can(item.permission)) })).filter((g) => g.items.length > 0),
    [can],
  );

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const sidebarBody = (onNavigate?: () => void) => (
    <>
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/[0.06] px-5">
        <Brand />
        {onNavigate && (
          <button type="button" onClick={onNavigate} className="rounded-lg p-1.5 text-sidebar-muted hover:bg-white/10 hover:text-white" aria-label="Close navigation">
            <X className="size-5" />
          </button>
        )}
      </div>
      <SidebarNav groups={groups} pathname={pathname} onNavigate={onNavigate} />
      <div className="mx-3 mb-4 shrink-0 rounded-xl border border-white/[0.07] bg-white/[0.035] p-3.5">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-white">
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
          </span>
          {user.roleName} workspace
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-sidebar-muted">Role-based access, audit trail and financial controls are active.</p>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] flex-col overflow-hidden bg-sidebar text-sidebar-foreground lg:flex">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(circle_at_20%_0%,rgba(53,104,236,0.35),transparent_60%)]" />
        <div className="relative flex h-full flex-col">{sidebarBody()}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm animate-in fade-in-0" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[282px] max-w-[86vw] flex-col overflow-hidden bg-sidebar text-sidebar-foreground shadow-2xl duration-200 animate-in slide-in-from-left">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(circle_at_20%_0%,rgba(53,104,236,0.35),transparent_60%)]" />
            <div className="relative flex h-full flex-col">{sidebarBody(() => setMobileOpen(false))}</div>
          </aside>
        </div>
      )}

      <div className="flex min-h-screen flex-col lg:pl-[264px]">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border/70 bg-background/85 px-4 backdrop-blur-xl sm:gap-3 sm:px-6 lg:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu className="size-5" />
          </Button>
          <div className="hidden min-w-0 md:block lg:hidden xl:block">
            <p className="truncate text-sm font-semibold text-foreground">{current?.item.label ?? "Workspace"}</p>
            <p className="truncate text-[11px] text-muted-foreground">{current?.group.label ?? "Himalaya Cold Storage"}</p>
          </div>
          <div className="min-w-0 flex-1">
            <div className="mx-auto flex max-w-xl items-center md:justify-start xl:justify-center">
              <GlobalSearch />
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <ThemeToggle />
            <Notifications />
            <div className="mx-1 hidden h-6 w-px bg-border sm:block" />
            <UserMenu />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
          <div className="animate-fade-in">{children}</div>
        </main>
        <footer className="mx-auto flex w-full max-w-[1600px] flex-col items-center justify-between gap-1 px-4 pb-5 text-[11px] text-muted-foreground sm:flex-row sm:px-6 lg:px-8">
          <span>© {new Date().getFullYear()} Himalaya Cold Storage · Potato Cold Storage Management ERP</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-emerald-500" /> Secure session · Audit logging enabled</span>
        </footer>
      </div>
    </div>
  );
}

export function AppShell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  return (
    <UserProvider user={user}>
      <Shell user={user}>{children}</Shell>
    </UserProvider>
  );
}
