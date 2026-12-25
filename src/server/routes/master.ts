import bcrypt from "bcryptjs";
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import {
  attendance,
  auditLogs,
  bonds,
  chambers,
  companySettings,
  farmerLedgers,
  farmers,
  gateEntries,
  invoices,
  loadingRecords,
  loanTransactions,
  loans,
  notifications,
  packets,
  payments,
  permissions,
  receipts,
  rolePermissions,
  roles,
  seasons,
  shedAllocations,
  sheds,
  storageLocations,
  unloadingRecords,
  userRoles,
  users,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import {
  emptyToNull,
  idFrom,
  jsonData,
  pagination,
  parseBody,
  requirePerm,
  requireUser,
} from "@/server/http";
import type { RouteContext } from "@/server/route-types";
import {
  createFarmer,
  updateFarmer,
} from "@/server/services/farmers";
import { logAudit, round2 } from "@/server/services/core";
import { computeLoanPosition } from "@/server/services/loans";
import { IN_STOCK } from "@/server/services/inventory";
import {
  chamberSchema,
  chamberUpdateSchema,
  farmerSchema,
  farmerUpdateSchema,
  locationSchema,
  seasonSchema,
  seasonUpdateSchema,
  settingsSchema,
  shedSchema,
  shedUpdateSchema,
  userCreateSchema,
  userUpdateSchema,
} from "@/lib/validations";

const capRow = (r: { p?: number; kg?: number; c?: number } | undefined) => ({
  packets: Number(r?.p ?? 0),
  kg: Number(r?.kg ?? 0),
  count: Number(r?.c ?? 0),
});

/* ------------------------------- Options -------------------------------- */
async function handleOptions(ctx: RouteContext) {
  await requireUser();
  const { db, params } = ctx;
  const type = params.get("type") ?? "";
  if (type === "farmers") {
    return jsonData(
      await db
        .select({ id: farmers.id, code: farmers.farmerCode, name: farmers.fullName, mobile: farmers.mobile, village: farmers.village, district: farmers.district })
        .from(farmers)
        .where(eq(farmers.isActive, true))
        .orderBy(asc(farmers.fullName)),
    );
  }
  if (type === "seasons") {
    return jsonData(
      await db
        .select({
          id: seasons.id,
          name: seasons.name,
          status: seasons.status,
          isCurrent: seasons.isCurrent,
          startDate: seasons.startDate,
          endDate: seasons.endDate,
          bondPrefix: seasons.bondPrefix,
          storageRatePerPacket: seasons.storageRatePerPacket,
          loadingChargePerPacket: seasons.loadingChargePerPacket,
          unloadingChargePerPacket: seasons.unloadingChargePerPacket,
        })
        .from(seasons)
        .orderBy(desc(seasons.startDate)),
    );
  }
  if (type === "sheds") {
    return jsonData(await db.select().from(sheds).where(eq(sheds.isActive, true)).orderBy(asc(sheds.code)));
  }
  if (type === "chambers") {
    const shedId = Number(params.get("shedId") ?? 0);
    const rows = await db
      .select()
      .from(chambers)
      .where(shedId ? and(eq(chambers.isActive, true), eq(chambers.shedId, shedId)) : eq(chambers.isActive, true))
      .orderBy(asc(chambers.code));
    return jsonData(rows);
  }
  if (type === "locations") {
    const chamberId = Number(params.get("chamberId") ?? 0);
    const rows = await db
      .select()
      .from(storageLocations)
      .where(chamberId ? and(eq(storageLocations.isActive, true), eq(storageLocations.chamberId, chamberId)) : eq(storageLocations.isActive, true))
      .orderBy(asc(storageLocations.floor), asc(storageLocations.rowLabel));
    return jsonData(rows);
  }
  if (type === "farmerBonds") {
    const farmerId = Number(params.get("farmerId") ?? 0);
    if (!farmerId) throw new AppError(400, "Select a farmer first");
    const rows = await db
      .select({
        id: bonds.id,
        bondNumber: bonds.bondNumber,
        variety: bonds.variety,
        status: bonds.status,
        packetCount: bonds.packetCount,
        receivedPackets: bonds.receivedPackets,
        remainingPackets: bonds.remainingPackets,
        releasedPackets: bonds.releasedPackets,
        packetWeightKg: bonds.packetWeightKg,
        seasonId: bonds.seasonId,
        seasonName: seasons.name,
        invoiceId: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        invoiceBalance: invoices.balanceAmount,
        shedId: bonds.shedId,
        chamberId: bonds.chamberId,
      })
      .from(bonds)
      .innerJoin(seasons, eq(bonds.seasonId, seasons.id))
      .leftJoin(invoices, eq(invoices.bondId, bonds.id))
      .where(and(eq(bonds.farmerId, farmerId), inArray(bonds.status, ["pending", "active", "partially_released"])))
      .orderBy(desc(bonds.id));
    return jsonData(rows);
  }
  throw new AppError(400, "Unknown option type");
}

/* ------------------------------- Farmers -------------------------------- */
async function handleFarmers(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("farmers.view");
    if (path[1]) {
      const id = idFrom(path[1], "farmer");
      const [farmer] = await db.select().from(farmers).where(eq(farmers.id, id)).limit(1);
      if (!farmer) throw new AppError(404, "Farmer not found");
      const [bondRows, invoiceRows, paymentRows, loanRows, ledgerRows, activityLoad, activityUnload] = await Promise.all([
        db
          .select({
            id: bonds.id,
            bondNumber: bonds.bondNumber,
            seasonName: seasons.name,
            variety: bonds.variety,
            depositDate: bonds.depositDate,
            packetCount: bonds.packetCount,
            receivedPackets: bonds.receivedPackets,
            remainingPackets: bonds.remainingPackets,
            releasedPackets: bonds.releasedPackets,
            totalWeightKg: bonds.totalWeightKg,
            storageCharges: bonds.storageCharges,
            status: bonds.status,
            invoiceBalance: invoices.balanceAmount,
            invoiceId: invoices.id,
            invoiceNumber: invoices.invoiceNumber,
          })
          .from(bonds)
          .innerJoin(seasons, eq(bonds.seasonId, seasons.id))
          .leftJoin(invoices, eq(invoices.bondId, bonds.id))
          .where(eq(bonds.farmerId, id))
          .orderBy(desc(bonds.id)),
        db.select().from(invoices).where(eq(invoices.farmerId, id)).orderBy(desc(invoices.id)),
        db
          .select({
            id: payments.id,
            paymentNumber: payments.paymentNumber,
            amount: payments.amount,
            method: payments.method,
            reference: payments.reference,
            paymentDate: payments.paymentDate,
            notes: payments.notes,
            bondNumber: bonds.bondNumber,
            receiptNumber: receipts.receiptNumber,
            receiptId: receipts.id,
            receiptType: receipts.type,
          })
          .from(payments)
          .leftJoin(bonds, eq(payments.bondId, bonds.id))
          .leftJoin(receipts, eq(receipts.paymentId, payments.id))
          .where(eq(payments.farmerId, id))
          .orderBy(desc(payments.paymentDate), desc(payments.id)),
        db.select().from(loans).where(eq(loans.farmerId, id)).orderBy(desc(loans.id)),
        db.select().from(farmerLedgers).where(eq(farmerLedgers.farmerId, id)).orderBy(desc(farmerLedgers.id)).limit(100),
        db
          .select({
            id: loadingRecords.id,
            number: loadingRecords.loadingNumber,
            packets: loadingRecords.packetCount,
            weightKg: loadingRecords.totalWeightKg,
            vehicleNumber: loadingRecords.vehicleNumber,
            at: loadingRecords.loadedAt,
            bondNumber: bonds.bondNumber,
          })
          .from(loadingRecords)
          .innerJoin(bonds, eq(loadingRecords.bondId, bonds.id))
          .where(eq(loadingRecords.farmerId, id))
          .orderBy(desc(loadingRecords.loadedAt))
          .limit(8),
        db
          .select({
            id: unloadingRecords.id,
            number: unloadingRecords.unloadingNumber,
            packets: unloadingRecords.packetCount,
            weightKg: unloadingRecords.totalWeightKg,
            vehicleNumber: unloadingRecords.vehicleNumber,
            at: unloadingRecords.releasedAt,
            releaseType: unloadingRecords.releaseType,
            bondNumber: bonds.bondNumber,
          })
          .from(unloadingRecords)
          .innerJoin(bonds, eq(unloadingRecords.bondId, bonds.id))
          .where(eq(unloadingRecords.farmerId, id))
          .orderBy(desc(unloadingRecords.releasedAt))
          .limit(8),
      ]);
      const allLoanTxns = loanRows.length
        ? await db.select().from(loanTransactions).where(inArray(loanTransactions.loanId, loanRows.map((l) => l.id)))
        : [];
      const loanViews = loanRows.map((l) => ({
        ...l,
        position: computeLoanPosition(l, allLoanTxns.filter((t) => t.loanId === l.id)),
      }));
      const [storedRow] = await db
        .select({ c: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${packets.weightKg}), 0)::float` })
        .from(packets)
        .where(and(eq(packets.farmerId, id), inArray(packets.status, IN_STOCK)));
      const [relRow] = await db
        .select({ c: sql<number>`count(*)::int` })
        .from(packets)
        .where(and(eq(packets.farmerId, id), eq(packets.status, "released")));
      const [packetRow] = await db
        .select({ c: sql<number>`count(*)::int` })
        .from(packets)
        .where(eq(packets.farmerId, id));
      const storageLocationsRows = await db
        .select({
          shedCode: sheds.code,
          shedName: sheds.name,
          chamberCode: chambers.code,
          packets: sql<number>`count(*)::int`,
          kg: sql<number>`coalesce(sum(${packets.weightKg}), 0)::float`,
        })
        .from(packets)
        .innerJoin(sheds, eq(packets.shedId, sheds.id))
        .innerJoin(chambers, eq(packets.chamberId, chambers.id))
        .where(and(eq(packets.farmerId, id), inArray(packets.status, IN_STOCK)))
        .groupBy(sheds.code, sheds.name, chambers.code)
        .orderBy(asc(sheds.code), asc(chambers.code));
      const outstanding = round2(invoiceRows.filter((i) => i.status !== "cancelled").reduce((s, i) => s + Number(i.balanceAmount), 0));
      return jsonData({
        farmer,
        stats: {
          totalPacketsDeposited: Number(packetRow?.c ?? 0),
          storedPackets: Number(storedRow?.c ?? 0),
          storedKg: round2(Number(storedRow?.kg ?? 0)),
          releasedPackets: Number(relRow?.c ?? 0),
          totalBonds: bondRows.length,
          activeBonds: bondRows.filter((b) => ["active", "partially_released", "pending"].includes(b.status)).length,
          totalInvoiced: round2(invoiceRows.filter((i) => i.status !== "cancelled").reduce((s, i) => s + Number(i.totalAmount), 0)),
          totalPaid: round2(paymentRows.reduce((s, p) => s + Number(p.amount), 0)),
          outstanding,
          loanOutstanding: round2(loanViews.reduce((s, l) => s + l.position.totalOutstanding, 0)),
        },
        bonds: bondRows,
        invoices: invoiceRows,
        payments: paymentRows,
        loans: loanViews,
        ledger: ledgerRows,
        storageLocations: storageLocationsRows,
        loadingHistory: activityLoad,
        unloadingHistory: activityUnload,
      });
    }

    const { page, pageSize, offset } = pagination(params, 20);
    const q = params.get("q")?.trim();
    const status = params.get("status");
    const village = params.get("village")?.trim();
    const district = params.get("district")?.trim();
    const conds = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(
        or(
          ilike(farmers.fullName, like),
          ilike(farmers.mobile, like),
          ilike(farmers.farmerCode, like),
          sql`exists (select 1 from bonds b where b.farmer_id = farmers.id and b.bond_number ilike ${like})`,
        ),
      );
    }
    if (status === "active") conds.push(eq(farmers.isActive, true));
    if (status === "inactive") conds.push(eq(farmers.isActive, false));
    if (village) conds.push(ilike(farmers.village, `%${village}%`));
    if (district) conds.push(ilike(farmers.district, `%${district}%`));
    const where = conds.length ? and(...conds) : undefined;
    const rows = await db
      .select({
        id: farmers.id,
        farmerCode: farmers.farmerCode,
        fullName: farmers.fullName,
        fatherName: farmers.fatherName,
        mobile: farmers.mobile,
        village: farmers.village,
        district: farmers.district,
        state: farmers.state,
        pinCode: farmers.pinCode,
        photoUrl: farmers.photoUrl,
        registrationDate: farmers.registrationDate,
        isActive: farmers.isActive,
        totalBonds: sql<number>`(select count(*)::int from bonds where bonds.farmer_id = farmers.id)`,
        activeBonds: sql<number>`(select count(*)::int from bonds where bonds.farmer_id = farmers.id and bonds.status in ('pending','active','partially_released'))`,
        storedPackets: sql<number>`(select count(*)::int from packets where packets.farmer_id = farmers.id and packets.status in ('stored','transferred'))`,
        outstanding: sql<number>`(select coalesce(sum(invoices.balance_amount), 0)::float from invoices where invoices.farmer_id = farmers.id and invoices.status <> 'cancelled')`,
      })
      .from(farmers)
      .where(where)
      .orderBy(desc(farmers.id))
      .limit(pageSize)
      .offset(offset);
    const [cnt] = await db.select({ c: sql<number>`count(*)::int` }).from(farmers).where(where);
    return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize });
  }

  if (method === "POST") {
    const actor = await requirePerm("farmers.create");
    const input = await parseBody(req, farmerSchema);
    const farmer = await createFarmer(db, actor, emptyToNull(input) as typeof input);
    return jsonData(farmer, 201);
  }

  if (path[1]) {
    const id = idFrom(path[1], "farmer");
    if (method === "PATCH") {
      const actor = await requirePerm("farmers.edit");
      const input = await parseBody(req, farmerUpdateSchema);
      const farmer = await updateFarmer(db, actor, id, emptyToNull(input));
      return jsonData(farmer);
    }
    if (method === "DELETE") {
      const actor = await requirePerm("farmers.delete");
      const [farmer] = await db.select().from(farmers).where(eq(farmers.id, id)).limit(1);
      if (!farmer) throw new AppError(404, "Farmer not found");
      const [stock] = await db
        .select({ c: sql<number>`count(*)::int` })
        .from(packets)
        .where(and(eq(packets.farmerId, id), inArray(packets.status, IN_STOCK)));
      if (Number(stock?.c ?? 0) > 0) throw new AppError(409, "Cannot deactivate a farmer who has packets in storage");
      const [updated] = await db.update(farmers).set({ isActive: false, updatedAt: new Date() }).where(eq(farmers.id, id)).returning();
      await logAudit(db, actor, "deactivate", "farmers", id, `Deactivated farmer ${farmer.farmerCode}`);
      return jsonData(updated);
    }
  }
  throw new AppError(405, "Method not allowed");
}


/* ------------------------------- Seasons -------------------------------- */
async function handleSeasons(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("seasons.view");
    const rows = await db
      .select({
        id: seasons.id,
        name: seasons.name,
        startDate: seasons.startDate,
        endDate: seasons.endDate,
        status: seasons.status,
        bondPrefix: seasons.bondPrefix,
        storageRatePerPacket: seasons.storageRatePerPacket,
        loadingChargePerPacket: seasons.loadingChargePerPacket,
        unloadingChargePerPacket: seasons.unloadingChargePerPacket,
        isCurrent: seasons.isCurrent,
        notes: seasons.notes,
        bondsCount: sql<number>`(select count(*)::int from bonds where bonds.season_id = seasons.id)`,
        storedPackets: sql<number>`(select count(*)::int from packets where packets.season_id = seasons.id and packets.status in ('stored','transferred'))`,
        releasedPackets: sql<number>`(select count(*)::int from packets where packets.season_id = seasons.id and packets.status = 'released')`,
        invoiced: sql<number>`(select coalesce(sum(invoices.total_amount),0)::float from invoices where invoices.season_id = seasons.id and invoices.status <> 'cancelled')`,
        collected: sql<number>`(select coalesce(sum(payments.amount),0)::float from payments inner join invoices inv on inv.id = payments.invoice_id where inv.season_id = seasons.id)`,
        outstanding: sql<number>`(select coalesce(sum(invoices.balance_amount),0)::float from invoices where invoices.season_id = seasons.id and invoices.status <> 'cancelled')`,
      })
      .from(seasons)
      .orderBy(desc(seasons.startDate));
    void params;
    return jsonData(rows);
  }
  if (method === "POST") {
    const actor = await requirePerm("seasons.manage");
    const input = await parseBody(req, seasonSchema);
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      if (input.isCurrent) await tx.update(seasons).set({ isCurrent: false }).where(eq(seasons.isCurrent, true));
      const [season] = await tx
        .insert(seasons)
        .values({ ...emptyToNull(input), bondPrefix: input.bondPrefix.toUpperCase(), isCurrent: input.isCurrent || input.status === "active" })
        .returning();
      await logAudit(tx, actor, "create", "seasons", season.id, `Created season ${season.name}`);
      return jsonData(season, 201);
    });
  }
  if (path[1]) {
    const id = idFrom(path[1], "season");
    if (method === "PATCH") {
      const actor = await requirePerm("seasons.manage");
      const input = await parseBody(req, seasonUpdateSchema);
      return db.transaction(async (rawTx) => {
        const tx = rawTx as unknown as typeof db;
        const [existing] = await tx.select().from(seasons).where(eq(seasons.id, id)).for("update");
        if (!existing) throw new AppError(404, "Season not found");
        if (input.status === "closed") {
          const [stock] = await tx
            .select({ c: sql<number>`count(*)::int` })
            .from(packets)
            .where(and(eq(packets.seasonId, id), inArray(packets.status, IN_STOCK)));
          if (Number(stock?.c ?? 0) > 0) throw new AppError(409, "Cannot close a season while packets are still in storage. Release or reconcile all stock first.");
        }
        if (input.isCurrent) await tx.update(seasons).set({ isCurrent: false }).where(eq(seasons.isCurrent, true));
        const [updated] = await tx
          .update(seasons)
          .set({
            ...(emptyToNull(input) as Partial<typeof seasons.$inferInsert>),
            ...(input.bondPrefix ? { bondPrefix: input.bondPrefix.toUpperCase() } : {}),
            ...(input.status === "closed" ? { isCurrent: false, status: "closed" as const } : {}),
            updatedAt: new Date(),
          })
          .where(eq(seasons.id, id))
          .returning();
        await logAudit(tx, actor, "update", "seasons", id, `Updated season ${existing.name}`);
        return jsonData(updated);
      });
    }
  }
  throw new AppError(405, "Method not allowed");
}

/* -------------------------------- Sheds --------------------------------- */
async function getShedTree(db: RouteContext["db"]) {
  const [shedRows, chamberRows, locRows, occShed, occChamber, occLoc, allocRows] = await Promise.all([
    db.select().from(sheds).orderBy(asc(sheds.code)),
    db.select().from(chambers).orderBy(asc(chambers.code)),
    db.select().from(storageLocations).orderBy(asc(storageLocations.floor), asc(storageLocations.rowLabel)),
    db.select({ id: packets.shedId, p: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${packets.weightKg}),0)::float` }).from(packets).where(inArray(packets.status, IN_STOCK)).groupBy(packets.shedId),
    db.select({ id: packets.chamberId, p: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${packets.weightKg}),0)::float` }).from(packets).where(inArray(packets.status, IN_STOCK)).groupBy(packets.chamberId),
    db.select({ id: packets.locationId, p: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${packets.weightKg}),0)::float` }).from(packets).where(inArray(packets.status, IN_STOCK)).groupBy(packets.locationId),
    db
      .select({
        id: shedAllocations.id,
        allocationNumber: shedAllocations.allocationNumber,
        shedId: shedAllocations.shedId,
        bondId: shedAllocations.bondId,
        bondNumber: bonds.bondNumber,
        farmerName: sql<string>`coalesce(${bonds.farmerName}, ${farmers.fullName})`,
        allocatedPackets: shedAllocations.allocatedPackets,
        remainingPackets: shedAllocations.remainingPackets,
        allocatedAt: shedAllocations.allocatedAt,
        status: shedAllocations.status,
      })
      .from(shedAllocations)
      .innerJoin(bonds, eq(shedAllocations.bondId, bonds.id))
      .innerJoin(farmers, eq(shedAllocations.farmerId, farmers.id))
      .where(inArray(shedAllocations.status, ["active", "reserved"]))
      .orderBy(desc(shedAllocations.allocatedAt)),
  ]);
  const ms = new Map(occShed.map((r) => [r.id, r]));
  const mc = new Map(occChamber.map((r) => [r.id, r]));
  const ml = new Map(occLoc.map((r) => [r.id, r]));
  const allocByShed = new Map<number, typeof allocRows>();
  for (const a of allocRows) {
    const arr = allocByShed.get(a.shedId) ?? [];
    arr.push(a);
    allocByShed.set(a.shedId, arr);
  }
  const tree = shedRows.map((sh) => {
    const so = ms.get(sh.id);
    const chambersOfShed = chamberRows
      .filter((c) => c.shedId === sh.id)
      .map((c) => {
        const co = mc.get(c.id);
        const locations = locRows
          .filter((l) => l.chamberId === c.id)
          .map((l) => {
            const lo = ml.get(l.id);
            return {
              ...l,
              occupiedPackets: Number(lo?.p ?? 0),
              occupiedKg: round2(Number(lo?.kg ?? 0)),
              pct: l.capacityPackets ? Math.min(100, Math.round((Number(lo?.p ?? 0) / l.capacityPackets) * 100)) : 0,
            };
          });
        return {
          ...c,
          shedCode: sh.code,
          occupiedPackets: Number(co?.p ?? 0),
          occupiedKg: round2(Number(co?.kg ?? 0)),
          pct: c.capacityPackets ? Math.min(100, Math.round((Number(co?.p ?? 0) / c.capacityPackets) * 100)) : 0,
          locations,
        };
      });
    const shedAllocs = allocByShed.get(sh.id) ?? [];
    const allocPkts = shedAllocs.reduce((s, a) => s + Number(a.remainingPackets ?? 0), 0);
    const totalOcc = Number(so?.p ?? 0) + allocPkts;
    return {
      ...sh,
      occupiedPackets: totalOcc,
      availablePackets: Math.max(0, Number(sh.capacityPackets) - totalOcc),
      occupiedKg: round2(Number(so?.kg ?? 0)),
      pct: sh.capacityPackets ? Math.min(100, Math.round((totalOcc / sh.capacityPackets) * 100)) : 0,
      chambers: chambersOfShed,
      allocations: shedAllocs,
    };
  });
  const totalCapacity = tree.reduce((s, x) => s + x.capacityPackets, 0);
  const totalOccupied = tree.reduce((s, x) => s + x.occupiedPackets, 0);
  return {
    sheds: tree,
    summary: {
      totalCapacityPackets: totalCapacity,
      totalOccupiedPackets: totalOccupied,
      remainingPackets: Math.max(0, totalCapacity - totalOccupied),
      occupancyPct: totalCapacity ? Math.round((totalOccupied / totalCapacity) * 1000) / 10 : 0,
      totalSheds: tree.length,
      totalChambers: chamberRows.length,
      totalLocations: locRows.length,
    },
  };
}

