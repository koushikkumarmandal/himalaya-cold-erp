import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import {
  bondClaims,
  bonds,
  chambers,
  farmers,
  gateEntries,
  gatepassBonds,
  gatepasses,
  gatepassVerifications,
  inventoryMovements,
  invoiceItems,
  invoices,
  loadingRecords,
  packets,
  payments,
  receipts,
  seasons,
  shedAllocations,
  sheds,
  storageLocations,
  trucks,
  unloadingRecords,
  users,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import { emptyToNull, idFrom, jsonData, pagination, parseBody, requirePerm } from "@/server/http";
import type { RouteContext } from "@/server/route-types";
import { logAudit, nextNumber, notify, fyCode, toDateStr } from "@/server/services/core";
import { cancelBond, createBond, updateBond } from "@/server/services/bonds";
import {
  IN_STOCK,
  createLoading,
  createUnloading,
  markPackets,
  transferPackets,
} from "@/server/services/inventory";
import {
  buildUpiUri,
  cancelShedAllocation,
  createShedAllocation,
  markShedAllocationPaid,
} from "@/server/services/shed-allocations";
import { getSettings } from "@/server/services/core";
import { createBondClaim, recordClaimPayment } from "@/server/services/claims";
import {
  approveGatepassExit,
  cancelGatepass,
  createGatepass,
  getGatepassDetail,
  lookupGatepassByCode,
  rejectGatepassExit,
} from "@/server/services/gatepasses";
import {
  bondClaimSchema,
  bondSchema,
  bondUpdateSchema,
  claimPaymentSchema,
  gateEntrySchema,
  gatepassCreateSchema,
  gatepassRejectSchema,
  loadingSchema,
  packetMarkSchema,
  shedAllocationSchema,
  transferSchema,
  unloadingSchema,
} from "@/lib/validations";
import { istEndOfDay, istStartOfDay } from "@/lib/dates";

/* -------------------------------- Bonds --------------------------------- */
async function handleBonds(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("bonds.view");
    if (path[1]) {
      const id = idFrom(path[1], "bond");
      const [row] = await db
        .select({
          bond: bonds,
          farmer: farmers,
          season: seasons,
          shedCode: sheds.code,
          shedName: sheds.name,
          chamberCode: chambers.code,
          chamberName: chambers.name,
          locationFloor: storageLocations.floor,
          locationRow: storageLocations.rowLabel,
        })
        .from(bonds)
        .innerJoin(farmers, eq(bonds.farmerId, farmers.id))
        .innerJoin(seasons, eq(bonds.seasonId, seasons.id))
        .leftJoin(sheds, eq(bonds.shedId, sheds.id))
        .leftJoin(chambers, eq(bonds.chamberId, chambers.id))
        .leftJoin(storageLocations, eq(bonds.locationId, storageLocations.id))
        .where(eq(bonds.id, id))
        .limit(1);
      if (!row) throw new AppError(404, "Bond not found");
      const [invoice] = await db.select().from(invoices).where(eq(invoices.bondId, id)).limit(1);
      const items = invoice ? await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, invoice.id)) : [];
      const bondPayments = await db
        .select({ payment: payments, receiptNumber: receipts.receiptNumber, receiptId: receipts.id, receiptType: receipts.type })
        .from(payments)
        .leftJoin(receipts, eq(receipts.paymentId, payments.id))
        .where(eq(payments.bondId, id))
        .orderBy(desc(payments.paymentDate), desc(payments.id));
      const loading = await db
        .select({ record: loadingRecords, shedCode: sheds.code, chamberCode: chambers.code })
        .from(loadingRecords)
        .leftJoin(sheds, eq(loadingRecords.shedId, sheds.id))
        .leftJoin(chambers, eq(loadingRecords.chamberId, chambers.id))
        .where(eq(loadingRecords.bondId, id))
        .orderBy(desc(loadingRecords.loadedAt));
      const unloading = await db.select().from(unloadingRecords).where(eq(unloadingRecords.bondId, id)).orderBy(desc(unloadingRecords.releasedAt));
      const statusRows = await db
        .select({ status: packets.status, c: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${packets.weightKg}),0)::float` })
        .from(packets)
        .where(eq(packets.bondId, id))
        .groupBy(packets.status);
      const packetStats = { stored: 0, transferred: 0, released: 0, damaged: 0, missing: 0 } as Record<string, number>;
      for (const r of statusRows) packetStats[r.status] = Number(r.c);
      const claimsList = await db
        .select({
          claim: bondClaims,
          shedCode: sheds.code,
          shedName: sheds.name,
        })
        .from(bondClaims)
        .innerJoin(sheds, eq(bondClaims.shedId, sheds.id))
        .where(eq(bondClaims.bondId, id))
        .orderBy(desc(bondClaims.createdAt));
      const gpList = await db
        .select({
          gatepass: gatepasses,
          packetQuantity: gatepassBonds.packetQuantity,
        })
        .from(gatepassBonds)
        .innerJoin(gatepasses, eq(gatepassBonds.gatepassId, gatepasses.id))
        .where(eq(gatepassBonds.bondId, id))
        .orderBy(desc(gatepasses.createdAt));
      return jsonData({
        bond: row.bond,
        farmer: row.farmer,
        season: row.season,
        placement: {
          shedCode: row.shedCode,
          shedName: row.shedName,
          chamberCode: row.chamberCode,
          chamberName: row.chamberName,
          locationFloor: row.locationFloor,
          locationRow: row.locationRow,
        },
        invoice: invoice ?? null,
        invoiceItems: items,
        payments: bondPayments,
        claims: claimsList,
        gatepasses: gpList,
        loading,
        unloading,
        packetStats,
        availablePackets: packetStats.stored + packetStats.transferred,
        unclaimedPackets: Math.max(0, Number(row.bond.packetCount) - Number(row.bond.claimedPackets)),
        storedPackets: Math.max(0, Number(row.bond.claimedPackets) - Number(row.bond.dispatchedPackets)),
      });
    }

    const { page, pageSize, offset } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const seasonId = Number(params.get("seasonId") ?? 0);
    const farmerId = Number(params.get("farmerId") ?? 0);
    const status = params.get("status");
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(bonds.bondNumber, like), ilike(farmers.fullName, like), ilike(farmers.farmerCode, like), ilike(farmers.mobile, like), ilike(bonds.variety, like)));
    }
    if (seasonId) conds.push(eq(bonds.seasonId, seasonId));
    if (farmerId) conds.push(eq(bonds.farmerId, farmerId));
    if (status === "active") conds.push(inArray(bonds.status, ["active", "partially_released"]));
    else if (status && status !== "all") conds.push(eq(bonds.status, status as typeof bonds.$inferSelect.status));
    const where = conds.length ? and(...conds) : undefined;
    const joined = () =>
      db
        .select({
          id: bonds.id,
          bondNumber: bonds.bondNumber,
          farmerId: bonds.farmerId,
          farmerName: farmers.fullName,
          farmerCode: farmers.farmerCode,
          farmerMobile: farmers.mobile,
          seasonId: bonds.seasonId,
          seasonName: seasons.name,
          variety: bonds.variety,
          depositDate: bonds.depositDate,
          packetCount: bonds.packetCount,
          packetWeightKg: bonds.packetWeightKg,
          totalWeightKg: bonds.totalWeightKg,
          storageRate: bonds.storageRate,
          storageCharges: bonds.storageCharges,
          discount: bonds.discount,
          advanceAmount: bonds.advanceAmount,
          receivedPackets: bonds.receivedPackets,
          releasedPackets: bonds.releasedPackets,
          damagedPackets: bonds.damagedPackets,
          missingPackets: bonds.missingPackets,
          remainingPackets: bonds.remainingPackets,
          status: bonds.status,
          createdAt: bonds.createdAt,
          invoiceId: invoices.id,
          invoiceNumber: invoices.invoiceNumber,
          invoiceTotal: invoices.totalAmount,
          invoicePaid: invoices.paidAmount,
          invoiceBalance: invoices.balanceAmount,
          invoiceStatus: invoices.status,
          shedCode: sheds.code,
          chamberCode: chambers.code,
        })
        .from(bonds)
        .innerJoin(farmers, eq(bonds.farmerId, farmers.id))
        .innerJoin(seasons, eq(bonds.seasonId, seasons.id))
        .leftJoin(invoices, eq(invoices.bondId, bonds.id))
        .leftJoin(sheds, eq(bonds.shedId, sheds.id))
        .leftJoin(chambers, eq(bonds.chamberId, chambers.id));
    const rows = await joined().where(where).orderBy(desc(bonds.id)).limit(pageSize).offset(offset);
    const [cnt] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(bonds)
      .innerJoin(farmers, eq(bonds.farmerId, farmers.id))
      .where(where);
    return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize });
  }

  if (method === "POST") {
    const actor = await requirePerm("bonds.create");
    const input = await parseBody(req, bondSchema);
    const result = await createBond(db, actor, {
      ...emptyToNull(input),
      depositDate: input.depositDate,
      shedId: input.shedId || null,
      chamberId: input.chamberId || null,
      locationId: input.locationId || null,
    } as Parameters<typeof createBond>[2]);
    return jsonData(result, 201);
  }

  if (path[1] && path[2] === "cancel" && method === "POST") {
    const actor = await requirePerm("bonds.cancel");
    const id = idFrom(path[1], "bond");
    return jsonData(await cancelBond(db, actor, id));
  }

  if (path[1] && method === "PATCH") {
    const actor = await requirePerm("bonds.edit");
    const id = idFrom(path[1], "bond");
    const input = await parseBody(req, bondUpdateSchema);
    const result = await updateBond(db, actor, id, {
      ...emptyToNull(input),
      shedId: input.shedId === undefined ? undefined : input.shedId || null,
      chamberId: input.chamberId === undefined ? undefined : input.chamberId || null,
      locationId: input.locationId === undefined ? undefined : input.locationId || null,
    });
    return jsonData(result);
  }
  throw new AppError(405, "Method not allowed");
}


/* ------------------------------- Loading -------------------------------- */
async function handleLoading(ctx: RouteContext) {
  const { db, method, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("loading.view");
    const { page, pageSize, offset } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const dateFrom = params.get("dateFrom");
    const dateTo = params.get("dateTo");
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(loadingRecords.loadingNumber, like), ilike(loadingRecords.vehicleNumber, like), ilike(bonds.bondNumber, like), ilike(farmers.fullName, like), ilike(farmers.farmerCode, like)));
    }
    if (dateFrom) conds.push(gte(loadingRecords.loadedAt, istStartOfDay(dateFrom)));
    if (dateTo) conds.push(lte(loadingRecords.loadedAt, istEndOfDay(dateTo)));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        id: loadingRecords.id,
        loadingNumber: loadingRecords.loadingNumber,
        bondId: loadingRecords.bondId,
        bondNumber: bonds.bondNumber,
        farmerId: loadingRecords.farmerId,
        farmerName: farmers.fullName,
        farmerCode: farmers.farmerCode,
        variety: loadingRecords.variety,
        packetCount: loadingRecords.packetCount,
        packetWeightKg: loadingRecords.packetWeightKg,
        totalWeightKg: loadingRecords.totalWeightKg,
        vehicleNumber: loadingRecords.vehicleNumber,
        driverName: loadingRecords.driverName,
        driverMobile: loadingRecords.driverMobile,
        truckOwner: loadingRecords.truckOwner,
        shedCode: sheds.code,
        chamberCode: chambers.code,
        floor: storageLocations.floor,
        rowLabel: storageLocations.rowLabel,
        loadingCharges: loadingRecords.loadingCharges,
        labourCharges: loadingRecords.labourCharges,
        labourDetails: loadingRecords.labourDetails,
        supervisor: loadingRecords.supervisor,
        remarks: loadingRecords.remarks,
        photoUrl: loadingRecords.photoUrl,
        loadedAt: loadingRecords.loadedAt,
      })
      .from(loadingRecords)
      .innerJoin(bonds, eq(loadingRecords.bondId, bonds.id))
      .innerJoin(farmers, eq(loadingRecords.farmerId, farmers.id))
      .leftJoin(sheds, eq(loadingRecords.shedId, sheds.id))
      .leftJoin(chambers, eq(loadingRecords.chamberId, chambers.id))
      .leftJoin(storageLocations, eq(loadingRecords.locationId, storageLocations.id))
      .where(where)
      .orderBy(desc(loadingRecords.loadedAt), desc(loadingRecords.id))
      .limit(pageSize)
      .offset(offset);
    const [cnt] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(loadingRecords)
      .innerJoin(bonds, eq(loadingRecords.bondId, bonds.id))
      .innerJoin(farmers, eq(loadingRecords.farmerId, farmers.id))
      .where(where);
    return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize });
  }
  if (method === "POST") {
    const actor = await requirePerm("loading.create");
    const input = await parseBody(req, loadingSchema);
    const result = await createLoading(db, actor, {
      ...emptyToNull(input),
      locationId: input.locationId || null,
    } as Parameters<typeof createLoading>[2]);
    return jsonData(result, 201);
  }
  throw new AppError(405, "Method not allowed");
}

/* ------------------------------ Unloading ------------------------------- */
async function handleUnloading(ctx: RouteContext) {
  const { db, method, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("unloading.view");
    const { page, pageSize, offset } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const dateFrom = params.get("dateFrom");
    const dateTo = params.get("dateTo");
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(unloadingRecords.unloadingNumber, like), ilike(unloadingRecords.vehicleNumber, like), ilike(bonds.bondNumber, like), ilike(farmers.fullName, like), ilike(farmers.farmerCode, like)));
    }
    if (dateFrom) conds.push(gte(unloadingRecords.releasedAt, istStartOfDay(dateFrom)));
    if (dateTo) conds.push(lte(unloadingRecords.releasedAt, istEndOfDay(dateTo)));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        id: unloadingRecords.id,
        unloadingNumber: unloadingRecords.unloadingNumber,
        bondId: unloadingRecords.bondId,
        bondNumber: bonds.bondNumber,
        farmerId: unloadingRecords.farmerId,
        farmerName: farmers.fullName,
        farmerCode: farmers.farmerCode,
        releaseType: unloadingRecords.releaseType,
        packetCount: unloadingRecords.packetCount,
        totalWeightKg: unloadingRecords.totalWeightKg,
        vehicleNumber: unloadingRecords.vehicleNumber,
        driverName: unloadingRecords.driverName,
        driverMobile: unloadingRecords.driverMobile,
        labourCharges: unloadingRecords.labourCharges,
        transportCharges: unloadingRecords.transportCharges,
        totalCharges: unloadingRecords.totalCharges,
        labourDetails: unloadingRecords.labourDetails,
        supervisor: unloadingRecords.supervisor,
        releaseAuthorizedBy: unloadingRecords.releaseAuthorizedBy,
        paymentVerified: unloadingRecords.paymentVerified,
        remarks: unloadingRecords.remarks,
        releasedAt: unloadingRecords.releasedAt,
      })
      .from(unloadingRecords)
      .innerJoin(bonds, eq(unloadingRecords.bondId, bonds.id))
      .innerJoin(farmers, eq(unloadingRecords.farmerId, farmers.id))
      .where(where)
      .orderBy(desc(unloadingRecords.releasedAt), desc(unloadingRecords.id))
      .limit(pageSize)
      .offset(offset);
    const [cnt] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(unloadingRecords)
      .innerJoin(bonds, eq(unloadingRecords.bondId, bonds.id))
      .innerJoin(farmers, eq(unloadingRecords.farmerId, farmers.id))
      .where(where);
    return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize });
  }
  if (method === "POST") {
    const actor = await requirePerm("unloading.create");
    const input = await parseBody(req, unloadingSchema);
    const result = await createUnloading(db, actor, emptyToNull(input) as Parameters<typeof createUnloading>[2]);
    return jsonData(result, 201);
  }
  throw new AppError(405, "Method not allowed");
}

async function gateDetailByWhere(db: RouteContext["db"], where: ReturnType<typeof eq> | ReturnType<typeof or>) {
  const [row] = await db
    .select({
      gate: gateEntries,
      farmerName: farmers.fullName,
      farmerCode: farmers.farmerCode,
      farmerMobile: farmers.mobile,
      bondNumber: bonds.bondNumber,
      bondVariety: bonds.variety,
      bondPackets: bonds.packetCount,
    })
    .from(gateEntries)
    .leftJoin(farmers, eq(gateEntries.farmerId, farmers.id))
    .leftJoin(bonds, eq(gateEntries.bondId, bonds.id))
    .where(where)
    .limit(1);
  if (!row) return null;
  const settings = await getSettings(db);
  const bill = Number(row.gate.billAmount ?? 0);
  const upiUri = buildUpiUri({
    upiId: settings.upiId,
    payeeName: settings.companyName,
    amount: bill,
    note: `${row.gate.gateNumber} ${row.gate.vehicleNumber}`,
  });
  return { ...row, upiUri, companyUpiId: settings.upiId };
}

/* --------------------------------- Gate --------------------------------- */
async function handleGate(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("gate.view");
    if (path[1] === "lookup") {
      const raw = (params.get("code") ?? "").trim();
      if (!raw) throw new AppError(400, "Enter or scan a gate pass QR code or gate number");
      const cleaned = raw.replace(/^COLDERP\|GATE\|/i, "").split("|")[0].trim();
      const numId = /^\d+$/.test(cleaned) ? Number(cleaned) : 0;
      const where = numId
        ? or(eq(gateEntries.id, numId), eq(gateEntries.gateNumber, cleaned))
        : eq(gateEntries.gateNumber, cleaned.toUpperCase());
      const detail = await gateDetailByWhere(db, where);
      if (!detail) throw new AppError(404, `No gate pass found for "${cleaned}"`);
      return jsonData(detail);
    }
    const { page, pageSize, offset } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const status = params.get("status");
    const dateFrom = params.get("dateFrom");
    const dateTo = params.get("dateTo");
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(gateEntries.gateNumber, like), ilike(gateEntries.vehicleNumber, like), ilike(gateEntries.driverName, like), ilike(farmers.fullName, like), ilike(bonds.bondNumber, like)));
    }
    if (status === "inside" || status === "exited") conds.push(eq(gateEntries.status, status));
    if (dateFrom) conds.push(gte(gateEntries.entryAt, istStartOfDay(dateFrom)));
    if (dateTo) conds.push(lte(gateEntries.entryAt, istEndOfDay(dateTo)));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        id: gateEntries.id,
        gateNumber: gateEntries.gateNumber,
        vehicleNumber: gateEntries.vehicleNumber,
        driverName: gateEntries.driverName,
        driverMobile: gateEntries.driverMobile,
        purpose: gateEntries.purpose,
        farmerId: gateEntries.farmerId,
        farmerName: farmers.fullName,
        farmerCode: farmers.farmerCode,
        vendorName: gateEntries.vendorName,
        bondId: gateEntries.bondId,
        bondNumber: bonds.bondNumber,
        packetCount: gateEntries.packetCount,
        billAmount: gateEntries.billAmount,
        paymentStatus: gateEntries.paymentStatus,
        securityStaff: gateEntries.securityStaff,
        entryAt: gateEntries.entryAt,
        exitAt: gateEntries.exitAt,
        status: gateEntries.status,
        verificationStatus: gateEntries.verificationStatus,
        verifiedAt: gateEntries.verifiedAt,
        remarks: gateEntries.remarks,
      })
      .from(gateEntries)
      .leftJoin(farmers, eq(gateEntries.farmerId, farmers.id))
      .leftJoin(bonds, eq(gateEntries.bondId, bonds.id))
      .where(where)
      .orderBy(desc(gateEntries.entryAt), desc(gateEntries.id))
      .limit(pageSize)
      .offset(offset);
    const [cnt] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(gateEntries)
      .leftJoin(farmers, eq(gateEntries.farmerId, farmers.id))
      .leftJoin(bonds, eq(gateEntries.bondId, bonds.id))
      .where(where);
    return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize });
  }

  if (method === "POST" && !path[1]) {
    const actor = await requirePerm("gate.manage");
    const input = await parseBody(req, gateEntrySchema);
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      if (input.farmerId) {
        const [f] = await tx.select({ id: farmers.id }).from(farmers).where(eq(farmers.id, input.farmerId)).limit(1);
        if (!f) throw new AppError(400, "Selected farmer was not found");
      }
      if (input.bondId) {
        const [b] = await tx.select({ id: bonds.id, farmerId: bonds.farmerId }).from(bonds).where(eq(bonds.id, input.bondId)).limit(1);
        if (!b) throw new AppError(400, "Selected bond was not found");
        if (input.farmerId && b.farmerId !== input.farmerId) throw new AppError(400, "Bond does not belong to the selected farmer");
      }
      const reg = input.vehicleNumber.trim().toUpperCase();
      let [truck] = await tx.select().from(trucks).where(eq(trucks.registrationNumber, reg)).limit(1);
      if (!truck) {
        [truck] = await tx
          .insert(trucks)
          .values({ registrationNumber: reg, vehicleType: input.vehicleType || "Truck", ownerName: input.ownerName || null, ownerMobile: input.driverMobile || null })
          .returning();
      }
      const fy = fyCode(toDateStr());
      const gateNumber = await nextNumber(tx, `gate:${fy}`, `GATE-${fy}`, 5);
      const [entry] = await tx
        .insert(gateEntries)
        .values({
          gateNumber,
          truckId: truck.id,
          vehicleNumber: reg,
          driverName: input.driverName || null,
          driverMobile: input.driverMobile || null,
          purpose: input.purpose,
          farmerId: input.farmerId || null,
          vendorName: input.vendorName || null,
          bondId: input.bondId || null,
          packetCount: input.packetCount,
          billAmount: input.billAmount ?? 0,
          paymentStatus: input.paymentStatus ?? "pending",
          securityStaff: input.securityStaff || actor.name,
          entryAt: new Date(),
          status: "inside",
          verificationStatus: "pending",
          remarks: input.remarks || null,
          createdBy: actor.id,
        })
        .returning();
      await logAudit(tx, actor, "entry", "gate", entry.id, `Truck ${reg} entered at gate (${gateNumber})`);
      return jsonData(entry, 201);
    });
  }

  if (method === "POST" && path[1] && path[2] === "exit") {
    const actor = await requirePerm("gate.manage");
    const id = idFrom(path[1], "gate entry");
    const [entry] = await db.select().from(gateEntries).where(eq(gateEntries.id, id)).for("update");
    if (!entry) throw new AppError(404, "Gate entry not found");
    if (entry.status === "exited") throw new AppError(409, "Truck has already exited");
    const [updated] = await db
      .update(gateEntries)
      .set({ exitAt: new Date(), status: "exited" })
      .where(eq(gateEntries.id, id))
      .returning();
    await logAudit(db, actor, "exit", "gate", id, `Truck ${entry.vehicleNumber} exited gate (${entry.gateNumber})`);
    await notify(db, {
      title: "Truck exited",
      message: `${entry.vehicleNumber} exited through gate ${entry.gateNumber}.`,
      type: "info",
      link: "/gate",
    });
    return jsonData(updated);
  }

  if (method === "POST" && path[1] && path[2] === "verify") {
    const actor = await requirePerm("gate.manage");
    const id = idFrom(path[1], "gate entry");
    const [entry] = await db.select().from(gateEntries).where(eq(gateEntries.id, id)).for("update");
    if (!entry) throw new AppError(404, "Gate pass not found");
    if (entry.verificationStatus === "verified") {
      const detail = await gateDetailByWhere(db, eq(gateEntries.id, id));
      return jsonData(detail);
    }
    await db
      .update(gateEntries)
      .set({
        verificationStatus: "verified",
        verifiedAt: new Date(),
        verifiedBy: actor.id,
      })
      .where(eq(gateEntries.id, id));
    await logAudit(
      db,
      actor,
      "verify",
      "gate",
      id,
      `Verified gate pass ${entry.gateNumber} for truck ${entry.vehicleNumber} (${entry.packetCount} packets)`,
    );
    await notify(db, {
      title: "Gate pass verified",
      message: `Gate pass ${entry.gateNumber} (${entry.vehicleNumber}) verified by ${actor.name}.`,
      type: "success",
      link: "/gate-verify",
    });
    const detail = await gateDetailByWhere(db, eq(gateEntries.id, id));
    return jsonData(detail);
  }
  throw new AppError(405, "Method not allowed");
}

async function handleTrucks(ctx: RouteContext) {
  await requirePerm("gate.view");
  const rows = await ctx.db
    .select({
      id: trucks.id,
      registrationNumber: trucks.registrationNumber,
      vehicleType: trucks.vehicleType,
      ownerName: trucks.ownerName,
      ownerMobile: trucks.ownerMobile,
      capacityKg: trucks.capacityKg,
      capacityPackets: trucks.capacityPackets,
      isActive: trucks.isActive,
      totalTrips: sql<number>`(select count(*)::int from gate_entries where gate_entries.truck_id = trucks.id)`,
      lastEntryAt: sql<string | null>`(select max(gate_entries.entry_at)::text from gate_entries where gate_entries.truck_id = trucks.id)`,
    })
    .from(trucks)
    .orderBy(asc(trucks.registrationNumber));
  return jsonData(rows);
}

/* ------------------------------- Packets -------------------------------- */
async function packetDetail(db: RouteContext["db"], id: number) {
  const [row] = await db
    .select({
      packet: packets,
      farmerName: farmers.fullName,
      farmerCode: farmers.farmerCode,
      farmerMobile: farmers.mobile,
      bondNumber: bonds.bondNumber,
      bondStatus: bonds.status,
      seasonName: seasons.name,
      shedCode: sheds.code,
      shedName: sheds.name,
      chamberCode: chambers.code,
      chamberName: chambers.name,
    })
    .from(packets)
    .innerJoin(farmers, eq(packets.farmerId, farmers.id))
    .innerJoin(bonds, eq(packets.bondId, bonds.id))
    .innerJoin(seasons, eq(packets.seasonId, seasons.id))
    .leftJoin(sheds, eq(packets.shedId, sheds.id))
    .leftJoin(chambers, eq(packets.chamberId, chambers.id))
    .where(eq(packets.id, id))
    .limit(1);
  if (!row) throw new AppError(404, "Packet not found");
  const movements = await db
    .select()
    .from(inventoryMovements)
    .where(eq(inventoryMovements.packetId, id))
    .orderBy(desc(inventoryMovements.createdAt), desc(inventoryMovements.id));
  return { ...row, movements };
}

async function handlePackets(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("packets.view");
    if (path[1] === "stats") {
      const seasonId = Number(params.get("seasonId") ?? 0);
      const where = seasonId ? and(eq(packets.seasonId, seasonId)) : undefined;
      const rows = await db
        .select({ status: packets.status, c: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${packets.weightKg}),0)::float` })
        .from(packets)
        .where(where)
        .groupBy(packets.status);
      const byStatus: Record<string, { packets: number; kg: number }> = {
        stored: { packets: 0, kg: 0 }, transferred: { packets: 0, kg: 0 }, released: { packets: 0, kg: 0 }, damaged: { packets: 0, kg: 0 }, missing: { packets: 0, kg: 0 },
      };
      let total = 0;
      for (const r of rows) {
        byStatus[r.status] = { packets: Number(r.c), kg: Number(r.kg) };
        total += Number(r.c);
      }
      return jsonData({
        byStatus,
        total,
        inStock: { packets: byStatus.stored.packets + byStatus.transferred.packets, kg: byStatus.stored.kg + byStatus.transferred.kg },
      });
    }
    if (path[1] === "scan") {
      const raw = (params.get("code") ?? "").trim();
      if (!raw) throw new AppError(400, "Enter or scan a packet QR code");
      const code = raw.replace(/^COLDERP\|PKT\|/, "").trim();
      const [p] = await db.select({ id: packets.id }).from(packets).where(or(eq(packets.packetCode, code), eq(packets.qrCode, raw))).limit(1);
      if (!p) throw new AppError(404, `No packet found for code ${code}`);
      return jsonData(await packetDetail(db, p.id));
    }
    if (path[1]) {
      const id = idFrom(path[1], "packet");
      return jsonData(await packetDetail(db, id));
    }

    const { page, pageSize, offset } = pagination(params, 25);
    const q = params.get("q")?.trim();
    const status = params.get("status");
    const bondId = Number(params.get("bondId") ?? 0);
    const seasonId = Number(params.get("seasonId") ?? 0);
    const shedId = Number(params.get("shedId") ?? 0);
    const chamberId = Number(params.get("chamberId") ?? 0);
    const variety = params.get("variety")?.trim();
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(packets.packetCode, like), ilike(packets.qrCode, like), ilike(bonds.bondNumber, like), ilike(farmers.fullName, like), ilike(farmers.farmerCode, like), ilike(farmers.mobile, like)));
    }
    if (status === "in_stock") conds.push(inArray(packets.status, IN_STOCK));
    else if (status && status !== "all") conds.push(eq(packets.status, status as typeof packets.$inferSelect.status));
    if (bondId) conds.push(eq(packets.bondId, bondId));
    if (seasonId) conds.push(eq(packets.seasonId, seasonId));
    if (shedId) conds.push(eq(packets.shedId, shedId));
    if (chamberId) conds.push(eq(packets.chamberId, chamberId));
    if (variety) conds.push(ilike(packets.variety, `%${variety}%`));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        id: packets.id,
        packetCode: packets.packetCode,
        qrCode: packets.qrCode,
        farmerId: packets.farmerId,
        farmerName: farmers.fullName,
        farmerCode: farmers.farmerCode,
        bondId: packets.bondId,
        bondNumber: bonds.bondNumber,
        variety: packets.variety,
        weightKg: packets.weightKg,
        shedId: packets.shedId,
        shedCode: sheds.code,
        chamberId: packets.chamberId,
        chamberCode: chambers.code,
        locationId: packets.locationId,
        floor: packets.floor,
        rowLabel: packets.rowLabel,
        storageDate: packets.storageDate,
        status: packets.status,
        releasedAt: packets.releasedAt,
      })
      .from(packets)
      .innerJoin(farmers, eq(packets.farmerId, farmers.id))
      .innerJoin(bonds, eq(packets.bondId, bonds.id))
      .leftJoin(sheds, eq(packets.shedId, sheds.id))
      .leftJoin(chambers, eq(packets.chamberId, chambers.id))
      .where(where)
      .orderBy(desc(packets.id))
      .limit(pageSize)
      .offset(offset);
    const [cnt] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(packets)
      .innerJoin(farmers, eq(packets.farmerId, farmers.id))
      .innerJoin(bonds, eq(packets.bondId, bonds.id))
      .where(where);
    return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize });
  }

  if (method === "POST" && path[1] === "transfer") {
    const actor = await requirePerm("packets.manage");
    const input = await parseBody(req, transferSchema);
    return jsonData(await transferPackets(db, actor, { ...input, toLocationId: input.toLocationId || null }));
  }
  if (method === "POST" && path[1] === "mark") {
    const actor = await requirePerm("packets.manage");
    const input = await parseBody(req, packetMarkSchema);
    return jsonData(await markPackets(db, actor, input));
  }
  throw new AppError(405, "Method not allowed");
}

