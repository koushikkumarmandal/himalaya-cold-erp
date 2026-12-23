import { asc, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { bonds, farmers, loanTransactions, loans, type Loan, type LoanStatus, type LoanTransaction } from "@/db/schema";
import { AppError } from "@/server/errors";
import {
  addDaysStr,
  addLedger,
  createReceipt,
  daysBetween,
  fyCode,
  logAudit,
  nextNumber,
  notify,
  recordIncome,
  round2,
  toDateStr,
  type Actor,
} from "./core";

export type LoanPosition = {
  principal: number;
  principalOutstanding: number;
  accruedInterest: number;
  interestCredited: number;
  interestOutstanding: number;
  totalOutstanding: number;
  daysElapsed: number;
  computedStatus: LoanStatus;
  isOverdue: boolean;
};

export function computeLoanPosition(
  loan: Pick<Loan, "principalAmount" | "interestRate" | "interestMethod" | "disbursementDate" | "dueDate">,
  txns: Pick<LoanTransaction, "type" | "principalComponent" | "interestComponent" | "transactionDate" | "id">[],
  asOfStr = toDateStr(),
): LoanPosition {
  const principal = round2(Number(loan.principalAmount));
  const annualRate = Number(loan.interestRate);
  const events = txns
    .filter((t) => t.type !== "disbursement" && t.transactionDate <= asOfStr)
    .sort((a, b) => (a.transactionDate === b.transactionDate ? a.id - b.id : a.transactionDate.localeCompare(b.transactionDate)));

  let principalOutstanding = principal;
  let accrued = 0;
  let cursor = loan.disbursementDate;

  const accrue = (days: number) => {
    if (days <= 0 || principalOutstanding <= 0 || annualRate <= 0) return;
    if (loan.interestMethod === "compound_monthly") {
      const factor = Math.pow(1 + annualRate / 100 / 12, days / 30.4375);
      accrued = accrued * factor + principalOutstanding * (factor - 1);
    } else {
      accrued += (principalOutstanding * annualRate * days) / 100 / 365;
    }
  };

  let interestCredited = 0;
  for (const t of events) {
    const eventDate = t.transactionDate > asOfStr ? asOfStr : t.transactionDate;
    if (eventDate > cursor) {
      accrue(daysBetween(cursor, eventDate));
      cursor = eventDate;
    }
    principalOutstanding = Math.max(0, principalOutstanding - Number(t.principalComponent));
    interestCredited += Number(t.interestComponent);
  }
  if (asOfStr > cursor) accrue(daysBetween(cursor, asOfStr));

  principalOutstanding = round2(Math.max(0, principalOutstanding));
  accrued = round2(Math.max(0, accrued));
  interestCredited = round2(Math.max(0, interestCredited));
  const interestOutstanding = round2(Math.max(0, accrued - interestCredited));
  const totalOutstanding = round2(principalOutstanding + interestOutstanding);
  const isOverdue = loan.dueDate < asOfStr && totalOutstanding > 0.01;
  const computedStatus: LoanStatus = totalOutstanding <= 0.01 ? "closed" : isOverdue ? "overdue" : "active";
  return {
    principal,
    principalOutstanding,
    accruedInterest: accrued,
    interestCredited,
    interestOutstanding,
    totalOutstanding,
    daysElapsed: daysBetween(loan.disbursementDate, asOfStr),
    computedStatus,
    isOverdue,
  };
}

export async function getLoanTxns(db: DB, loanId: number) {
  return db.select().from(loanTransactions).where(eq(loanTransactions.loanId, loanId)).orderBy(asc(loanTransactions.transactionDate), asc(loanTransactions.id));
}

export async function getLoanPosition(db: DB, loan: Loan, asOfStr = toDateStr()) {
  const txns = await getLoanTxns(db, loan.id);
  return computeLoanPosition(loan, txns, asOfStr);
}

export async function createLoan(
  db: DB,
  actor: Actor | null,
  input: {
    farmerId: number;
    bondId?: number | null;
    principalAmount: number;
    interestRate: number;
    interestMethod?: "simple" | "compound_monthly" | "flat";
    disbursementDate?: string;
    dueDate?: string;
    paymentMethod?: string;
    reference?: string | null;
    notes?: string | null;
  },
) {
  const principal = round2(Number(input.principalAmount));
  const rate = Number(input.interestRate);
  if (!Number.isFinite(principal) || principal <= 0) throw new AppError(400, "Loan amount must be greater than zero");
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new AppError(400, "Interest rate must be between 0 and 100");
  const disbursementDate = input.disbursementDate ?? toDateStr();
  const dueDate = input.dueDate ?? addDaysStr(disbursementDate, 180);
  if (dueDate < disbursementDate) throw new AppError(400, "Repayment date cannot be before the disbursement date");

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [farmer] = await tx.select().from(farmers).where(eq(farmers.id, input.farmerId)).limit(1);
    if (!farmer || !farmer.isActive) throw new AppError(400, "Select an active farmer");
    if (input.bondId) {
      const [bond] = await tx.select().from(bonds).where(eq(bonds.id, input.bondId)).limit(1);
      if (!bond || bond.farmerId !== farmer.id) throw new AppError(400, "Bond does not belong to the selected farmer");
    }

    const fy = fyCode(disbursementDate);
    const loanNumber = await nextNumber(tx, `loan:${fy}`, `LN-${fy}`, 4);
    const [loan] = await tx
      .insert(loans)
      .values({
        loanNumber,
        farmerId: farmer.id,
        bondId: input.bondId ?? null,
        principalAmount: principal,
        interestRate: rate,
        interestMethod: input.interestMethod ?? "simple",
        disbursementDate,
        dueDate,
        status: "active",
        notes: input.notes ?? null,
        createdBy: actor?.id ?? null,
        approvedBy: actor?.id ?? null,
      })
      .returning();

    await tx.insert(loanTransactions).values({
      loanId: loan.id,
      type: "disbursement",
      amount: principal,
      principalComponent: principal,
      interestComponent: 0,
      transactionDate: disbursementDate,
      paymentMethod: input.paymentMethod ?? "cash",
      reference: input.reference ?? null,
      notes: "Loan disbursed",
      createdBy: actor?.id ?? null,
    });

    const receipt = await createReceipt(tx, {
      type: "loan_disbursement",
      farmerId: farmer.id,
      bondId: input.bondId ?? null,
      amount: principal,
      paymentMethod: input.paymentMethod ?? "cash",
      description: `Loan disbursement — ${loanNumber} at ${rate}% p.a. (${input.interestMethod ?? "simple"} interest)`,
      date: new Date(`${disbursementDate}T12:00:00+05:30`),
      actor,
      metadata: { loanNumber, interestRate: rate, interestMethod: input.interestMethod ?? "simple", dueDate },
    });

    await addLedger(tx, {
      farmerId: farmer.id,
      bondId: input.bondId ?? null,
      type: "loan_disbursement",
      referenceType: "loan",
      referenceId: loan.id,
      description: `Loan disbursed — ${loanNumber}`,
      debit: principal,
      date: new Date(`${disbursementDate}T12:00:00+05:30`),
    });

    await logAudit(tx, actor, "create", "loans", loan.id, `Disbursed loan ${loanNumber} of ₹${principal} to ${farmer.fullName}`, {
      farmerId: farmer.id,
      interestRate: rate,
    });
    await notify(tx, {
      title: "Farmer loan disbursed",
      message: `₹${principal.toLocaleString("en-IN")} loan (${loanNumber}) disbursed to ${farmer.fullName} at ${rate}% p.a.`,
      type: "info",
      link: "/loans",
    });

    return { loan, receipt };
  });
}