async function handleSheds(ctx: RouteContext) {
  const { db, method, path, req } = ctx;
  if (method === "GET") {
    await requirePerm("sheds.view");
    return jsonData(await getShedTree(db));
  }
  if (method === "POST") {
    const actor = await requirePerm("sheds.manage");
    const input = await parseBody(req, shedSchema);
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      const [dup] = await tx.select().from(sheds).where(eq(sheds.code, input.code.toUpperCase())).limit(1);
      if (dup) throw new AppError(409, `Shed code ${input.code.toUpperCase()} already exists`);
      const [shed] = await tx.insert(sheds).values({ ...emptyToNull(input), code: input.code.toUpperCase(), name: input.name }).returning();
      await logAudit(tx, actor, "create", "sheds", shed.id, `Created shed ${shed.code} — ${shed.name}`);
      return jsonData(shed, 201);
    });
  }
  if (path[1] && method === "PATCH") {
    const actor = await requirePerm("sheds.manage");
    const id = idFrom(path[1], "shed");
    const input = await parseBody(req, shedUpdateSchema);
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      const [shed] = await tx.select().from(sheds).where(eq(sheds.id, id)).for("update");
      if (!shed) throw new AppError(404, "Shed not found");
      const [occ] = await tx
        .select({ p: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${packets.weightKg}),0)::float` })
        .from(packets)
        .where(and(eq(packets.shedId, id), inArray(packets.status, IN_STOCK)));
      if (input.capacityPackets !== undefined && input.capacityPackets < Number(occ?.p ?? 0)) {
        throw new AppError(409, `Shed already stores ${Number(occ?.p ?? 0)} packets. Capacity cannot be lower than current stock.`);
      }
      if (input.capacityKg !== undefined && input.capacityKg < Number(occ?.kg ?? 0) - 0.01) {
        throw new AppError(409, "Shed capacity in kg cannot be lower than current stock weight.");
      }
      const [updated] = await tx
        .update(sheds)
        .set({ ...emptyToNull(input), ...(input.code ? { code: input.code.toUpperCase() } : {}), updatedAt: new Date() })
        .where(eq(sheds.id, id))
        .returning();
      await logAudit(tx, actor, "update", "sheds", id, `Updated shed ${shed.code}`);
      return jsonData(updated);
    });
  }
  throw new AppError(405, "Method not allowed");
}

async function handleChambers(ctx: RouteContext) {
  const { db, method, path, req } = ctx;
  if (method === "POST") {
    const actor = await requirePerm("sheds.manage");
    const input = await parseBody(req, chamberSchema);
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      const [shed] = await tx.select().from(sheds).where(eq(sheds.id, input.shedId)).for("update");
      if (!shed) throw new AppError(404, "Shed not found");
      const [sums] = await tx
        .select({ p: sql<number>`coalesce(sum(${chambers.capacityPackets}),0)::int`, kg: sql<number>`coalesce(sum(${chambers.capacityKg}),0)::float` })
        .from(chambers)
        .where(eq(chambers.shedId, shed.id));
      if (Number(sums?.p ?? 0) + input.capacityPackets > shed.capacityPackets) {
        throw new AppError(409, `Chamber capacity exceeds shed capacity. Shed ${shed.code} has ${shed.capacityPackets - Number(sums?.p ?? 0)} packets unallocated to chambers.`);
      }
      if (Number(sums?.kg ?? 0) + input.capacityKg > Number(shed.capacityKg) + 0.01) {
        throw new AppError(409, "Chamber weight capacity exceeds the shed's remaining configured capacity.");
      }
      const [dup] = await tx.select().from(chambers).where(and(eq(chambers.shedId, shed.id), eq(chambers.code, input.code.toUpperCase()))).limit(1);
      if (dup) throw new AppError(409, "This chamber code already exists in the selected shed");
      const [chamber] = await tx.insert(chambers).values({ ...input, code: input.code.toUpperCase() }).returning();
      await logAudit(tx, actor, "create", "chambers", chamber.id, `Created chamber ${chamber.code} in shed ${shed.code}`);
      return jsonData(chamber, 201);
    });
  }
  if (path[1] && method === "PATCH") {
    const actor = await requirePerm("sheds.manage");
    const id = idFrom(path[1], "chamber");
    const input = await parseBody(req, chamberUpdateSchema);
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      const [chamber] = await tx.select().from(chambers).where(eq(chambers.id, id)).for("update");
      if (!chamber) throw new AppError(404, "Chamber not found");
      const [occ] = await tx
        .select({ p: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${packets.weightKg}),0)::float` })
        .from(packets)
        .where(and(eq(packets.chamberId, id), inArray(packets.status, IN_STOCK)));
      if (input.capacityPackets !== undefined && input.capacityPackets < Number(occ?.p ?? 0)) {
        throw new AppError(409, `Chamber holds ${Number(occ?.p ?? 0)} packets. Capacity cannot be lower than current stock.`);
      }
      const [updated] = await tx
        .update(chambers)
        .set({ ...emptyToNull(input), ...(input.code ? { code: input.code.toUpperCase() } : {}), updatedAt: new Date() })
        .where(eq(chambers.id, id))
        .returning();
      await logAudit(tx, actor, "update", "chambers", id, `Updated chamber ${chamber.code}`);
      return jsonData(updated);
    });
  }
  throw new AppError(405, "Method not allowed");
}

