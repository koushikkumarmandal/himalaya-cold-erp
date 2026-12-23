import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import {
  bonds,
  companySettings,
  expenses,
  farmers,
  income,
  invoiceItems,
  invoices,
  loanTransactions,
  loans,
  payments,
  receipts,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import { idFrom, jsonData, pagination, parseBody, requirePerm } from "@/server/http";
import type { RouteContext } from "@/server/route-types";
import { logAudit, round2, toDateStr } from "@/server/services/core";
import { addInvoiceCharge, recordPayment } from "@/server/services/billing";
import { adjustLoan, computeLoanPosition, createLoan, getLoanPosition, repayLoan } from "@/server/services/loans";
import {
  expenseSchema,
  incomeSchema,
  invoiceChargeSchema,
  loanAdjustSchema,
  loanRepaySchema,
  loanSchema,
  paymentSchema,
} from "@/lib/validations";
import { istEndOfDay, istStartOfDay } from "@/lib/dates";

/* ------------------------------- Invoices -------------------------------- */
async function invoiceDetail(db: RouteContext["db"], id: number) {
  const [row] = await db
    .select({
      invoice: invoices,
      farmer: farmers,
      bondNumber: bonds.bondNumber,
      bondVariety: bonds.variety,
      seasonName: bonds.seasonId ? sql<string>`(select name from seasons where seasons.id = ${invoices.seasonId})` : sql<string>`null`,
    })
    .from(invoices)
    .innerJoin(farmers, eq(invoices.farmerId, farmers.id))
    .leftJoin(bonds, eq(invoices.bondId, bonds.id))
    .where(eq(invoices.id, id))
    .limit(1);
  if (!row) throw new AppError(404, "Invoice not found");
  const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, id)).orderBy(asc(invoiceItems.id));
  const invoicePayments = await db
    .select({ payment: payments, receiptNumber: receipts.receiptNumber, receiptId: receipts.id, receiptType: receipts.type })
    .from(payments)
    .leftJoin(receipts, eq(receipts.paymentId, payments.id))
    .where(eq(payments.invoiceId, id))
    .orderBy(desc(payments.paymentDate), desc(payments.id));
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const [paidSum] = await db.select({ s: sql<number>`coalesce(sum(${payments.amount}),0)::float` }).from(payments).where(eq(payments.invoiceId, id));
  return { ...row, items, payments: invoicePayments, settings: settings ?? null, paymentsTotal: round2(Number(paidSum?.s ?? 0)) };
}