async function handleShedAllocations(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("sheds.view");
    const status = params.get("status");
    const shedId = Number(params.get("shedId") ?? 0);
    const conds = [];
    if (status && status !== "all") conds.push(eq(shedAllocations.status, status));
    if (shedId) conds.push(eq(shedAllocations.shedId, shedId));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        allocation: shedAllocations,
        bondNumber: bonds.bondNumber,
        variety: bonds.variety,
        bondPacketCount: bonds.packetCount,
        farmerName: farmers.fullName,
        farmerCode: farmers.farmerCode,
        farmerMobile: farmers.mobile,
        shedCode: sheds.code,
        shedName: sheds.name,
        chamberCode: chambers.code,
        gateNumber: gateEntries.gateNumber,
        gateVerificationStatus: gateEntries.verificationStatus,
        receiptId: sql<number | null>`(select r.id from receipts r where r.bond_id = shed_allocations.bond_id and (r.metadata->>'shedAllocationId')::int = shed_allocations.id order by r.id desc limit 1)`,
        receiptNumber: sql<string | null>`(select r.receipt_number from receipts r where r.bond_id = shed_allocations.bond_id and (r.metadata->>'shedAllocationId')::int = shed_allocations.id order by r.id desc limit 1)`,
      })
      .from(shedAllocations)
      .innerJoin(bonds, eq(shedAllocations.bondId, bonds.id))
      .innerJoin(farmers, eq(shedAllocations.farmerId, farmers.id))
      .innerJoin(sheds, eq(shedAllocations.shedId, sheds.id))
      .leftJoin(chambers, eq(shedAllocations.chamberId, chambers.id))
      .leftJoin(gateEntries, eq(shedAllocations.gateEntryId, gateEntries.id))
      .where(where)
      .orderBy(desc(shedAllocations.id));
    const settings = await getSettings(db);
    const enriched = rows.map((r) => ({
      ...r,
      upiUri: buildUpiUri({
        upiId: settings.upiId,
        payeeName: settings.companyName,
        amount: Number(r.allocation.totalCharges),
        note: `${r.allocation.allocationNumber} ${r.bondNumber}`,
      }),
    }));
    return jsonData({ rows: enriched, companyUpiId: settings.upiId ?? null, companyName: settings.companyName });
  }
  if (method === "POST" && !path[1]) {
    const actor = await requirePerm("sheds.manage");
    const input = await parseBody(req, shedAllocationSchema);
    return jsonData(await createShedAllocation(db, actor, { ...input, chamberId: input.chamberId || null }), 201);
  }
  if (method === "POST" && path[1] && path[2] === "pay") {
    const actor = await requirePerm("sheds.manage");
    const id = idFrom(path[1], "shed allocation");
    const body = (await req.json().catch(() => ({}))) as { paymentMethod?: string; upiTxnRef?: string };
    return jsonData(await markShedAllocationPaid(db, actor, id, body));
  }
  if (method === "POST" && path[1] && path[2] === "cancel") {
    const actor = await requirePerm("sheds.manage");
    const id = idFrom(path[1], "shed allocation");
    return jsonData(await cancelShedAllocation(db, actor, id));
  }
  throw new AppError(405, "Method not allowed");
}