async function handleLocations(ctx: RouteContext) {
  const { db, method, req } = ctx;
  if (method === "POST") {
    const actor = await requirePerm("sheds.manage");
    const input = await parseBody(req, locationSchema);
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      const [chamber] = await tx.select().from(chambers).where(eq(chambers.id, input.chamberId)).for("update");
      if (!chamber) throw new AppError(404, "Chamber not found");
      const [sums] = await tx
        .select({ p: sql<number>`coalesce(sum(${storageLocations.capacityPackets}),0)::int`, kg: sql<number>`coalesce(sum(${storageLocations.capacityKg}),0)::float` })
        .from(storageLocations)
        .where(eq(storageLocations.chamberId, chamber.id));
      if (Number(sums?.p ?? 0) + input.capacityPackets > chamber.capacityPackets) {
        throw new AppError(409, `Location capacity exceeds chamber capacity. ${chamber.capacityPackets - Number(sums?.p ?? 0)} packets remain unallocated in chamber ${chamber.code}.`);
      }
      const [loc] = await tx
        .insert(storageLocations)
        .values({ ...input, floor: input.floor.toUpperCase(), rowLabel: input.rowLabel })
        .returning();
      await logAudit(tx, actor, "create", "locations", loc.id, `Created location ${loc.floor}/${loc.rowLabel} in chamber ${chamber.code}`);
      return jsonData(loc, 201);
    });
  }
  throw new AppError(405, "Method not allowed");
}