async function handleInvoices(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("billing.view");
    if (path[1]) {
      const id = idFrom(path[1], "invoice");
      return jsonData(await invoiceDetail(db, id));
    }
    const { page, pageSize, offset } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const status = params.get("status");
    const farmerId = Number(params.get("farmerId") ?? 0);
    const seasonId = Number(params.get("seasonId") ?? 0);
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(invoices.invoiceNumber, like), ilike(farmers.fullName, like), ilike(farmers.farmerCode, like), ilike(farmers.mobile, like), ilike(bonds.bondNumber, like)));
    }
    if (status === "pending") conds.push(inArray(invoices.status, ["unpaid", "partial"]));
    else if (status && status !== "all") conds.push(eq(invoices.status, status as typeof invoices.$inferSelect.status));
    if (farmerId) conds.push(eq(invoices.farmerId, farmerId));
    if (seasonId) conds.push(eq(invoices.seasonId, seasonId));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        bondId: invoices.bondId,
        bondNumber: bonds.bondNumber,
        farmerId: invoices.farmerId,
        farmerName: farmers.fullName,
        farmerCode: farmers.farmerCode,
        farmerMobile: farmers.mobile,
        invoiceDate: invoices.invoiceDate,
        dueDate: invoices.dueDate,
        subtotal: invoices.subtotal,
        discount: invoices.discount,
        taxRate: invoices.taxRate,
        taxAmount: invoices.taxAmount,
        totalAmount: invoices.totalAmount,
        paidAmount: invoices.paidAmount,
        balanceAmount: invoices.balanceAmount,
        status: invoices.status,
      })
      .from(invoices)
      .innerJoin(farmers, eq(invoices.farmerId, farmers.id))
      .leftJoin(bonds, eq(invoices.bondId, bonds.id))
      .where(where)
      .orderBy(desc(invoices.id))
      .limit(pageSize)
      .offset(offset);
    const [agg] = await db
      .select({
        c: sql<number>`count(*)::int`,
        invoiced: sql<number>`coalesce(sum(${invoices.totalAmount}), 0)::float`,
        paid: sql<number>`coalesce(sum(${invoices.paidAmount}), 0)::float`,
        balance: sql<number>`coalesce(sum(${invoices.balanceAmount}), 0)::float`,
        unpaidCount: sql<number>`count(*) filter (where ${invoices.status} in ('unpaid','partial'))::int`,
        overdue: sql<number>`coalesce(sum(${invoices.balanceAmount}) filter (where ${invoices.dueDate} < ${toDateStr()} and ${invoices.status} <> 'cancelled'), 0)::float`,
      })
      .from(invoices)
      .innerJoin(farmers, eq(invoices.farmerId, farmers.id))
      .leftJoin(bonds, eq(invoices.bondId, bonds.id))
      .where(where);
    return jsonData({
      rows, total: Number(agg?.c ?? 0), page, pageSize,
      summary: {
        invoiced: round2(Number(agg?.invoiced ?? 0)), paid: round2(Number(agg?.paid ?? 0)), outstanding: round2(Number(agg?.balance ?? 0)),
        unpaidInvoices: Number(agg?.unpaidCount ?? 0), overdueAmount: round2(Number(agg?.overdue ?? 0)),
      },
    });
  }
  if (method === "POST" && path[1] && path[2] === "items") {
    const actor = await requirePerm("billing.manage");
    const id = idFrom(path[1], "invoice");
    const input = await parseBody(req, invoiceChargeSchema);
    const quantity = input.quantity ?? 1;
    const amount = round2(quantity * input.rate);
    if (amount <= 0) throw new AppError(400, "Charge amount must be greater than zero");
    const updated = await addInvoiceCharge(db, {
      invoiceId: id,
      description: input.description,
      category: input.category,
      quantity,
      rate: input.rate,
      amount,
      sourceType: "manual",
      actor,
    });
    await logAudit(db, actor, "charge", "invoices", id, `Added charge "${input.description}" of ₹${amount} to invoice`);
    return jsonData(updated, 201);
  }
  throw new AppError(405, "Method not allowed");
}

/* ------------------------------- Payments -------------------------------- */
async function handlePayments(ctx: RouteContext) {
  const { db, method, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("billing.view");
    const { page, pageSize, offset } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const methodFilter = params.get("method");
    const dateFrom = params.get("dateFrom");
    const dateTo = params.get("dateTo");
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(payments.paymentNumber, like), ilike(payments.reference, like), ilike(farmers.fullName, like), ilike(farmers.farmerCode, like), ilike(receipts.receiptNumber, like)));
    }
    if (methodFilter && methodFilter !== "all") conds.push(eq(payments.method, methodFilter));
    if (dateFrom) conds.push(gte(payments.paymentDate, dateFrom));
    if (dateTo) conds.push(lte(payments.paymentDate, dateTo));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        id: payments.id,
        paymentNumber: payments.paymentNumber,
        farmerId: payments.farmerId,
        farmerName: farmers.fullName,
        farmerCode: farmers.farmerCode,
        bondNumber: bonds.bondNumber,
        invoiceNumber: invoices.invoiceNumber,
        invoiceId: payments.invoiceId,
        amount: payments.amount,
        method: payments.method,
        reference: payments.reference,
        paymentDate: payments.paymentDate,
        notes: payments.notes,
        receiptId: receipts.id,
        receiptNumber: receipts.receiptNumber,
        receiptType: receipts.type,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .innerJoin(farmers, eq(payments.farmerId, farmers.id))
      .leftJoin(bonds, eq(payments.bondId, bonds.id))
      .leftJoin(invoices, eq(payments.invoiceId, invoices.id))
      .leftJoin(receipts, eq(receipts.paymentId, payments.id))
      .where(where)
      .orderBy(desc(payments.paymentDate), desc(payments.id))
      .limit(pageSize)
      .offset(offset);
    const [cnt] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(payments)
      .innerJoin(farmers, eq(payments.farmerId, farmers.id))
      .leftJoin(receipts, eq(receipts.paymentId, payments.id))
      .where(where);
    const [sum] = await db
      .select({ total: sql<number>`coalesce(sum(${payments.amount}),0)::float` })
      .from(payments)
      .innerJoin(farmers, eq(payments.farmerId, farmers.id))
      .leftJoin(receipts, eq(receipts.paymentId, payments.id))
      .where(where);
    return jsonData({ rows, total: Number(cnt?.c ?? 0), collected: round2(Number(sum?.total ?? 0)), page, pageSize });
  }
  if (method === "POST") {
    const actor = await requirePerm("billing.manage");
    const input = await parseBody(req, paymentSchema);
    if (input.farmerId && input.invoiceId) {
      const [inv] = await db.select({ farmerId: invoices.farmerId }).from(invoices).where(eq(invoices.id, input.invoiceId)).limit(1);
      if (!inv) throw new AppError(404, "Invoice not found");
      if (inv.farmerId !== input.farmerId) throw new AppError(400, "Invoice does not belong to the selected farmer");
    }
    const result = await recordPayment(db, actor, {
      farmerId: input.farmerId || undefined,
      bondId: input.bondId || null,
      invoiceId: input.invoiceId || null,
      amount: input.amount,
      method: input.method,
      reference: input.reference || null,
      paymentDate: input.paymentDate,
      notes: input.notes || null,
      receiptType: input.receiptType,
    });
    return jsonData(result, 201);
  }
  throw new AppError(405, "Method not allowed");
}