/* -------------------------------- Claims -------------------------------- */
async function handleClaims(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("bonds.view");
    const { page, pageSize, offset } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const paymentStatus = params.get("status");
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(bondClaims.claimNumber, like), ilike(bondClaims.receiptNumber, like), ilike(bondClaims.farmerName, like), ilike(bonds.bondNumber, like)));
    }
    if (paymentStatus && paymentStatus !== "all") conds.push(eq(bondClaims.paymentStatus, paymentStatus));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        claim: bondClaims,
        bondNumber: bonds.bondNumber,
        variety: bonds.variety,
        shedCode: sheds.code,
        shedName: sheds.name,
        receiptId: sql<number | null>`(select r.id from receipts r where r.bond_id = bond_claims.bond_id and (r.metadata->>'claimId')::int = bond_claims.id order by r.id desc limit 1)`,
      })
      .from(bondClaims)
      .innerJoin(bonds, eq(bondClaims.bondId, bonds.id))
      .innerJoin(sheds, eq(bondClaims.shedId, sheds.id))
      .where(where)
      .orderBy(desc(bondClaims.id))
      .limit(pageSize)
      .offset(offset);
    const [cnt] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(bondClaims)
      .innerJoin(bonds, eq(bondClaims.bondId, bonds.id))
      .where(where);
    const settings = await getSettings(db);
    return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize, companyUpiId: settings.upiId ?? null, companyName: settings.companyName });
  }
  if (method === "POST" && !path[1]) {
    const actor = await requirePerm("bonds.create");
    const input = await parseBody(req, bondClaimSchema);
    return jsonData(await createBondClaim(db, actor, input), 201);
  }
  if (method === "POST" && path[1] && path[2] === "pay") {
    const actor = await requirePerm("billing.manage");
    const id = idFrom(path[1], "claim");
    const input = await parseBody(req, claimPaymentSchema);
    return jsonData(await recordClaimPayment(db, actor, id, input), 201);
  }
  throw new AppError(405, "Method not allowed");
}