/* ---------------------------- Users, roles, audit ------------------------ */
async function handleUsers(ctx: RouteContext) {
  const { db, method, path, params, req } = ctx;
  if (method === "GET") {
    await requirePerm("users.view");
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        roleId: roles.id,
        roleCode: roles.code,
        roleName: roles.name,
      })
      .from(users)
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .leftJoin(roles, eq(userRoles.roleId, roles.id))
      .orderBy(asc(users.id));
    void params;
    return jsonData(rows);
  }
  if (method === "POST") {
    const actor = await requirePerm("users.manage");
    const input = await parseBody(req, userCreateSchema);
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      const [dup] = await tx.select().from(users).where(eq(users.email, input.email)).limit(1);
      if (dup) throw new AppError(409, "A user with this email already exists");
      const [role] = await tx.select().from(roles).where(eq(roles.id, input.roleId)).limit(1);
      if (!role) throw new AppError(400, "Selected role does not exist");
      const [user] = await tx
        .insert(users)
        .values({ name: input.name, email: input.email, phone: input.phone || null, passwordHash: bcrypt.hashSync(input.password, 10), isActive: true })
        .returning();
      await tx.insert(userRoles).values({ userId: user.id, roleId: role.id });
      await logAudit(tx, actor, "create", "users", user.id, `Created user ${user.email} with role ${role.name}`);
      return jsonData({ ...user, passwordHash: undefined, roleId: role.id, roleName: role.name, roleCode: role.code }, 201);
    });
  }
  if (path[1] && method === "PATCH") {
    const actor = await requirePerm("users.manage");
    const id = idFrom(path[1], "user");
    const input = await parseBody(req, userUpdateSchema);
    if (actor.id === id && input.isActive === false) throw new AppError(409, "You cannot deactivate your own account");
    return db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as typeof db;
      const [existing] = await tx.select().from(users).where(eq(users.id, id)).for("update");
      if (!existing) throw new AppError(404, "User not found");
      const [existingRoleRow] = await tx
        .select({ roleId: roles.id, code: roles.code, name: roles.name })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(eq(userRoles.userId, id))
        .limit(1);
      let newRole: typeof roles.$inferSelect | undefined;
      if (input.roleId) {
        [newRole] = await tx.select().from(roles).where(eq(roles.id, input.roleId)).limit(1);
        if (!newRole) throw new AppError(400, "Selected role does not exist");
      }
      const removingSuperAdmin = existingRoleRow?.code === "super_admin" && ((input.isActive === false) || (newRole && newRole.code !== "super_admin"));
      if (removingSuperAdmin) {
        const [activeSupers] = await tx
          .select({ c: sql<number>`count(distinct ${users.id})::int` })
          .from(users)
          .innerJoin(userRoles, eq(userRoles.userId, users.id))
          .innerJoin(roles, eq(userRoles.roleId, roles.id))
          .where(and(eq(roles.code, "super_admin"), eq(users.isActive, true)));
        if (Number(activeSupers?.c ?? 0) <= 1) throw new AppError(409, "At least one active Super Admin must remain");
      }
      const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
      if (input.name !== undefined) patch.name = input.name;
      if (input.phone !== undefined) patch.phone = input.phone || null;
      if (input.isActive !== undefined) patch.isActive = input.isActive;
      if (input.password) patch.passwordHash = bcrypt.hashSync(input.password, 10);
      const [updated] = await tx.update(users).set(patch).where(eq(users.id, id)).returning();
      if (newRole) {
        await tx.delete(userRoles).where(eq(userRoles.userId, id));
        await tx.insert(userRoles).values({ userId: id, roleId: newRole.id });
      }
      await logAudit(tx, actor, "update", "users", id, `Updated user ${existing.email}${newRole ? ` — role ${newRole.name}` : ""}`, {
        isActive: input.isActive,
        roleChanged: Boolean(newRole),
        passwordReset: Boolean(input.password),
      });
      return jsonData({ ...updated, passwordHash: undefined, roleId: newRole?.id ?? existingRoleRow?.roleId, roleName: newRole?.name ?? existingRoleRow?.name, roleCode: newRole?.code ?? existingRoleRow?.code });
    });
  }
  throw new AppError(405, "Method not allowed");
}