export async function repayLoan(
  db: DB,
  actor: Actor | null,
  loanId: number,
  input: { amount: number; paymentDate?: string; paymentMethod?: string; reference?: string | null; notes?: string | null },
) {
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError(400, "Repayment amount must be greater than zero");
  const paymentDate = input.paymentDate ?? toDateStr();

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [loan] = await tx.select().from(loans).where(eq(loans.id, loanId)).for("update");
    if (!loan) throw new AppError(404, "Loan not found");
    const existing = await getLoanTxns(tx, loanId);
    if (paymentDate < loan.disbursementDate) throw new AppError(400, "Repayment date cannot be before disbursement");
    const before = computeLoanPosition(loan, existing, paymentDate);
    if (amount > before.totalOutstanding + 0.01) {
      throw new AppError(400, `Repayment exceeds total outstanding of ₹${before.totalOutstanding.toFixed(2)}`);
    }
    const interestComponent = round2(Math.min(amount, before.interestOutstanding));
    const principalComponent = round2(Math.min(before.principalOutstanding, amount - interestComponent));
    if (interestComponent + principalComponent <= 0) throw new AppError(409, "This loan is already closed");

    const [txn] = await tx
      .insert(loanTransactions)
      .values({
        loanId,
        type: "repayment",
        amount: round2(interestComponent + principalComponent),
        principalComponent,
        interestComponent,
        transactionDate: paymentDate,
        paymentMethod: input.paymentMethod ?? "cash",
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        createdBy: actor?.id ?? null,
      })
      .returning();

    const [farmer] = await tx.select().from(farmers).where(eq(farmers.id, loan.farmerId)).limit(1);
    const receipt = await createReceipt(tx, {
      type: "loan_repayment",
      farmerId: loan.farmerId,
      bondId: loan.bondId,
      amount: round2(interestComponent + principalComponent),
      paymentMethod: input.paymentMethod ?? "cash",
      description: `Loan repayment — ${loan.loanNumber} (principal ₹${principalComponent.toFixed(2)}, interest ₹${interestComponent.toFixed(2)})`,
      date: new Date(`${paymentDate}T12:00:00+05:30`),
      actor,
      metadata: { loanNumber: loan.loanNumber, loanTransactionId: txn.id, principalComponent, interestComponent },
    });

    await addLedger(tx, {
      farmerId: loan.farmerId,
      bondId: loan.bondId,
      type: "loan_repayment",
      referenceType: "loan_transaction",
      referenceId: txn.id,
      description: `Loan repayment — ${loan.loanNumber}`,
      credit: amount,
      date: new Date(`${paymentDate}T12:00:00+05:30`),
    });

    if (interestComponent > 0) {
      await recordIncome(tx, actor, {
        category: "other_income",
        amount: interestComponent,
        date: paymentDate,
        method: input.paymentMethod ?? "cash",
        source: `${farmer?.fullName ?? "Farmer"} · ${loan.loanNumber}`,
        description: `Interest received on loan ${loan.loanNumber}`,
        referenceType: "loan_transaction",
        referenceId: txn.id,
      });
    }

    const after = computeLoanPosition(loan, [...existing, txn], paymentDate);
    const status: LoanStatus = after.computedStatus;
    await tx.update(loans).set({ status, updatedAt: new Date() }).where(eq(loans.id, loanId));

    await logAudit(tx, actor, "repayment", "loans", loanId, `Loan repayment of ₹${amount} for ${loan.loanNumber}`, {
      principalComponent,
      interestComponent,
    });
    await notify(tx, {
      title: status === "closed" ? "Loan closed" : "Loan repayment received",
      message: `₹${amount.toLocaleString("en-IN")} received for loan ${loan.loanNumber}. ${status === "closed" ? "The loan is now closed." : `Outstanding: ₹${after.totalOutstanding.toLocaleString("en-IN")}.`}`,
      type: "success",
      link: "/loans",
    });

    return { transaction: txn, receipt, position: after, status };
  });
}

