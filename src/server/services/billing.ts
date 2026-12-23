import { and, desc, eq, sql } from "drizzle-orm";
import type { DB } from "@/db";
import {
  bonds,
  farmers,
  invoiceItems,
  invoices,
  payments,
  type InvoiceStatus,
  type ReceiptType,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import {
  addLedger,
  createReceipt,
  fyCode,
  getSettings,
  logAudit,
  nextNumber,
  notify,
  primaryIncomeCategory,
  recordIncome,
  round2,
  toDateStr,
  type Actor,
} from "./core";

export async function recalcInvoice(db: DB, invoiceId: number) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).for("update");
  if (!inv) throw new AppError(404, "Invoice not found");
  const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, invoiceId));
  const subtotal = round2(items.reduce((s, i) => s + Number(i.amount), 0));
  const discount = round2(Math.min(Number(inv.discount), subtotal));
  const taxableAmount = round2(Math.max(0, subtotal - discount));
  const taxAmount = round2((taxableAmount * Number(inv.taxRate)) / 100);
  const totalAmount = round2(taxableAmount + taxAmount);
  const paidAmount = round2(Number(inv.paidAmount));
  const balanceAmount = round2(Math.max(0, totalAmount - paidAmount));
  let status: InvoiceStatus = balanceAmount <= 0.004 ? "paid" : paidAmount > 0.004 ? "partial" : "unpaid";
  if (inv.status === "cancelled") status = "cancelled";
  const [updated] = await db
    .update(invoices)
    .set({ subtotal, discount, taxableAmount, taxAmount, totalAmount, balanceAmount, status, updatedAt: new Date() })
    .where(eq(invoices.id, invoiceId))
    .returning();
  return updated;
}

/** Add a billable line, recalculate the invoice and post the net change to the farmer ledger. */
export async function addInvoiceCharge(
  db: DB,
  input: {
    invoiceId: number;
    description: string;
    category: string;
    quantity?: number;
    rate?: number;
    amount: number;
    sourceType?: string | null;
    sourceId?: number | null;
    actor?: Actor | null;
    date?: Date;
    postLedger?: boolean;
  },
) {
  const [before] = await db.select().from(invoices).where(eq(invoices.id, input.invoiceId)).for("update");
  if (!before) throw new AppError(404, "Invoice not found");
  if (before.status === "cancelled") throw new AppError(409, "Cannot add charges to a cancelled invoice");
  await db.insert(invoiceItems).values({
    invoiceId: input.invoiceId,
    description: input.description,
    category: input.category,
    quantity: input.quantity ?? 1,
    rate: input.rate ?? input.amount,
    amount: round2(input.amount),
    sourceType: input.sourceType ?? null,
    sourceId: input.sourceId ?? null,
  });
  const after = await recalcInvoice(db, input.invoiceId);
  const delta = round2(Number(after.totalAmount) - Number(before.totalAmount));
  if (input.postLedger !== false && Math.abs(delta) > 0.004) {
    await addLedger(db, {
      farmerId: after.farmerId,
      bondId: after.bondId,
      type: delta > 0 ? "charge" : "adjustment",
      referenceType: "invoice",
      referenceId: after.id,
      description: `${delta > 0 ? "Charge" : "Adjustment"} — ${input.description}`,
      debit: delta > 0 ? delta : 0,
      credit: delta < 0 ? Math.abs(delta) : 0,
      date: input.date ?? new Date(),
    });
  }
  return after;
}

export type RecordPaymentInput = {
  farmerId?: number;
  bondId?: number | null;
  invoiceId?: number | null;
  amount: number;
  method?: string;
  reference?: string | null;
  paymentDate?: string;
  notes?: string | null;
  receiptType?: ReceiptType;
};

export async function recordPayment(db: DB, actor: Actor | null, input: RecordPaymentInput) {
  return db.transaction(async (rawTx) => recordPaymentTx(rawTx as unknown as DB, actor, input));
}