async function handleRoles(ctx: RouteContext) {
  await requirePerm("users.view");
  const roleRows = await ctx.db.select().from(roles).orderBy(asc(roles.id));
  const rp = await ctx.db
    .select({ roleId: rolePermissions.roleId, code: permissions.code, module: permissions.module, action: permissions.action, description: permissions.description })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id));
  return jsonData(roleRows.map((r) => ({ ...r, permissions: rp.filter((p) => p.roleId === r.id) })));
}

async function handleAudit(ctx: RouteContext) {
  await requirePerm("audit.view");
  const { db, params } = ctx;
  const { page, pageSize, offset } = pagination(params, 25, 100);
  const moduleName = params.get("module")?.trim();
  const where = moduleName ? eq(auditLogs.module, moduleName) : undefined;
  const rows = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      module: auditLogs.module,
      entityId: auditLogs.entityId,
      description: auditLogs.description,
      metadata: auditLogs.metadata,
      userEmail: auditLogs.userEmail,
      userName: users.name,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.userId, users.id))
    .where(where)
    .orderBy(desc(auditLogs.id))
    .limit(pageSize)
    .offset(offset);
  const [cnt] = await db.select({ c: sql<number>`count(*)::int` }).from(auditLogs).where(where);
  return jsonData({ rows, total: Number(cnt?.c ?? 0), page, pageSize });
}

