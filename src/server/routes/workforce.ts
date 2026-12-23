import { and, asc, desc, eq, gte, ilike, lte, sql } from "drizzle-orm";
import { attendance, employees, labour, labourRecords, salaryPayments } from "@/db/schema";
import { AppError } from "@/server/errors";
import { emptyToNull, idFrom, jsonData, pagination, parseBody, requirePerm } from "@/server/http";
import type { RouteContext } from "@/server/route-types";
import { logAudit, nextNumber, recordExpense, toDateStr } from "@/server/services/core";
import {
  attendanceSchema,
  employeeSchema,
  labourRecordSchema,
  labourSchema,
  salarySchema,
} from "@/lib/validations";

async function handleEmployees(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("workforce.view");
    const q = params.get("q")?.trim();
    const where = q ? sql`(${employees.fullName} ilike ${`%${q}%`} or ${employees.employeeCode} ilike ${`%${q}%`} or ${employees.designation} ilike ${`%${q}%`})` : undefined;
    const rows = await db
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        fullName: employees.fullName,
        mobile: employees.mobile,
        address: employees.address,
        designation: employees.designation,
        department: employees.department,
        salary: employees.salary,
        joinDate: employees.joinDate,
        isActive: employees.isActive,
        todayAttendance: sql<string | null>`(select attendance.status from attendance where attendance.employee_id = employees.id and attendance.date = ${toDateStr()} limit 1)`,
        paidThisMonth: sql<number>`(select coalesce(sum(salary_payments.amount),0)::float from salary_payments where salary_payments.employee_id = employees.id and salary_payments.month = ${toDateStr().slice(0, 7)})`,
      })
      .from(employees)
      .where(where)
      .orderBy(asc(employees.id));
    return jsonData({ rows, total: rows.length });
  }
  if (method === "POST") {
    const actor = await requirePerm("workforce.manage");
    const input = await parseBody(req, employeeSchema);
    const employeeCode = await nextNumber(db, "employee", "EMP", 3);
    const [emp] = await db.insert(employees).values({ ...emptyToNull(input), employeeCode, fullName: input.fullName }).returning();
    await logAudit(db, actor, "create", "employees", emp.id, `Added employee ${emp.employeeCode} — ${emp.fullName} (${emp.designation})`);
    return jsonData(emp, 201);
  }
  if (path[1] && path[2] === "attendance" && method === "POST") {
    const actor = await requirePerm("workforce.manage");
    const id = idFrom(path[1], "employee");
    const input = await parseBody(req, attendanceSchema);
    const [emp] = await db.select().from(employees).where(eq(employees.id, id)).limit(1);
    if (!emp) throw new AppError(404, "Employee not found");
    const [row] = await db
      .insert(attendance)
      .values({ employeeId: id, date: input.date, status: input.status, notes: input.notes || null })
      .onConflictDoUpdate({ target: [attendance.employeeId, attendance.date], set: { status: input.status, notes: input.notes || null } })
      .returning();
    await logAudit(db, actor, "attendance", "employees", id, `Marked ${emp.fullName} as ${input.status} for ${input.date}`);
    return jsonData(row, 201);
  }
  if (path[1] && path[2] === "salary" && method === "POST") {
    const actor = await requirePerm("workforce.manage");
    const id = idFrom(path[1], "employee");
    const input = await parseBody(req, salarySchema);
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      const [emp] = await tx.select().from(employees).where(eq(employees.id, id)).limit(1);
      if (!emp) throw new AppError(404, "Employee not found");
      const [existing] = await tx
        .select()
        .from(salaryPayments)
        .where(and(eq(salaryPayments.employeeId, id), eq(salaryPayments.month, input.month)))
        .limit(1);
      if (existing) throw new AppError(409, `Salary for ${input.month} has already been paid to ${emp.fullName}`);
      const [sp] = await tx
        .insert(salaryPayments)
        .values({ employeeId: id, month: input.month, amount: input.amount, paidOn: input.paidOn, paymentMethod: input.method, notes: input.notes || null, createdBy: actor.id })
        .returning();
      const exp = await recordExpense(tx, actor, {
        category: "administrative",
        amount: input.amount,
        date: input.paidOn,
        method: input.method,
        payee: emp.fullName,
        description: `Salary for ${input.month} — ${emp.designation} (${emp.employeeCode})`,
        referenceType: "salary_payment",
        referenceId: sp.id,
      });
      await logAudit(tx, actor, "salary", "employees", id, `Paid salary ₹${input.amount} for ${input.month} to ${emp.fullName}`, {
        salaryPaymentId: sp.id,
        expenseId: exp.id,
      });
      return jsonData({ salaryPayment: sp, expense: exp }, 201);
    });
  }
  if (path[1] && method === "PATCH") {
    const actor = await requirePerm("workforce.manage");
    const id = idFrom(path[1], "employee");
    const input = await parseBody(req, employeeSchema.partial().extend({ isActive: (await import("zod")).z.boolean().optional() }));
    const [emp] = await db
      .update(employees)
      .set({ ...emptyToNull(input), updatedAt: new Date() })
      .where(eq(employees.id, id))
      .returning();
    if (!emp) throw new AppError(404, "Employee not found");
    await logAudit(db, actor, "update", "employees", id, `Updated employee ${emp.employeeCode}`);
    return jsonData(emp);
  }
  throw new AppError(405, "Method not allowed");
}

