"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Boxes, FileText, Loader2, ReceiptText, ScrollText, Search, Truck, Users } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useApi } from "@/hooks/use-api";
import { cn } from "@/lib/utils";

type SearchItem = { id: number; title: string; subtitle: string; href: string };
type SearchGroup = { label: string; items: SearchItem[] };
type SearchResponse = { query: string; groups: SearchGroup[] };

const ICONS: Record<string, React.ElementType> = {
  Farmers: Users, Bonds: ScrollText, Packets: Boxes, Invoices: FileText, "Gate passes": Truck, Receipts: ReceiptText,
};

export function GlobalSearch() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [debounced, setDebounced] = React.useState("");

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 240);
    return () => clearTimeout(t);
  }, [query]);

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setDebounced("");
    }
  }, [open]);

  const { data, isLoading } = useApi<SearchResponse>(open && debounced.length >= 2 ? `/api/search?q=${encodeURIComponent(debounced)}` : null);
  const groups = data?.groups ?? [];

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex h-9 w-full max-w-md items-center gap-2.5 rounded-xl border border-border/80 bg-muted/40 px-3 text-left text-sm text-muted-foreground transition-colors hover:border-primary/30 hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 lg:w-80 xl:w-96"
      >
        <Search className="size-4 shrink-0 opacity-70" />
        <span className="flex-1 truncate">Search farmers, bonds, packets, trucks…</span>
        <kbd className="hidden items-center gap-0.5 rounded-md border border-border bg-card px-1.5 py-0.5 font-sans text-[10px] font-medium text-muted-foreground shadow-sm sm:inline-flex">Ctrl K</kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent hideClose className="top-[10%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0 sm:top-[12%]">
          <DialogTitle className="sr-only">Global search</DialogTitle>
          <div className="flex items-center gap-3 border-b border-border px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search farmer name, mobile, farmer ID, bond number, packet ID…"
              className="h-12 w-full bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground/70"
            />
            {isLoading && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
            <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline">ESC</kbd>
          </div>
          <div className="max-h-[55vh] overflow-y-auto p-2">
            {query.trim().length < 2 ? (
              <div className="px-4 py-10 text-center">
                <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground"><Search className="size-5" /></div>
                <p className="text-sm font-medium">Search across the entire cold storage</p>
                <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">Find a farmer by name, mobile, farmer ID or bond number. Search bonds, packets, invoices, gate passes and receipts.</p>
              </div>
            ) : !isLoading && groups.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-medium">No matches for “{debounced}”</p>
                <p className="mt-1 text-xs text-muted-foreground">Check the spelling or try a different number.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {groups.map((group) => {
                  const Icon = ICONS[group.label] ?? Search;
                  return (
                    <div key={group.label}>
                      <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{group.label}</p>
                      {group.items.map((item) => (
                        <button
                          key={`${group.label}-${item.id}`}
                          type="button"
                          onClick={() => go(item.href)}
                          className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted")}
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
                            <span className="block truncate text-xs text-muted-foreground">{item.subtitle}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-border bg-muted/30 px-4 py-2.5 text-[11px] text-muted-foreground">
            <span>Search farmers, bonds, packets and more</span>
            <span>Click a result to open</span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