/* ------------------------------- Receipts -------------------------------- */
async function handleReceipts(ctx: RouteContext) {
  const { db, method, path, params } = ctx;
  await requirePerm("billing.view");
  if (method !== "GET") throw new AppError(405, "Method not allowed");
  if (path[1]) {
    const id = idFrom(path[1], "receipt");
    const [receipt] = await db.select().from(receipts).where(eq(receipts.id, id)).limit(1);
    if (!receipt) throw new AppError(404, "Receipt not found");
    const [farmer] = receipt.farmerId ? await db.select().from(farmers).where(eq(farmers.id, receipt.farmerId)).limit(1) : [];
    const [bond] = receipt.bondId ? await db.select().from(bonds).where(eq(bonds.id, receipt.bondId)).limit(1) : [];
    const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    const [payment] = receipt.paymentId ? await db.select().from(payments).where(eq(payments.id, receipt.paymentId)).limit(1) : [];
    return jsonData({ receipt, farmer: farmer ?? null, bond: bond ?? null, settings: settings ?? null, payment: payment ?? null });
  }
  const { page, pageSize, offset } = pagination(params, 20);
  const q = params.get("q")?.trim();
  const type = params.get("type");
  const dateFrom = params.get("dateFrom");
  const dateTo = params.get("dateTo");
  const conds = [];
  if (q) {
    const like = `%${q}%`;
    conds.push(or(ilike(receipts.receiptNumber, like), ilike(receipts.description, like), ilike(farmers.fullName, like), ilike(farmers.farmerCode, like), ilike(bonds.bondNumber, like)));
  }
  if (type && type !== "all") conds.push(eq(receipts.type, type as typeof receipts.$inferSelect.type));
  if (dateFrom) conds.push(gte(receipts.transactionDate, istStartOfDay(dateFrom)));
  if (dateTo) conds.push(lte(receipts.transactionDate, istEndOfDay(dateTo)));
  const where = conds.length ? and(...conds) : undefined;
  const rows = await db
    .select({
      id: receipts.id,
      receiptNumber: receipts.receiptNumber,
      type: receipts.type,
      farmerId: receipts.farmerId,
      farmerName: farmers.fullName,
      farmerCode: farmers.farmerCode,
      bondId: receipts.bondId,
      bondNumber: bonds.bondNumber,
      amount: receipts.amount,
      paymentMethod: receipts.paymentMethod,
      transactionDate: receipts.transactionDate,
      description: receipts.description,
      printCount: receipts.printCount,
      paymentId: receipts.paymentId,
    })
    .from(receipts)
    .leftJoin(farmers, eq(receipts.farmerId, farmers.id))
    .leftJoin(bonds, eq(receipts.bondId, bonds.id))
    .where(where)
    .orderBy(desc(receipts.transactionDate), desc(receipts.id))
    .limit(pageSize)
    .offset(offset);
  const [cnt] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(receipts)
    .leftJoin(farmers, eq(receipts.farmerId, farmers.id))
    .leftJoin(bonds, eq(receipts.bondId, bonds.id))
    .where(where);
  return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize });
}

