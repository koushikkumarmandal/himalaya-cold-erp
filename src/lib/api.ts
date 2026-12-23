"use client";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Client fetch helper. Unwraps `{ data }` and throws readable errors. */
export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: "same-origin",
      ...init,
      headers: { Accept: "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check your connection and try again.");
  }
  let json: { data?: T; error?: string } | null = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (res.status === 401) {
    if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      window.location.href = `/login?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    }
    throw new ApiError(401, json?.error ?? "Your session has expired. Sign in again.");
  }
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `Request failed (${res.status})`);
  return (json?.data ?? json) as T;
}

export const fetcher = <T>(url: string) => apiFetch<T>(url);

export async function apiSend<T>(url: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body?: unknown): Promise<T> {
  return apiFetch<T>(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function uploadFile(file: File, kind: string): Promise<{ url: string; provider: string }> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("kind", kind);
  return apiFetch<{ url: string; provider: string }>("/api/upload", { method: "POST", body: fd });
}

export type ListResponse<T> = { rows: T[]; total: number; page: number; pageSize: number; [key: string]: unknown };

export function reportValue(value: unknown, format?: string): string {
  if (value === null || value === undefined || value === "") return "—";
  if (format === "currency") {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value));
  }
  if (format === "number") return new Intl.NumberFormat("en-IN").format(Number(value));
  if (format === "kg") return `${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} kg`;
  if (format === "percent") return `${Number(value).toFixed(1)}%`;
  if (format === "date" || format === "datetime") {
    const d = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+05:30`) : new Date(String(value));
    if (Number.isNaN(d.getTime())) return String(value);
    const date = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata", ...(format === "datetime" ? { hour: "2-digit", minute: "2-digit", hour12: true } : {}) }).format(d);
    return date;
  }
  return String(value);
}