/* ------------------------------- Settings ------------------------------- */
async function handleSettings(ctx: RouteContext) {
  const { db, method, req } = ctx;
  if (method === "GET") {
    await requireUser();
    const [row] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    return jsonData(row ?? null);
  }
  if (method === "PATCH") {
    const actor = await requirePerm("settings.manage");
    const input = await parseBody(req, settingsSchema);
    const [updated] = await db
      .update(companySettings)
      .set({ ...emptyToNull(input), updatedAt: new Date() })
      .where(eq(companySettings.id, 1))
      .returning();
    await logAudit(db, actor, "update", "settings", 1, "Updated company settings");
    return jsonData(updated);
  }
  throw new AppError(405, "Method not allowed");
}

/* ------------------------------ Notifications --------------------------- */
async function handleNotifications(ctx: RouteContext) {
  const { db, method, path, req } = ctx;
  const user = await requireUser();
  if (method === "GET") {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, user.id))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(30);
    return jsonData({ rows, unread: rows.filter((r) => !r.isRead).length });
  }
  if (method === "POST" && path[1] === "read") {
    let id: number | null = null;
    try {
      const body = (await req.json()) as { id?: number };
      if (body?.id) id = Number(body.id);
    } catch {
      id = null;
    }
    if (id) {
      await db.update(notifications).set({ isRead: true }).where(and(eq(notifications.userId, user.id), eq(notifications.id, id)));
    } else {
      await db.update(notifications).set({ isRead: true }).where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)));
    }
    return jsonData({ ok: true });
  }
  throw new AppError(405, "Method not allowed");
}

