import { NextResponse, type NextRequest } from "next/server";
import type { ZodType } from "zod";
import { auth } from "@/auth";
import { getDb } from "@/db";
import { getAuthUserById } from "@/server/services/users";
import { AppError } from "@/server/errors";

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  roleName: string;
  permissions: string[];
};

export function jsonData<T>(data: T, status = 200) {
  return NextResponse.json({ data }, { status });
}

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** Always verify the user against the database; never trust client-side permissions. */
export async function requireUser(): Promise<SessionUser> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) throw new AppError(401, "You must sign in to continue");
  const db = await getDb();
  const record = await getAuthUserById(db, Number(id));
  if (!record || !record.isActive) throw new AppError(401, "Your account is inactive or no longer exists");
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    role: record.roleCode,
    roleName: record.roleName,
    permissions: record.permissions,
  };
}

export async function requirePerm(code: string): Promise<SessionUser> {
  const user = await requireUser();
  if (!user.permissions.includes(code)) {
    throw new AppError(403, `You do not have permission for this action (${code})`);
  }
  return user;
}

export async function parseBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new AppError(400, "Invalid JSON request body");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    throw new AppError(400, msg);
  }
  return parsed.data;
}

export function pagination(params: URLSearchParams, defaultSize = 20, maxSize = 200) {
  const page = Math.max(1, Number(params.get("page") ?? 1) || 1);
  const pageSize = Math.min(maxSize, Math.max(1, Number(params.get("pageSize") ?? defaultSize) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function idFrom(value: string | undefined, label = "Record"): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new AppError(400, `Invalid ${label} id`);
  return n;
}

export function emptyToNull<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = v === "" || v === undefined ? null : v;
  return out as T;
}

export function dateRange(params: URLSearchParams): { from?: string; to?: string } {
  const from = params.get("dateFrom") || undefined;
  const to = params.get("dateTo") || undefined;
  return { from, to };
}
