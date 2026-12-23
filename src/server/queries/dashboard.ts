import { and, count, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import type { DB } from "@/db";
import {
  bonds,
  chambers,
  expenses,
  farmers,
  gateEntries,
  income,
  invoices,
  loadingRecords,
  loanTransactions,
  loans,
  packets,
  payments,
  sheds,
  unloadingRecords,
} from "@/db/schema";
import { addDaysStr, istEndOfDay, istStartOfDay, shiftMonth, toDateStr, monthLabel } from "@/lib/dates";
import { round2 } from "@/server/services/core";
import { computeLoanPosition } from "@/server/services/loans";
import { IN_STOCK } from "@/server/services/inventory";

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;

export async function getDashboardData(db: DB) {
  const today = toDateStr();
  const startToday = istStartOfDay(today);
  const endToday = istEndOfDay(today);
  const currentMonth = today.slice(0, 7);

  const [shedCaps] = await db
    .select({
      packets: sql<number>`coalesce(sum(${sheds.capacityPackets}), 0)::int`,
      kg: sql<number>`coalesce(sum(${sheds.capacityKg}), 0)::float`,
      sheds: sql<number>`count(*)::int`,
    })
    .from(sheds)
    .where(eq(sheds.isActive, true));

  const [occ] = await db
    .select({
      packets: sql<number>`count(*)::int`,
      kg: sql<number>`coalesce(sum(${packets.weightKg}), 0)::float`,
    })
    .from(packets)
    .where(inArray(packets.status, IN_STOCK));

  const [releasedRow] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(packets)
    .where(eq(packets.status, "released"));

  const [farmerRow] = await db.select({ c: sql<number>`count(*)::int` }).from(farmers).where(eq(farmers.isActive, true));
  const [bondRow] = await db
    .select({
      active: sql<number>`count(*) filter (where ${bonds.status} in ('active','partially_released'))::int`,
      pending: sql<number>`count(*) filter (where ${bonds.status} = 'pending')::int`,
      total: sql<number>`count(*)::int`,
    })
    .from(bonds);

  const [todayLoadRow] = await db
    .select({
      packets: sql<number>`coalesce(sum(${loadingRecords.packetCount}), 0)::int`,
      trucks: sql<number>`count(*)::int`,
    })
    .from(loadingRecords)
    .where(and(gte(loadingRecords.loadedAt, startToday), lte(loadingRecords.loadedAt, endToday)));
  const [todayUnloadRow] = await db
    .select({
      packets: sql<number>`coalesce(sum(${unloadingRecords.packetCount}), 0)::int`,
      trucks: sql<number>`count(*)::int`,
    })
    .from(unloadingRecords)
    .where(and(gte(unloadingRecords.releasedAt, startToday), lte(unloadingRecords.releasedAt, endToday)));

  const [truckRow] = await db
    .select({
      entered: sql<number>`count(*)::int`,
      exited: sql<number>`count(*) filter (where ${gateEntries.exitAt} is not null)::int`,
      inside: sql<number>`count(*) filter (where ${gateEntries.status} = 'inside')::int`,
      todayEntered: sql<number>`count(*) filter (where ${gateEntries.entryAt} >= ${startToday} and ${gateEntries.entryAt} <= ${endToday})::int`,
      todayExited: sql<number>`count(*) filter (where ${gateEntries.exitAt} >= ${startToday} and ${gateEntries.exitAt} <= ${endToday})::int`,
    })
    .from(gateEntries);

  const [payRow] = await db
    .select({
      total: sql<number>`coalesce(sum(${payments.amount}), 0)::float`,
      today: sql<number>`coalesce(sum(${payments.amount}) filter (where ${payments.paymentDate} = ${today}), 0)::float`,
      count: sql<number>`count(*)::int`,
    })
    .from(payments);

  const [outRow] = await db
    .select({
      total: sql<number>`coalesce(sum(${invoices.balanceAmount}), 0)::float`,
      invoices: sql<number>`count(*) filter (where ${invoices.balanceAmount} > 0.004)::int`,
    })
    .from(invoices)
    .where(sql`${invoices.status} <> 'cancelled'`);

  const [expenseRow] = await db
    .select({
      total: sql<number>`coalesce(sum(${expenses.amount}), 0)::float`,
      month: sql<number>`coalesce(sum(${expenses.amount}) filter (where to_char(${expenses.expenseDate}, 'YYYY-MM') = ${currentMonth}), 0)::float`,
    })
    .from(expenses);
  const [incomeRow] = await db
    .select({
      total: sql<number>`coalesce(sum(${income.amount}), 0)::float`,
      month: sql<number>`coalesce(sum(${income.amount}) filter (where to_char(${income.incomeDate}, 'YYYY-MM') = ${currentMonth}), 0)::float`,
    })
    .from(income);

  // Loan portfolio: accrued interest is calculated by the loan engine.
  const loanRows = await db.select().from(loans).where(inArray(loans.status, ["active", "overdue"]));
  const loanTxns = loanRows.length ? await db.select().from(loanTransactions).where(inArray(loanTransactions.loanId, loanRows.map((l) => l.id))) : [];
  let loanOutstanding = 0;
  let loanPrincipalOutstanding = 0;
  let loanInterestOutstanding = 0;
  let overdueLoans = 0;
  for (const loan of loanRows) {
    const pos = computeLoanPosition(loan, loanTxns.filter((t) => t.loanId === loan.id), today);
    loanOutstanding += pos.totalOutstanding;
    loanPrincipalOutstanding += pos.principalOutstanding;
    loanInterestOutstanding += pos.interestOutstanding;
    if (pos.isOverdue) overdueLoans++;
  }
  const [loanTotals] = await db
    .select({ disbursed: sql<number>`coalesce(sum(${loans.principalAmount}), 0)::float`, accounts: sql<number>`count(*)::int` })
    .from(loans);

  // Last 6 months for charts
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(currentMonth, -(5 - i)));
  const firstMonth = months[0];
  const monthStartDate = `${firstMonth}-01`;

  const loadingMonth = await db
    .select({
      month: sql<string>`to_char(${loadingRecords.loadedAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`,
      packets: sql<number>`coalesce(sum(${loadingRecords.packetCount}), 0)::int`,
    })
    .from(loadingRecords)
    .where(sql`to_char(${loadingRecords.loadedAt} at time zone 'Asia/Kolkata', 'YYYY-MM') >= ${firstMonth}`)
    .groupBy(sql`to_char(${loadingRecords.loadedAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`);
  const unloadingMonth = await db
    .select({
      month: sql<string>`to_char(${unloadingRecords.releasedAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`,
      packets: sql<number>`coalesce(sum(${unloadingRecords.packetCount}), 0)::int`,
    })
    .from(unloadingRecords)
    .where(sql`to_char(${unloadingRecords.releasedAt} at time zone 'Asia/Kolkata', 'YYYY-MM') >= ${firstMonth}`)
    .groupBy(sql`to_char(${unloadingRecords.releasedAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`);
  const lm = new Map(loadingMonth.map((r) => [r.month, Number(r.packets)]));
  const um = new Map(unloadingMonth.map((r) => [r.month, Number(r.packets)]));
  const monthlyMovement = months.map((m) => ({ month: m, label: monthLabel(m), loading: lm.get(m) ?? 0, unloading: um.get(m) ?? 0 }));

  // Shed-wise occupancy
  const shedRows = await db.select().from(sheds).orderBy(sheds.id);
  const shedOcc = await db
    .select({
      shedId: packets.shedId,
      packets: sql<number>`count(*)::int`,
      kg: sql<number>`coalesce(sum(${packets.weightKg}), 0)::float`,
    })
    .from(packets)
    .where(inArray(packets.status, IN_STOCK))
    .groupBy(packets.shedId);
  const shedMap = new Map(shedOcc.map((r) => [r.shedId, r]));
  const shedOccupancy = shedRows.map((sh) => {
    const o = shedMap.get(sh.id);
    const occupied = Number(o?.packets ?? 0);
    const pct = sh.capacityPackets > 0 ? Math.round((occupied / sh.capacityPackets) * 1000) / 10 : 0;
    return {
      id: sh.id,
      code: sh.code,
      name: sh.name,
      capacityPackets: sh.capacityPackets,
      capacityKg: Number(sh.capacityKg),
      occupiedPackets: occupied,
      occupiedKg: round2(Number(o?.kg ?? 0)),
      pct,
    };
  });

  // Daily movement, last 14 days
  const days = Array.from({ length: 14 }, (_, i) => addDaysStr(today, -(13 - i)));
  const sinceDate = istStartOfDay(days[0]);
  const dailyLoad = await db
    .select({
      day: sql<string>`to_char(${loadingRecords.loadedAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`,
      packets: sql<number>`coalesce(sum(${loadingRecords.packetCount}), 0)::int`,
    })
    .from(loadingRecords)
    .where(gte(loadingRecords.loadedAt, sinceDate))
    .groupBy(sql`to_char(${loadingRecords.loadedAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`);
  const dailyUnload = await db
    .select({
      day: sql<string>`to_char(${unloadingRecords.releasedAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`,
      packets: sql<number>`coalesce(sum(${unloadingRecords.packetCount}), 0)::int`,
    })
    .from(unloadingRecords)
    .where(gte(unloadingRecords.releasedAt, sinceDate))
    .groupBy(sql`to_char(${unloadingRecords.releasedAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`);
  const dl = new Map(dailyLoad.map((r) => [r.day, Number(r.packets)]));
  const du = new Map(dailyUnload.map((r) => [r.day, Number(r.packets)]));
  const dailyMovement = days.map((d) => ({
    date: d,
    label: new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)),
    inbound: dl.get(d) ?? 0,
    outbound: du.get(d) ?? 0,
  }));

  // Monthly income & expenses + collections
  const incomeMonth = await db
    .select({
      month: sql<string>`to_char(${income.incomeDate}, 'YYYY-MM')`,
      amount: sql<number>`coalesce(sum(${income.amount}), 0)::float`,
    })
    .from(income)
    .where(gte(income.incomeDate, monthStartDate))
    .groupBy(sql`to_char(${income.incomeDate}, 'YYYY-MM')`);
  const expenseMonth = await db
    .select({
      month: sql<string>`to_char(${expenses.expenseDate}, 'YYYY-MM')`,
      amount: sql<number>`coalesce(sum(${expenses.amount}), 0)::float`,
    })
    .from(expenses)
    .where(gte(expenses.expenseDate, monthStartDate))
    .groupBy(sql`to_char(${expenses.expenseDate}, 'YYYY-MM')`);
  const paymentMonth = await db
    .select({
      month: sql<string>`to_char(${payments.paymentDate}, 'YYYY-MM')`,
      amount: sql<number>`coalesce(sum(${payments.amount}), 0)::float`,
    })
    .from(payments)
    .where(gte(payments.paymentDate, monthStartDate))
    .groupBy(sql`to_char(${payments.paymentDate}, 'YYYY-MM')`);
  const invoiceMonth = await db
    .select({
      month: sql<string>`to_char(${invoices.invoiceDate}, 'YYYY-MM')`,
      amount: sql<number>`coalesce(sum(${invoices.totalAmount}), 0)::float`,
    })
    .from(invoices)
    .where(and(gte(invoices.invoiceDate, monthStartDate), sql`${invoices.status} <> 'cancelled'`))
    .groupBy(sql`to_char(${invoices.invoiceDate}, 'YYYY-MM')`);
  const im = new Map(incomeMonth.map((r) => [r.month, Number(r.amount)]));
  const em = new Map(expenseMonth.map((r) => [r.month, Number(r.amount)]));
  const pm = new Map(paymentMonth.map((r) => [r.month, Number(r.amount)]));
  const bm = new Map(invoiceMonth.map((r) => [r.month, Number(r.amount)]));
  const monthlyFinance = months.map((m) => ({ month: m, label: monthLabel(m), income: round2(im.get(m) ?? 0), expenses: round2(em.get(m) ?? 0) }));
  const collectionTrend = months.map((m) => ({ month: m, label: monthLabel(m), collected: round2(pm.get(m) ?? 0), billed: round2(bm.get(m) ?? 0) }));

  // Recent activity tables
  const recentBonds = await db
    .select({
      id: bonds.id,
      bondNumber: bonds.bondNumber,
      farmerName: farmers.fullName,
      farmerCode: farmers.farmerCode,
      variety: bonds.variety,
      packetCount: bonds.packetCount,
      depositDate: bonds.depositDate,
      status: bonds.status,
      createdAt: bonds.createdAt,
    })
    .from(bonds)
    .innerJoin(farmers, eq(bonds.farmerId, farmers.id))
    .orderBy(desc(bonds.id))
    .limit(6);

  const recentGate = await db
    .select({
      id: gateEntries.id,
      gateNumber: gateEntries.gateNumber,
      vehicleNumber: gateEntries.vehicleNumber,
      driverName: gateEntries.driverName,
      purpose: gateEntries.purpose,
      entryAt: gateEntries.entryAt,
      exitAt: gateEntries.exitAt,
      status: gateEntries.status,
      packetCount: gateEntries.packetCount,
    })
    .from(gateEntries)
    .orderBy(desc(gateEntries.entryAt), desc(gateEntries.id))
    .limit(6);

  const recentLoading = await db
    .select({
      id: loadingRecords.id,
      loadingNumber: loadingRecords.loadingNumber,
      bondNumber: bonds.bondNumber,
      farmerName: farmers.fullName,
      packetCount: loadingRecords.packetCount,
      totalWeightKg: loadingRecords.totalWeightKg,
      vehicleNumber: loadingRecords.vehicleNumber,
      loadedAt: loadingRecords.loadedAt,
      shedCode: sheds.code,
      chamberCode: chambers.code,
    })
    .from(loadingRecords)
    .innerJoin(bonds, eq(loadingRecords.bondId, bonds.id))
    .innerJoin(farmers, eq(loadingRecords.farmerId, farmers.id))
    .leftJoin(sheds, eq(loadingRecords.shedId, sheds.id))
    .leftJoin(chambers, eq(loadingRecords.chamberId, chambers.id))
    .orderBy(desc(loadingRecords.loadedAt), desc(loadingRecords.id))
    .limit(6);

  const recentUnloading = await db
    .select({
      id: unloadingRecords.id,
      unloadingNumber: unloadingRecords.unloadingNumber,
      bondNumber: bonds.bondNumber,
      farmerName: farmers.fullName,
      packetCount: unloadingRecords.packetCount,
      totalWeightKg: unloadingRecords.totalWeightKg,
      vehicleNumber: unloadingRecords.vehicleNumber,
      releasedAt: unloadingRecords.releasedAt,
      releaseType: unloadingRecords.releaseType,
    })
    .from(unloadingRecords)
    .innerJoin(bonds, eq(unloadingRecords.bondId, bonds.id))
    .innerJoin(farmers, eq(unloadingRecords.farmerId, farmers.id))
    .orderBy(desc(unloadingRecords.releasedAt), desc(unloadingRecords.id))
    .limit(6);

  const pendingPayments = await db
    .select({
      id: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      farmerName: farmers.fullName,
      farmerCode: farmers.farmerCode,
      bondNumber: bonds.bondNumber,
      invoiceDate: invoices.invoiceDate,
      dueDate: invoices.dueDate,
      totalAmount: invoices.totalAmount,
      paidAmount: invoices.paidAmount,
      balanceAmount: invoices.balanceAmount,
      status: invoices.status,
    })
    .from(invoices)
    .innerJoin(farmers, eq(invoices.farmerId, farmers.id))
    .leftJoin(bonds, eq(invoices.bondId, bonds.id))
    .where(and(sql`${invoices.status} in ('unpaid','partial')`, sql`${invoices.balanceAmount} > 0.004`))
    .orderBy(desc(invoices.balanceAmount))
    .limit(6);

  const recentFarmers = await db
    .select({
      id: farmers.id,
      farmerCode: farmers.farmerCode,
      fullName: farmers.fullName,
      mobile: farmers.mobile,
      village: farmers.village,
      district: farmers.district,
      registrationDate: farmers.registrationDate,
      createdAt: farmers.createdAt,
    })
    .from(farmers)
    .orderBy(desc(farmers.id))
    .limit(5);

  const totalCapacityPackets = Number(shedCaps?.packets ?? 0);
  const occupiedPackets = Number(occ?.packets ?? 0);
  const availablePackets = Math.max(0, totalCapacityPackets - occupiedPackets);

  return {
    generatedAt: new Date().toISOString(),
    today,
    kpis: {
      totalCapacityPackets,
      totalCapacityKg: round2(Number(shedCaps?.kg ?? 0)),
      occupiedPackets,
      occupiedKg: round2(Number(occ?.kg ?? 0)),
      remainingPackets: availablePackets,
      remainingKg: round2(Math.max(0, Number(shedCaps?.kg ?? 0) - Number(occ?.kg ?? 0))),
      occupancyPct: totalCapacityPackets > 0 ? Math.round((occupiedPackets / totalCapacityPackets) * 1000) / 10 : 0,
      totalFarmers: Number(farmerRow?.c ?? 0),
      activeBonds: Number(bondRow?.active ?? 0),
      pendingBonds: Number(bondRow?.pending ?? 0),
      totalBonds: Number(bondRow?.total ?? 0),
      storedPackets: occupiedPackets,
      releasedPackets: Number(releasedRow?.c ?? 0),
      todayLoadingPackets: Number(todayLoadRow?.packets ?? 0),
      todayLoadingTrucks: Number(todayLoadRow?.trucks ?? 0),
      todayUnloadingPackets: Number(todayUnloadRow?.packets ?? 0),
      todayUnloadingTrucks: Number(todayUnloadRow?.trucks ?? 0),
      totalTrucksEntered: Number(truckRow?.entered ?? 0),
      totalTrucksExited: Number(truckRow?.exited ?? 0),
      trucksInside: Number(truckRow?.inside ?? 0),
      todayTrucksEntered: Number(truckRow?.todayEntered ?? 0),
      todayTrucksExited: Number(truckRow?.todayExited ?? 0),
      totalCollected: round2(Number(payRow?.total ?? 0)),
      todayCollected: round2(Number(payRow?.today ?? 0)),
      totalPayments: Number(payRow?.count ?? 0),
      totalOutstanding: round2(Number(outRow?.total ?? 0)),
      outstandingInvoices: Number(outRow?.invoices ?? 0),
      totalLoanOutstanding: round2(loanOutstanding),
      loanPrincipalOutstanding: round2(loanPrincipalOutstanding),
      loanInterestOutstanding: round2(loanInterestOutstanding),
      activeLoans: loanRows.length,
      overdueLoans,
      totalLoanDisbursed: round2(Number(loanTotals?.disbursed ?? 0)),
      totalExpenses: round2(Number(expenseRow?.total ?? 0)),
      monthExpenses: round2(Number(expenseRow?.month ?? 0)),
      totalIncome: round2(Number(incomeRow?.total ?? 0)),
      monthIncome: round2(Number(incomeRow?.month ?? 0)),
      totalSheds: Number(shedCaps?.sheds ?? 0),
    },
    charts: {
      monthlyMovement,
      shedOccupancy,
      dailyMovement,
      monthlyFinance,
      collectionTrend,
    },
    tables: {
      recentBonds,
      recentGate,
      recentLoading,
      recentUnloading,
      pendingPayments,
      recentFarmers,
    },
  };
}

export function unusedDashboardImports() {
  return { count, or };
}
