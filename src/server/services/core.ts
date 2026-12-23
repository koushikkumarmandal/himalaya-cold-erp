import { and, desc, eq, sql } from "drizzle-orm";
import type { DB } from "@/db";
import {
  auditLogs,
  companySettings,
  expenses,
  farmerLedgers,
  farmers,
  income,
  invoiceItems,
  invoices,
  notifications,
  numberSequences,
  receipts,
  users,
  type ReceiptType,
} from "@/db/schema";

export type Actor = { id?: number | null; email?: string | null; name?: string | null };

export const round2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Date string (YYYY-MM-DD) in India Standard Time. */
export function toDateStr(d: Date | string = new Date()): string {
  if (typeof d === "string") return d.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function addDaysStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function istStartOfDay(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00+05:30`);
}

export function istEndOfDay(dateStr: string): Date {
  return new Date(`${dateStr}T23:59:59.999+05:30`);
}

export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = to.slice(0, 10).split("-").map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

export function fyCode(dateStr: string): string {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const start = month >= 4 ? year : year - 1;
  return `${String(start).slice(2)}${String(start + 1).slice(2)}`;
}

/** Atomically reserve `count` consecutive numbers and return the first value. */
export async function reserveSequence(db: DB, key: string, count = 1): Promise<number> {
  const [row] = await db
    .insert(numberSequences)
    .values({ key, value: count })
    .onConflictDoUpdate({
      target: numberSequences.key,
      set: { value: sql`${numberSequences.value} + ${count}`, updatedAt: new Date() },
    })
    .returning({ value: numberSequences.value });
  return row.value - count + 1;
}

export async function nextNumber(
  db: DB,
  key: string,
  prefix: string,
  width = 4,
): Promise<string> {
  const value = await reserveSequence(db, key, 1);
  return `${prefix}-${String(value).padStart(width, "0")}`;
}

export async function getSettings(db: DB) {
  const [row] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (row) return row;
  const [created] = await db.insert(companySettings).values({ id: 1 }).returning();
  return created;
}

export async function logAudit(
  db: DB,
  actor: Actor | null | undefined,
  action: string,
  module: string,
  entityId?: number | null,
  description?: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  await db.insert(auditLogs).values({
    userId: actor?.id ?? null,
    userEmail: actor?.email ?? null,
    action,
    module,
    entityId: entityId ?? null,
    description: description ?? null,
    metadata: metadata ?? null,
  });
}

export async function notify(
  db: DB,
  opts: {
    userId?: number | null;
    title: string;
    message: string;
    type?: "info" | "success" | "warning" | "error";
    link?: string;
  },
): Promise<void> {
  if (opts.userId) {
    await db.insert(notifications).values({
      userId: opts.userId,
      title: opts.title,
      message: opts.message,
      type: opts.type ?? "info",
      link: opts.link ?? null,
    });
    return;
  }
  const active = await db.select({ id: users.id }).from(users).where(eq(users.isActive, true));
  if (active.length === 0) return;
  await db.insert(notifications).values(
    active.map((u) => ({
      userId: u.id,
      title: opts.title,
      message: opts.message,
      type: opts.type ?? "info",
      link: opts.link ?? null,
    })),
  );
}

/** Append a ledger row with a running balance. Locks the farmer row to keep the balance ordered. */
export async function addLedger(
  db: DB,
  input: {
    farmerId: number;
    bondId?: number | null;
    type: string;
    referenceType?: string | null;
    referenceId?: number | null;
    description: string;
    debit?: number;
    credit?: number;
    date?: Date;
  },
): Promise<void> {
  await db.select({ id: farmers.id }).from(farmers).where(eq(farmers.id, input.farmerId)).for("update");
  const [last] = await db
    .select({ balanceAfter: farmerLedgers.balanceAfter })
    .from(farmerLedgers)
    .where(eq(farmerLedgers.farmerId, input.farmerId))
    .orderBy(desc(farmerLedgers.id))
    .limit(1);
  const debit = round2(input.debit ?? 0);
  const credit = round2(input.credit ?? 0);
  const balanceAfter = round2((last?.balanceAfter ?? 0) + debit - credit);
  await db.insert(farmerLedgers).values({
    farmerId: input.farmerId,
    bondId: input.bondId ?? null,
    type: input.type,
    referenceType: input.referenceType ?? null,
    referenceId: input.referenceId ?? null,
    description: input.description,
    debit,
    credit,
    balanceAfter,
    transactionDate: input.date ?? new Date(),
  });
}

const RECEIPT_PREFIX: Record<ReceiptType, string> = {
  deposit: "DEP",
  loading: "LOAD",
  unloading: "UNL",
  advance: "ADV",
  final_payment: "PAY",
  loan_disbursement: "LOAN",
  loan_repayment: "REPAY",
  other_payment: "OTH",
};

export async function createReceipt(
  db: DB,
  input: {
    type: ReceiptType;
    farmerId?: number | null;
    bondId?: number | null;
    paymentId?: number | null;
    amount?: number;
    paymentMethod?: string | null;
    description?: string | null;
    date?: Date;
    actor?: Actor | null;
    metadata?: Record<string, unknown>;
  },
) {
  const at = input.date ?? new Date();
  const fy = fyCode(toDateStr(at));
  const receiptNumber = await nextNumber(db, `receipt:${input.type}:${fy}`, `${RECEIPT_PREFIX[input.type]}-${fy}`, 5);
  const [receipt] = await db
    .insert(receipts)
    .values({
      receiptNumber,
      type: input.type,
      farmerId: input.farmerId ?? null,
      bondId: input.bondId ?? null,
      paymentId: input.paymentId ?? null,
      amount: round2(input.amount ?? 0),
      paymentMethod: input.paymentMethod ?? null,
      transactionDate: at,
      description: input.description ?? null,
      createdBy: input.actor?.id ?? null,
      metadata: input.metadata ?? null,
    })
    .returning();
  return receipt;
}

export async function recordExpense(
  db: DB,
  actor: Actor | null,
  input: {
    category: string;
    amount: number;
    date?: string;
    method?: string;
    payee?: string | null;
    description?: string | null;
    referenceType?: string | null;
    referenceId?: number | null;
  },
) {
  const dateStr = input.date ?? toDateStr();
  const fy = fyCode(dateStr);
  const expenseNumber = await nextNumber(db, `expense:${fy}`, `EXP-${fy}`, 4);
  const [row] = await db
    .insert(expenses)
    .values({
      expenseNumber,
      category: input.category,
      amount: round2(input.amount),
      expenseDate: dateStr,
      paymentMethod: input.method ?? "cash",
      payee: input.payee ?? null,
      description: input.description ?? null,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      createdBy: actor?.id ?? null,
    })
    .returning();
  return row;
}

export async function recordIncome(
  db: DB,
  actor: Actor | null,
  input: {
    category: string;
    amount: number;
    date?: string;
    method?: string;
    source?: string | null;
    description?: string | null;
    referenceType?: string | null;
    referenceId?: number | null;
  },
) {
  const dateStr = input.date ?? toDateStr();
  const fy = fyCode(dateStr);
  const incomeNumber = await nextNumber(db, `income:${fy}`, `INC-${fy}`, 4);
  const [row] = await db
    .insert(income)
    .values({
      incomeNumber,
      category: input.category,
      amount: round2(input.amount),
      incomeDate: dateStr,
      paymentMethod: input.method ?? "cash",
      source: input.source ?? null,
      description: input.description ?? null,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      createdBy: actor?.id ?? null,
    })
    .returning();
  return row;
}

export function primaryIncomeCategory(items: { category: string }[]): string {
  const order = ["storage", "loading", "unloading", "service", "other"];
  for (const key of order) {
    if (items.some((i) => i.category === key)) return key === "other" ? "other_income" : key === "service" ? "additional_services" : key === "storage" ? "potato_storage" : key === "loading" ? "loading_charges" : "unloading_charges";
  }
  return "other_income";
}

// Keep tree-shaking predictable for server-only imports
export const _core = { and, invoiceItems, invoices };