async function handleAttendance(ctx: RouteContext) {
  const { db, method, params } = ctx;
  if (method !== "GET") throw new AppError(405, "Method not allowed");
  await requirePerm("workforce.view");
  const date = params.get("date") || toDateStr();
  const rows = await db
    .select({
      employeeId: employees.id,
      employeeCode: employees.employeeCode,
      fullName: employees.fullName,
      designation: employees.designation,
      department: employees.department,
      status: attendance.status,
      notes: attendance.notes,
      attendanceId: attendance.id,
    })
    .from(employees)
    .leftJoin(attendance, and(eq(attendance.employeeId, employees.id), eq(attendance.date, date)))
    .where(eq(employees.isActive, true))
    .orderBy(asc(employees.id));
  const [summary] = await db
    .select({
      present: sql<number>`count(*) filter (where ${attendance.status} = 'present')::int`,
      absent: sql<number>`count(*) filter (where ${attendance.status} = 'absent')::int`,
      halfDay: sql<number>`count(*) filter (where ${attendance.status} = 'half_day')::int`,
      leave: sql<number>`count(*) filter (where ${attendance.status} = 'leave')::int`,
    })
    .from(attendance)
    .where(eq(attendance.date, date));
  return jsonData({ date, rows, summary });
}

async function handleLabour(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (path[1] === "records") {
    if (method === "GET") {
      await requirePerm("workforce.view");
      const { page, pageSize, offset } = pagination(params, 25, 100);
      const dateFrom = params.get("dateFrom");
      const dateTo = params.get("dateTo");
      const labourId = Number(params.get("labourId") ?? 0);
      const paid = params.get("paid");
      const conds = [];
      if (dateFrom) conds.push(gte(labourRecords.workDate, dateFrom));
      if (dateTo) conds.push(lte(labourRecords.workDate, dateTo));
      if (labourId) conds.push(eq(labourRecords.labourId, labourId));
      if (paid === "paid") conds.push(sql`${labourRecords.amountPaid} >= ${labourRecords.wageAmount}`);
      if (paid === "pending") conds.push(sql`${labourRecords.amountPaid} < ${labourRecords.wageAmount}`);
      const where = conds.length ? and(...conds) : undefined;
      const rows = await db
        .select({
          id: labourRecords.id,
          labourId: labourRecords.labourId,
          labourCode: labour.labourCode,
          labourName: labour.fullName,
          workDate: labourRecords.workDate,
          workType: labourRecords.workType,
          wageAmount: labourRecords.wageAmount,
          amountPaid: labourRecords.amountPaid,
          paidAt: labourRecords.paidAt,
          paymentMethod: labourRecords.paymentMethod,
          remarks: labourRecords.remarks,
          referenceType: labourRecords.referenceType,
          referenceId: labourRecords.referenceId,
        })
        .from(labourRecords)
        .innerJoin(labour, eq(labourRecords.labourId, labour.id))
        .where(where)
        .orderBy(desc(labourRecords.workDate), desc(labourRecords.id))
        .limit(pageSize)
        .offset(offset);
      const [cnt] = await db.select({ c: sql<number>`count(*)::int` }).from(labourRecords).where(where);
      const [pendingRow] = await db
        .select({ pending: sql<number>`coalesce(sum(${labourRecords.wageAmount} - ${labourRecords.amountPaid}),0)::float` })
        .from(labourRecords)
        .where(where);
      return jsonData({ rows, total: Number(cnt?.c ?? 0), pendingAmount: Number(pendingRow?.pending ?? 0), page, pageSize });
    }
    if (method === "POST" && path[2] && path[3] === "pay") {
      const actor = await requirePerm("workforce.manage");
      const id = idFrom(path[2], "labour record");
      return db.transaction(async (rawTx) => {
        const tx = rawTx as unknown as typeof db;
        const [rec] = await tx.select().from(labourRecords).where(eq(labourRecords.id, id)).for("update");
        if (!rec) throw new AppError(404, "Labour record not found");
        if (Number(rec.amountPaid) >= Number(rec.wageAmount)) throw new AppError(409, "This labour payment is already settled");
        const [lab] = await tx.select().from(labour).where(eq(labour.id, rec.labourId)).limit(1);
        let method = "cash";
        try {
          const body = (await req.json()) as { method?: string };
          if (body?.method) method = String(body.method);
        } catch {
          method = "cash";
        }
        const [updated] = await tx
          .update(labourRecords)
          .set({ amountPaid: rec.wageAmount, paidAt: new Date(), paymentMethod: method })
          .where(eq(labourRecords.id, id))
          .returning();
        const exp = await recordExpense(tx, actor, {
          category: "labour",
          amount: Number(rec.wageAmount) - Number(rec.amountPaid),
          date: toDateStr(),
          method,
          payee: lab?.fullName ?? "Labour",
          description: `${rec.workType} labour wage — ${lab?.labourCode ?? "LAB"} (${rec.workDate})`,
          referenceType: "labour_payment",
          referenceId: rec.id,
        });
        await logAudit(tx, actor, "payment", "labour_records", id, `Paid labour wage ₹${Number(rec.wageAmount) - Number(rec.amountPaid)} to ${lab?.fullName ?? "labourer"}`);
        return jsonData({ record: updated, expense: exp });
      });
    }
    if (method === "POST" && !path[2]) {
      const actor = await requirePerm("workforce.manage");
      const input = await parseBody(req, labourRecordSchema);
      const [lab] = await db.select().from(labour).where(eq(labour.id, input.labourId)).limit(1);
      if (!lab) throw new AppError(400, "Selected labourer was not found");
      const [rec] = await db
        .insert(labourRecords)
        .values({
          labourId: input.labourId,
          workDate: input.workDate,
          workType: input.workType,
          wageAmount: input.wageAmount,
          amountPaid: 0,
          remarks: input.remarks || null,
          createdBy: actor.id,
        })
        .returning();
      await logAudit(db, actor, "create", "labour_records", rec.id, `Recorded ${input.workType} work for ${lab.fullName} on ${input.workDate}`);
      return jsonData(rec, 201);
    }
    throw new AppError(405, "Method not allowed");
  }

  if (method === "GET") {
    await requirePerm("workforce.view");
    const rows = await db
      .select({
        id: labour.id,
        labourCode: labour.labourCode,
        fullName: labour.fullName,
        mobile: labour.mobile,
        address: labour.address,
        labourType: labour.labourType,
        dailyWage: labour.dailyWage,
        joinDate: labour.joinDate,
        isActive: labour.isActive,
        pendingWages: sql<number>`(select coalesce(sum(lr.wage_amount - lr.amount_paid),0)::float from labour_records lr where lr.labour_id = labour.id)`,
        totalPaid: sql<number>`(select coalesce(sum(lr.amount_paid),0)::float from labour_records lr where lr.labour_id = labour.id)`,
      })
      .from(labour)
      .orderBy(asc(labour.id));
    void params;
    return jsonData({ rows, total: rows.length });
  }
  if (method === "POST") {
    const actor = await requirePerm("workforce.manage");
    const input = await parseBody(req, labourSchema);
    const labourCode = await nextNumber(db, "labour", "LAB", 3);
    const [row] = await db.insert(labour).values({ ...emptyToNull(input), labourCode, fullName: input.fullName }).returning();
    await logAudit(db, actor, "create", "labour", row.id, `Registered labourer ${row.labourCode} — ${row.fullName}`);
    return jsonData(row, 201);
  }
  if (path[1] && method === "PATCH") {
    const actor = await requirePerm("workforce.manage");
    const id = idFrom(path[1], "labour");
    const { z } = await import("zod");
    const input = await parseBody(req, labourSchema.partial().extend({ isActive: z.boolean().optional() }));
    const [row] = await db.update(labour).set({ ...emptyToNull(input), updatedAt: new Date() }).where(eq(labour.id, id)).returning();
    if (!row) throw new AppError(404, "Labourer not found");
    await logAudit(db, actor, "update", "labour", id, `Updated labourer ${row.labourCode}`);
    return jsonData(row);
  }
  throw new AppError(405, "Method not allowed");
}

export const WORKFORCE_RESOURCES = new Set(["employees", "attendance", "labour"]);

export async function handleWorkforceRoutes(ctx: RouteContext) {
  switch (ctx.path[0]) {
    case "employees": return handleEmployees(ctx);
    case "attendance": return handleAttendance(ctx);
    case "labour": return handleLabour(ctx);
    default: throw new AppError(404, "API route not found");
  }
}
