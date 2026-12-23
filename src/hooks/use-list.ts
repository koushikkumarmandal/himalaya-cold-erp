"use client";

import * as React from "react";

/** Shared state for server-paginated lists with a debounced search box. */
export function useListQuery(extra: Record<string, string | number | undefined> = {}, defaultPageSize = 20) {
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(defaultPageSize);
  const [q, setQ] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const extraKey = JSON.stringify(extra ?? {});

  React.useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q.trim());
      setPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [q]);

  React.useEffect(() => {
    setPage(1);
  }, [extraKey]);

  React.useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("q");
    if (p) {
      setQ(p);
      setDebouncedQ(p);
    }
  }, []);

  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  if (debouncedQ) params.set("q", debouncedQ);
  for (const [k, v] of Object.entries(extra ?? {})) {
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  }
  const qs = params.toString();
  return {
    page, setPage, pageSize,
    setPageSize: (n: number) => { setPageSize(n); setPage(1); },
    q, setQ, debouncedQ, qs,
    resetPage: () => setPage(1),
  };
}

/** Read a single query-string value once after mount (avoids useSearchParams prerender issues). */
export function useUrlParam(key: string): [string, React.Dispatch<React.SetStateAction<string>>] {
  const [value, setValue] = React.useState("");
  React.useEffect(() => {
    const p = new URLSearchParams(window.location.search).get(key);
    if (p) setValue(p);
  }, [key]);
  return [value, setValue];
}

export function useUrlFlag(key: string): boolean {
  const [flag, setFlag] = React.useState(false);
  React.useEffect(() => {
    setFlag(new URLSearchParams(window.location.search).get(key) === "1");
  }, [key]);
  return flag;
}

/** Number input register options: empty string becomes undefined so zod shows "required" instead of NaN. */
export const numReg = { setValueAs: (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v)) };
export const optNumReg = { setValueAs: (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v)) };