/* -------------------------------- Search -------------------------------- */
async function handleSearch(ctx: RouteContext) {
  await requireUser();
  const { db, params } = ctx;
  const q = params.get("q")?.trim() ?? "";
  if (q.length < 2) return jsonData({ query: q, groups: [] });
  const like = `%${q}%`;
  const [farmerRows, bondRows, packetRows, invoiceRows, gateRows, receiptRows] = await Promise.all([
    db.select({ id: farmers.id, code: farmers.farmerCode, name: farmers.fullName, mobile: farmers.mobile, village: farmers.village }).from(farmers)
      .where(or(ilike(farmers.fullName, like), ilike(farmers.farmerCode, like), ilike(farmers.mobile, like))).limit(5),
    db.select({ id: bonds.id, bondNumber: bonds.bondNumber, farmerName: farmers.fullName, variety: bonds.variety, status: bonds.status, remainingPackets: bonds.remainingPackets }).from(bonds)
      .innerJoin(farmers, eq(bonds.farmerId, farmers.id)).where(ilike(bonds.bondNumber, like)).limit(5),
    db.select({ id: packets.id, packetCode: packets.packetCode, farmerName: farmers.fullName, bondNumber: bonds.bondNumber, status: packets.status, variety: packets.variety }).from(packets)
      .innerJoin(farmers, eq(packets.farmerId, farmers.id)).innerJoin(bonds, eq(packets.bondId, bonds.id))
      .where(or(ilike(packets.packetCode, like), ilike(packets.qrCode, like))).limit(5),
    db.select({ id: invoices.id, invoiceNumber: invoices.invoiceNumber, farmerName: farmers.fullName, balanceAmount: invoices.balanceAmount, status: invoices.status }).from(invoices)
      .innerJoin(farmers, eq(invoices.farmerId, farmers.id)).where(ilike(invoices.invoiceNumber, like)).limit(5),
    db.select({ id: gateEntries.id, gateNumber: gateEntries.gateNumber, vehicleNumber: gateEntries.vehicleNumber, status: gateEntries.status, entryAt: gateEntries.entryAt }).from(gateEntries)
      .where(or(ilike(gateEntries.gateNumber, like), ilike(gateEntries.vehicleNumber, like))).limit(5),
    db.select({ id: receipts.id, receiptNumber: receipts.receiptNumber, farmerName: farmers.fullName, amount: receipts.amount, type: receipts.type }).from(receipts)
      .leftJoin(farmers, eq(receipts.farmerId, farmers.id)).where(ilike(receipts.receiptNumber, like)).limit(5),
  ]);
  return jsonData({
    query: q,
    groups: [
      { label: "Farmers", items: farmerRows.map((r) => ({ id: r.id, title: r.name, subtitle: `${r.code} · ${r.mobile}${r.village ? ` · ${r.village}` : ""}`, href: `/farmers/${r.id}` })) },
      { label: "Bonds", items: bondRows.map((r) => ({ id: r.id, title: r.bondNumber, subtitle: `${r.farmerName} · ${r.variety} · ${r.remainingPackets} packets left`, href: `/bonds/${r.id}` })) },
      { label: "Packets", items: packetRows.map((r) => ({ id: r.id, title: r.packetCode, subtitle: `${r.farmerName} · ${r.bondNumber} · ${r.status}`, href: `/packets?q=${encodeURIComponent(r.packetCode)}` })) },
      { label: "Invoices", items: invoiceRows.map((r) => ({ id: r.id, title: r.invoiceNumber, subtitle: `${r.farmerName} · balance ₹${Number(r.balanceAmount).toFixed(2)}`, href: `/billing?invoice=${r.id}` })) },
      { label: "Gate passes", items: gateRows.map((r) => ({ id: r.id, title: r.gateNumber, subtitle: `${r.vehicleNumber} · ${r.status}`, href: `/gate?q=${encodeURIComponent(r.gateNumber)}` })) },
      { label: "Receipts", items: receiptRows.map((r) => ({ id: r.id, title: r.receiptNumber, subtitle: `${r.farmerName ?? "—"} · ₹${Number(r.amount).toFixed(2)}`, href: `/receipts?q=${encodeURIComponent(r.receiptNumber)}` })) },
    ].filter((g) => g.items.length > 0),
  });
}

export const MASTER_RESOURCES = new Set(["options", "farmers", "seasons", "sheds", "chambers", "locations", "users", "roles", "audit", "settings", "notifications", "search"]);

export async function handleMaster(ctx: RouteContext) {
  const resource = ctx.path[0];
  switch (resource) {
    case "options": return handleOptions(ctx);
    case "farmers": return handleFarmers(ctx);
    case "seasons": return handleSeasons(ctx);
    case "sheds": return handleSheds(ctx);
    case "chambers": return handleChambers(ctx);
    case "locations": return handleLocations(ctx);
    case "users": return handleUsers(ctx);
    case "roles": return handleRoles(ctx);
    case "audit": return handleAudit(ctx);
    case "settings": return handleSettings(ctx);
    case "notifications": return handleNotifications(ctx);
    case "search": return handleSearch(ctx);
    default: throw new AppError(404, "API route not found");
  }
}

void attendance;
void count;
void gateEntries;
void capRow;