export async function adjustLoan(
  db: DB,
  actor: Actor | null,
  loanId: number,
  input: { principalWaiver?: number; interestWaiver?: number; date?: string; notes?: string | null },
) {
  const pWaiver = round2(Number(input.principalWaiver ?? 0));
  const iWaiver = round2(Number(input.interestWaiver ?? 0));
  if (pWaiver < 0 || iWaiver < 0) throw new AppError(400, "Adjustment amounts cannot be negative");
  if (pWaiver + iWaiver <= 0) throw new AppError(400, "Enter a principal or interest adjustment");
  const dateStr = input.date ?? toDateStr();

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [loan] = await tx.select().from(loans).where(eq(loans.id, loanId)).for("update");
    if (!loan) throw new AppError(404, "Loan not found");
    const existing = await getLoanTxns(tx, loanId);
    const before = computeLoanPosition(loan, existing, dateStr);
    if (pWaiver > before.principalOutstanding + 0.01) throw new AppError(400, "Principal adjustment exceeds outstanding principal");
    if (iWaiver > before.interestOutstanding + 0.01) throw new AppError(400, "Interest adjustment exceeds outstanding interest");
    const [farmer] = await tx.select().from(farmers).where(eq(farmers.id, loan.farmerId)).limit(1);

    const [txn] = await tx
      .insert(loanTransactions)
      .values({
        loanId,
        type: "adjustment",
        amount: round2(pWaiver + iWaiver),
        principalComponent: pWaiver,
        interestComponent: iWaiver,
        transactionDate: dateStr,
        paymentMethod: "adjustment",
        notes: input.notes ?? "Authorized loan adjustment",
        createdBy: actor?.id ?? null,
      })
      .returning();

    await addLedger(tx, {
      farmerId: loan.farmerId,
      bondId: loan.bondId,
      type: "loan_adjustment",
      referenceType: "loan_transaction",
      referenceId: txn.id,
      description: `Authorized loan adjustment — ${loan.loanNumber}${input.notes ? ` (${input.notes})` : ""}`,
      credit: round2(pWaiver + iWaiver),
      date: new Date(`${dateStr}T12:00:00+05:30`),
    });

    const after = computeLoanPosition(loan, [...existing, txn], dateStr);
    await tx.update(loans).set({ status: after.computedStatus, updatedAt: new Date() }).where(eq(loans.id, loanId));

    await logAudit(tx, actor, "adjust", "loans", loanId, `Loan adjustment on ${loan.loanNumber}: principal ₹${pWaiver}, interest ₹${iWaiver}`, {
      farmer: farmer?.fullName,
      notes: input.notes ?? null,
    });
    await notify(tx, {
      title: "Loan adjustment posted",
      message: `Loan ${loan.loanNumber} adjusted by ₹${(pWaiver + iWaiver).toLocaleString("en-IN")} (${input.notes ?? "authorized adjustment"}).`,
      type: "warning",
      link: "/loans",
    });
    return { transaction: txn, position: after, status: after.computedStatus };
  });
}