/* ------------------------------ Gatepasses ------------------------------ */
async function handleGatepasses(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("gate.view");
    if (path[1] === "eligible-allocations") {
      const q = params.get("q")?.trim();
      const conds = [inArray(shedAllocations.status, ["active", "reserved"]), sql`${shedAllocations.remainingPackets} > 0`];
      if (q) {
        const like = `%${q}%`;
        const term = or(ilike(bonds.bondNumber, like), ilike(bonds.farmerName, like), ilike(farmers.fullName, like));
        if (term) conds.push(term);
      }
      const rows = await db
        .select({
          allocationId: shedAllocations.id,
          allocationNumber: shedAllocations.allocationNumber,
          bondId: bonds.id,
          bondNumber: bonds.bondNumber,
          farmerName: sql<string>`coalesce(${bonds.farmerName}, ${farmers.fullName})`,
          variety: bonds.variety,
          shedId: sheds.id,
          shedCode: sheds.code,
          shedName: sheds.name,
          allocatedPackets: shedAllocations.allocatedPackets,
          remainingPackets: shedAllocations.remainingPackets,
          pendingReserved: sql<number>`coalesce((select sum(gb.packet_quantity) from gatepass_bonds gb join gatepasses g on g.id = gb.gatepass_id where gb.shed_allocation_id = shed_allocations.id and g.status in ('draft','pending_verification')), 0)::int`,
        })
        .from(shedAllocations)
        .innerJoin(bonds, eq(shedAllocations.bondId, bonds.id))
        .innerJoin(farmers, eq(shedAllocations.farmerId, farmers.id))
        .innerJoin(sheds, eq(shedAllocations.shedId, sheds.id))
        .where(and(...conds))
        .orderBy(desc(shedAllocations.id));
      return jsonData(
        rows.map((r) => ({
          ...r,
          availableToDispatch: Math.max(0, Number(r.remainingPackets) - Number(r.pendingReserved ?? 0)),
        })),
      );
    }
    if (path[1] === "lookup") {
      const actor = await requirePerm("gate.view");
      const code = params.get("code") ?? "";
      return jsonData(await lookupGatepassByCode(db, actor, code));
    }
    if (path[1] === "verifications") {
      const rows = await db
        .select({
          id: gatepassVerifications.id,
          gatepassId: gatepassVerifications.gatepassId,
          gatepassNumber: gatepasses.gatepassNumber,
          truckNumber: gatepasses.truckNumber,
          totalPackets: gatepasses.totalPackets,
          verificationStatus: gatepassVerifications.verificationStatus,
          rejectionReason: gatepassVerifications.rejectionReason,
          scannedAt: gatepassVerifications.scannedAt,
          approvedAt: gatepassVerifications.approvedAt,
          gatekeeperName: users.name,
        })
        .from(gatepassVerifications)
        .innerJoin(gatepasses, eq(gatepassVerifications.gatepassId, gatepasses.id))
        .leftJoin(users, eq(gatepassVerifications.gatekeeperId, users.id))
        .orderBy(desc(gatepassVerifications.id))
        .limit(40);
      return jsonData(rows);
    }
    if (path[1]) {
      const id = idFrom(path[1], "gatepass");
      return jsonData(await getGatepassDetail(db, id));
    }

    const { page, pageSize, offset } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const status = params.get("status");
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(gatepasses.gatepassNumber, like), ilike(gatepasses.receiptNumber, like), ilike(gatepasses.truckNumber, like)));
    }
    if (status && status !== "all") conds.push(eq(gatepasses.status, status));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        gatepass: gatepasses,
        bondCount: sql<number>`(select count(*)::int from gatepass_bonds gb where gb.gatepass_id = gatepasses.id)`,
        bondNumbers: sql<string>`coalesce((select string_agg(b.bond_number, ', ') from gatepass_bonds gb join bonds b on b.id = gb.bond_id where gb.gatepass_id = gatepasses.id), '')`,
        farmerNames: sql<string>`coalesce((select string_agg(distinct coalesce(b.farmer_name, ''), ', ') from gatepass_bonds gb join bonds b on b.id = gb.bond_id where gb.gatepass_id = gatepasses.id), '')`,
      })
      .from(gatepasses)
      .where(where)
      .orderBy(desc(gatepasses.id))
      .limit(pageSize)
      .offset(offset);
    const [cnt] = await db.select({ c: sql<number>`count(*)::int` }).from(gatepasses).where(where);
    return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize });
  }

  if (method === "POST" && !path[1]) {
    const actor = await requirePerm("gate.manage");
    const input = await parseBody(req, gatepassCreateSchema);
    return jsonData(await createGatepass(db, actor, input), 201);
  }
  if (method === "POST" && path[1] && path[2] === "approve") {
    const actor = await requirePerm("gate.manage");
    const id = idFrom(path[1], "gatepass");
    return jsonData(await approveGatepassExit(db, actor, id));
  }
  if (method === "POST" && path[1] && path[2] === "reject") {
    const actor = await requirePerm("gate.manage");
    const id = idFrom(path[1], "gatepass");
    const input = await parseBody(req, gatepassRejectSchema);
    return jsonData(await rejectGatepassExit(db, actor, id, input.reason));
  }
  if (method === "POST" && path[1] && path[2] === "cancel") {
    const actor = await requirePerm("gate.manage");
    const id = idFrom(path[1], "gatepass");
    return jsonData(await cancelGatepass(db, actor, id));
  }
  throw new AppError(405, "Method not allowed");
}

export const OPERATIONS_RESOURCES = new Set(["bonds", "loading", "unloading", "gate", "trucks", "packets", "shed-allocations", "claims", "gatepasses"]);

export async function handleOperations(ctx: RouteContext) {
  switch (ctx.path[0]) {
    case "bonds": return handleBonds(ctx);
    case "loading": return handleLoading(ctx);
    case "unloading": return handleUnloading(ctx);
    case "gate": return handleGate(ctx);
    case "trucks": return handleTrucks(ctx);
    case "packets": return handlePackets(ctx);
    case "shed-allocations": return handleShedAllocations(ctx);
    case "claims": return handleClaims(ctx);
    case "gatepasses": return handleGatepasses(ctx);
    default: throw new AppError(404, "API route not found");
  }
}