/* --------------------------------- Loans --------------------------------- */
async function handleLoans(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  const today = toDateStr();
  if (method === "GET") {
    await requirePerm("loans.view");
    if (path[1]) {
      const id = idFrom(path[1], "loan");
      const [loan] = await db.select().from(loans).where(eq(loans.id, id)).limit(1);
      if (!loan) throw new AppError(404, "Loan not found");
      const [farmer] = await db.select().from(farmers).where(eq(farmers.id, loan.farmerId)).limit(1);
      const [bond] = loan.bondId ? await db.select().from(bonds).where(eq(bonds.id, loan.bondId)).limit(1) : [];
      const txns = await db
        .select()
        .from(loanTransactions)
        .where(eq(loanTransactions.loanId, id))
        .orderBy(asc(loanTransactions.transactionDate), asc(loanTransactions.id));
      const position = computeLoanPosition(loan, txns, today);
      if (position.computedStatus !== loan.status) {
        await db.update(loans).set({ status: position.computedStatus, updatedAt: new Date() }).where(eq(loans.id, id));
      }
      const loanReceipts = await db
        .select()
        .from(receipts)
        .where(and(eq(receipts.farmerId, loan.farmerId), inArray(receipts.type, ["loan_disbursement", "loan_repayment"])))
        .orderBy(desc(receipts.transactionDate))
        .limit(30);
      return jsonData({
        loan: { ...loan, status: position.computedStatus },
        farmer: farmer ?? null,
        bond: bond ?? null,
        transactions: txns,
        position,
        receipts: loanReceipts,
      });
    }
    const { page, pageSize } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const status = params.get("status");
    const farmerId = Number(params.get("farmerId") ?? 0);
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(loans.loanNumber, like), ilike(farmers.fullName, like), ilike(farmers.farmerCode, like), ilike(farmers.mobile, like), ilike(bonds.bondNumber, like)));
    }
    if (farmerId) conds.push(eq(loans.farmerId, farmerId));
    const where = conds.length ? and(...conds) : undefined;
    const all = await db
      .select({
        id: loans.id,
        loanNumber: loans.loanNumber,
        farmerId: loans.farmerId,
        farmerName: farmers.fullName,
        farmerCode: farmers.farmerCode,
        farmerMobile: farmers.mobile,
        bondId: loans.bondId,
        bondNumber: bonds.bondNumber,
        principalAmount: loans.principalAmount,
        interestRate: loans.interestRate,
        interestMethod: loans.interestMethod,
        disbursementDate: loans.disbursementDate,
        dueDate: loans.dueDate,
        status: loans.status,
        notes: loans.notes,
        createdAt: loans.createdAt,
        principalAmountRaw: loans.principalAmount,
      })
      .from(loans)
      .innerJoin(farmers, eq(loans.farmerId, farmers.id))
      .leftJoin(bonds, eq(loans.bondId, bonds.id))
      .where(where)
      .orderBy(desc(loans.id));
    const allTxns = all.length ? await db.select().from(loanTransactions).where(inArray(loanTransactions.loanId, all.map((l) => l.id))) : [];
    const allComputed = [];
    for (const l of all) {
      const position = computeLoanPosition(l, allTxns.filter((t) => t.loanId === l.id), today);
      if (position.computedStatus !== l.status) {
        await db.update(loans).set({ status: position.computedStatus, updatedAt: new Date() }).where(eq(loans.id, l.id));
      }
      allComputed.push({ ...l, status: position.computedStatus, position });
    }
    const summary = {
      principalDisbursed: round2(allComputed.reduce((s, l) => s + Number(l.principalAmount), 0)),
      principalOutstanding: round2(allComputed.reduce((s, l) => s + l.position.principalOutstanding, 0)),
      interestOutstanding: round2(allComputed.reduce((s, l) => s + l.position.interestOutstanding, 0)),
      totalOutstanding: round2(allComputed.reduce((s, l) => s + l.position.totalOutstanding, 0)),
      activeLoans: allComputed.filter((l) => l.status === "active").length,
      overdueLoans: allComputed.filter((l) => l.status === "overdue").length,
      closedLoans: allComputed.filter((l) => l.status === "closed").length,
    };
    const computed = status && status !== "all" ? allComputed.filter((l) => l.status === status) : allComputed;
    const start = (page - 1) * pageSize;
    return jsonData({ rows: computed.slice(start, start + pageSize), total: computed.length, page, pageSize, summary });
  }

  if (method === "POST" && !path[1]) {
    const actor = await requirePerm("loans.manage");
    const input = await parseBody(req, loanSchema);
    const result = await createLoan(db, actor, {
      ...input,
      bondId: input.bondId || null,
      notes: input.notes || null,
      reference: input.reference || null,
    });
    return jsonData(result, 201);
  }
  if (method === "POST" && path[1] && path[2] === "repay") {
    const actor = await requirePerm("loans.manage");
    const id = idFrom(path[1], "loan");
    const input = await parseBody(req, loanRepaySchema);
    const result = await repayLoan(db, actor, id, input);
    return jsonData(result, 201);
  }
  if (method === "POST" && path[1] && path[2] === "adjust") {
    const actor = await requirePerm("loans.adjust");
    const id = idFrom(path[1], "loan");
    const input = await parseBody(req, loanAdjustSchema);
    const result = await adjustLoan(db, actor, id, input);
    return jsonData(result, 201);
  }
  throw new AppError(405, "Method not allowed");
}