/** Same as recordPayment, but runs inside an existing transaction. */
export async function recordPaymentTx(tx: DB, actor: Actor | null, input: RecordPaymentInput) {
  const amount = round2(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError(400, "Payment amount must be greater than zero");
  const paymentDate = input.paymentDate ?? toDateStr();
  {
    let invoice = null as typeof invoices.$inferSelect | null;
    if (input.invoiceId) {
      const [row] = await tx.select().from(invoices).where(eq(invoices.id, input.invoiceId)).for("update");
      if (!row) throw new AppError(404, "Invoice not found");
      invoice = row;
    } else if (input.bondId) {
      const [row] = await tx.select().from(invoices).where(eq(invoices.bondId, input.bondId)).for("update");
      invoice = row ?? null;
    } else if (input.farmerId) {
      const [row] = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.farmerId, input.farmerId), sql`${invoices.balanceAmount} > 0`, sql`${invoices.status} <> 'cancelled'`))
        .orderBy(desc(invoices.id))
        .limit(1)
        .for("update");
      invoice = row ?? null;
    }
    if (!invoice && !input.farmerId) throw new AppError(400, "Select a farmer or invoice");
    const farmerId = invoice?.farmerId ?? input.farmerId!;
    if (invoice && input.farmerId && invoice.farmerId !== input.farmerId) {
      throw new AppError(400, "Invoice does not belong to this farmer");
    }
    const [farmer] = await tx.select().from(farmers).where(eq(farmers.id, farmerId)).for("update");
    if (!farmer) throw new AppError(404, "Farmer not found");
    if (invoice) {
      if (invoice.status === "cancelled") throw new AppError(409, "This invoice is cancelled");
      if (amount > Number(invoice.balanceAmount) + 0.01) {
        throw new AppError(400, `Payment exceeds outstanding balance of ₹${Number(invoice.balanceAmount).toFixed(2)}`);
      }
    }

    const fy = fyCode(paymentDate);
    const paymentNumber = await nextNumber(tx, `payment:${fy}`, `PAY-${fy}`, 5);
    const method = input.method ?? "cash";
    const [payment] = await tx
      .insert(payments)
      .values({
        paymentNumber,
        farmerId,
        bondId: invoice?.bondId ?? input.bondId ?? null,
        invoiceId: invoice?.id ?? null,
        amount,
        method,
        reference: input.reference ?? null,
        paymentDate,
        notes: input.notes ?? null,
        createdBy: actor?.id ?? null,
      })
      .returning();

    let updatedInvoice = invoice;
    let previousPaid = 0;
    if (invoice) {
      previousPaid = Number(invoice.paidAmount);
      const paidAmount = round2(previousPaid + amount);
      const balanceAmount = round2(Math.max(0, Number(invoice.totalAmount) - paidAmount));
      const status: InvoiceStatus = balanceAmount <= 0.004 ? "paid" : "partial";
      const [row] = await tx
        .update(invoices)
        .set({ paidAmount, balanceAmount, status, updatedAt: new Date() })
        .where(eq(invoices.id, invoice.id))
        .returning();
      updatedInvoice = row;
    }

    const description =
      input.notes?.trim() ||
      `Payment ${paymentNumber} received${updatedInvoice ? ` towards ${updatedInvoice.invoiceNumber}` : " on account"}`;

    await addLedger(tx, {
      farmerId,
      bondId: payment.bondId,
      type: "payment",
      referenceType: "payment",
      referenceId: payment.id,
      description,
      credit: amount,
      date: new Date(`${paymentDate}T12:00:00+05:30`),
    });

    let category = "other_income";
    if (updatedInvoice) {
      const items = await tx.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, updatedInvoice.id));
      category = primaryIncomeCategory(items);
    }
    await recordIncome(tx, actor, {
      category,
      amount,
      date: paymentDate,
      method,
      source: `${farmer.fullName} · ${paymentNumber}`,
      description,
      referenceType: "payment",
      referenceId: payment.id,
    });

    const receiptType: ReceiptType =
      input.receiptType ??
      (updatedInvoice ? (updatedInvoice.status === "paid" ? "final_payment" : previousPaid <= 0.004 ? "advance" : "other_payment") : "other_payment");
    const receipt = await createReceipt(tx, {
      type: receiptType,
      farmerId,
      bondId: payment.bondId,
      paymentId: payment.id,
      amount,
      paymentMethod: method,
      description: `${description} · Farmer ID ${farmer.farmerCode}`,
      date: new Date(`${paymentDate}T12:00:00+05:30`),
      actor,
      metadata: { invoiceNumber: updatedInvoice?.invoiceNumber ?? null, paymentNumber, reference: input.reference ?? null },
    });

    await logAudit(tx, actor, "create", "payments", payment.id, `Recorded payment ${paymentNumber} of ₹${amount}`, {
      farmerId,
      invoiceId: updatedInvoice?.id ?? null,
    });
    await notify(tx, {
      title: "Payment received",
      message: `₹${amount.toLocaleString("en-IN")} received from ${farmer.fullName} (${paymentNumber}).`,
      type: "success",
      link: "/billing",
    });

    return { payment, invoice: updatedInvoice, receipt };
  }
}