/* -------------------------------- Finance -------------------------------- */
async function handleFinance(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  const section = path[1];
  const dateFrom = params.get("dateFrom") || undefined;
  const dateTo = params.get("dateTo") || undefined;

  if (section === "summary" && method === "GET") {
    await requirePerm("finance.view");
    const expConds = [];
    const incConds = [];
    const payConds = [];
    if (dateFrom) {
      expConds.push(gte(expenses.expenseDate, dateFrom));
      incConds.push(gte(income.incomeDate, dateFrom));
      payConds.push(gte(payments.paymentDate, dateFrom));
    }
    if (dateTo) {
      expConds.push(lte(expenses.expenseDate, dateTo));
      incConds.push(lte(income.incomeDate, dateTo));
      payConds.push(lte(payments.paymentDate, dateTo));
    }
    const expWhere = expConds.length ? and(...expConds) : undefined;
    const incWhere = incConds.length ? and(...incConds) : undefined;
    const payWhere = payConds.length ? and(...payConds) : undefined;
    const [expByCat, incByCat, payByMethod, expTotal, incTotal, payTotal] = await Promise.all([
      db.select({ category: expenses.category, amount: sql<number>`coalesce(sum(${expenses.amount}),0)::float`, c: sql<number>`count(*)::int` }).from(expenses).where(expWhere).groupBy(expenses.category).orderBy(desc(sql`sum(${expenses.amount})`)),
      db.select({ category: income.category, amount: sql<number>`coalesce(sum(${income.amount}),0)::float`, c: sql<number>`count(*)::int` }).from(income).where(incWhere).groupBy(income.category).orderBy(desc(sql`sum(${income.amount})`)),
      db.select({ method: payments.method, amount: sql<number>`coalesce(sum(${payments.amount}),0)::float`, c: sql<number>`count(*)::int` }).from(payments).where(payWhere).groupBy(payments.method).orderBy(desc(sql`sum(${payments.amount})`)),
      db.select({ total: sql<number>`coalesce(sum(${expenses.amount}),0)::float` }).from(expenses).where(expWhere),
      db.select({ total: sql<number>`coalesce(sum(${income.amount}),0)::float` }).from(income).where(incWhere),
      db.select({ total: sql<number>`coalesce(sum(${payments.amount}),0)::float` }).from(payments).where(payWhere),
    ]);
    const totalExpenses = round2(Number(expTotal[0]?.total ?? 0));
    const totalIncome = round2(Number(incTotal[0]?.total ?? 0));
    return jsonData({
      range: { from: dateFrom ?? null, to: dateTo ?? null },
      totals: {
        totalIncome,
        totalExpenses,
        netProfit: round2(totalIncome - totalExpenses),
        paymentsCollected: round2(Number(payTotal[0]?.total ?? 0)),
      },
      expenseByCategory: expByCat.map((r) => ({ ...r, amount: round2(Number(r.amount)) })),
      incomeByCategory: incByCat.map((r) => ({ ...r, amount: round2(Number(r.amount)) })),
      collectionsByMethod: payByMethod.map((r) => ({ ...r, amount: round2(Number(r.amount)) })),
    });
  }

  if (section === "expenses") {
    if (method === "GET") {
      await requirePerm("finance.view");
      const { page, pageSize, offset } = pagination(params, 20);
      const q = params.get("q")?.trim();
      const category = params.get("category");
      const conds = [];
      if (q) {
        const like = `%${q}%`;
        conds.push(or(ilike(expenses.expenseNumber, like), ilike(expenses.payee, like), ilike(expenses.description, like)));
      }
      if (category && category !== "all") conds.push(eq(expenses.category, category));
      if (dateFrom) conds.push(gte(expenses.expenseDate, dateFrom));
      if (dateTo) conds.push(lte(expenses.expenseDate, dateTo));
      const where = conds.length ? and(...conds) : undefined;
      const rows = await db.select().from(expenses).where(where).orderBy(desc(expenses.expenseDate), desc(expenses.id)).limit(pageSize).offset(offset);
      const [cnt] = await db.select({ c: sql<number>`count(*)::int` }).from(expenses).where(where);
      const [sum] = await db.select({ total: sql<number>`coalesce(sum(${expenses.amount}),0)::float` }).from(expenses).where(where);
      return jsonData({ rows, total: Number(cnt?.c ?? 0), amount: round2(Number(sum?.total ?? 0)), page, pageSize });
    }
    if (method === "POST") {
      const actor = await requirePerm("finance.manage");
      const input = await parseBody(req, expenseSchema);
      // Use the central helper so numbering, rounding and audit stay consistent.
      const { recordExpense } = await import("@/server/services/core");
      const created = await recordExpense(db, actor, {
        category: input.category,
        amount: input.amount,
        date: input.expenseDate,
        method: input.paymentMethod,
        payee: input.payee || null,
        description: input.description || null,
      });
      await logAudit(db, actor, "create", "expenses", created.id, `Recorded expense ${created.expenseNumber} of ₹${created.amount} (${created.category})`);
      return jsonData(created, 201);
    }
  }

  if (section === "income") {
    if (method === "GET") {
      await requirePerm("finance.view");
      const { page, pageSize, offset } = pagination(params, 20);
      const q = params.get("q")?.trim();
      const category = params.get("category");
      const conds = [];
      if (q) {
        const like = `%${q}%`;
        conds.push(or(ilike(income.incomeNumber, like), ilike(income.source, like), ilike(income.description, like)));
      }
      if (category && category !== "all") conds.push(eq(income.category, category));
      if (dateFrom) conds.push(gte(income.incomeDate, dateFrom));
      if (dateTo) conds.push(lte(income.incomeDate, dateTo));
      const where = conds.length ? and(...conds) : undefined;
      const rows = await db.select().from(income).where(where).orderBy(desc(income.incomeDate), desc(income.id)).limit(pageSize).offset(offset);
      const [cnt] = await db.select({ c: sql<number>`count(*)::int` }).from(income).where(where);
      const [sum] = await db.select({ total: sql<number>`coalesce(sum(${income.amount}),0)::float` }).from(income).where(where);
      return jsonData({ rows, total: Number(cnt?.c ?? 0), amount: round2(Number(sum?.total ?? 0)), page, pageSize });
    }
    if (method === "POST") {
      const actor = await requirePerm("finance.manage");
      const input = await parseBody(req, incomeSchema);
      const { recordIncome } = await import("@/server/services/core");
      const created = await recordIncome(db, actor, {
        category: input.category,
        amount: input.amount,
        date: input.incomeDate,
        method: input.paymentMethod,
        source: input.source || null,
        description: input.description || null,
      });
      await logAudit(db, actor, "create", "income", created.id, `Recorded income ${created.incomeNumber} of ₹${created.amount} (${created.category})`);
      return jsonData(created, 201);
    }
  }
  throw new AppError(404, "Finance route not found");
}

export const FINANCE_RESOURCES = new Set(["invoices", "payments", "receipts", "loans", "finance"]);

export async function handleFinanceRoutes(ctx: RouteContext) {
  switch (ctx.path[0]) {
    case "invoices": return handleInvoices(ctx);
    case "payments": return handlePayments(ctx);
    case "receipts": return handleReceipts(ctx);
    case "loans": return handleLoans(ctx);
    case "finance": return handleFinance(ctx);
    default: throw new AppError(404, "API route not found");
  }
}

void companySettings;
void getLoanPosition;
