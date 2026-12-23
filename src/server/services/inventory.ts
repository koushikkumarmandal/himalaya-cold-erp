import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import {
  bonds,
  chambers,
  farmers,
  gateEntries,
  inventoryMovements,
  invoices,
  loadingRecords,
  packets,
  seasons,
  sheds,
  storageLocations,
  trucks,
  unloadingRecords,
  type PacketStatus,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import { addInvoiceCharge } from "./billing";
import {
  addLedger,
  createReceipt,
  fyCode,
  logAudit,
  nextNumber,
  notify,
  reserveSequence,
  round2,
  toDateStr,
  type Actor,
} from "./core";

export const IN_STOCK: PacketStatus[] = ["stored", "transferred"];

function chunks<T>(arr: T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function occupancy(
  tx: DB,
  where: ReturnType<typeof eq>,
): Promise<{ count: number; kg: number }> {
  const [row] = await tx
    .select({
      count: sql<number>`count(*)::int`,
      kg: sql<number>`coalesce(sum(${packets.weightKg}), 0)::float`,
    })
    .from(packets)
    .where(and(where, inArray(packets.status, IN_STOCK)));
  return { count: Number(row?.count ?? 0), kg: Number(row?.kg ?? 0) };
}

async function upsertTruck(
  tx: DB,
  input: { vehicleNumber: string; ownerName?: string | null; driverMobile?: string | null; ownerMobile?: string | null },
) {
  const reg = input.vehicleNumber.trim().toUpperCase();
  const [existing] = await tx.select().from(trucks).where(eq(trucks.registrationNumber, reg)).limit(1);
  if (existing) return existing;
  const [created] = await tx
    .insert(trucks)
    .values({
      registrationNumber: reg,
      ownerName: input.ownerName ?? null,
      ownerMobile: input.ownerMobile ?? input.driverMobile ?? null,
    })
    .returning();
  return created;
}

async function createGateForMovement(
  tx: DB,
  input: {
    vehicleNumber: string;
    driverName?: string | null;
    driverMobile?: string | null;
    truckOwner?: string | null;
    purpose: "loading" | "unloading";
    farmerId: number;
    bondId: number;
    packetCount: number;
    at: Date;
    actor?: Actor | null;
    securityStaff?: string | null;
  },
) {
  const truck = await upsertTruck(tx, {
    vehicleNumber: input.vehicleNumber,
    ownerName: input.truckOwner,
    driverMobile: input.driverMobile,
  });
  const fy = fyCode(toDateStr(input.at));
  const gateNumber = await nextNumber(tx, `gate:${fy}`, `GATE-${fy}`, 5);
  const [gate] = await tx
    .insert(gateEntries)
    .values({
      gateNumber,
      truckId: truck.id,
      vehicleNumber: truck.registrationNumber,
      driverName: input.driverName ?? null,
      driverMobile: input.driverMobile ?? null,
      purpose: input.purpose,
      farmerId: input.farmerId,
      bondId: input.bondId,
      packetCount: input.packetCount,
      securityStaff: input.securityStaff ?? "Gate Desk",
      entryAt: new Date(input.at.getTime() - 30 * 60_000),
      exitAt: new Date(input.at.getTime() + 15 * 60_000),
      status: "exited",
      createdBy: input.actor?.id ?? null,
    })
    .returning();
  return { gate, truck };
}

export type CreateLoadingInput = {
  bondId: number;
  packetCount: number;
  packetWeightKg?: number;
  shedId: number;
  chamberId: number;
  locationId?: number | null;
  vehicleNumber: string;
  driverName?: string | null;
  driverMobile?: string | null;
  truckOwner?: string | null;
  loadingCharges?: number;
  labourCharges?: number;
  labourDetails?: string | null;
  supervisor?: string | null;
  photoUrl?: string | null;
  remarks?: string | null;
  loadedAt?: Date;
  securityStaff?: string | null;
};

/**
 * Incoming potato loading. Runs in one database transaction:
 * validates capacity and bond quantity, creates packets, writes the movement ledger,
 * updates bond and invoice, records the truck at the gate and issues receipts.
 */
export async function createLoading(db: DB, actor: Actor | null, input: CreateLoadingInput) {
  const pc = Math.floor(Number(input.packetCount));
  if (!Number.isFinite(pc) || pc <= 0) throw new AppError(400, "Packet quantity must be a positive number");
  const at = input.loadedAt ?? new Date();
  const dateStr = toDateStr(at);

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [bond] = await tx.select().from(bonds).where(eq(bonds.id, input.bondId)).for("update");
    if (!bond) throw new AppError(404, "Bond not found");
    if (bond.status === "cancelled") throw new AppError(409, "Cannot load against a cancelled bond");
    if (bond.status === "fully_released") throw new AppError(409, "This bond is already fully released or closed");
    const already = Number(bond.receivedPackets);
    if (already + pc > Number(bond.packetCount)) {
      throw new AppError(
        400,
        `Loading exceeds bond quantity. Bond allows ${Number(bond.packetCount)} packets; ${already} already loaded, ${Number(bond.packetCount) - already} remaining.`,
      );
    }

    const [shed] = await tx.select().from(sheds).where(eq(sheds.id, input.shedId)).for("update");
    if (!shed || !shed.isActive) throw new AppError(400, "Destination shed is not available");
    const [chamber] = await tx.select().from(chambers).where(eq(chambers.id, input.chamberId)).for("update");
    if (!chamber || !chamber.isActive) throw new AppError(400, "Destination chamber is not available");
    if (chamber.shedId !== shed.id) throw new AppError(400, "Chamber does not belong to the selected shed");

    let location: typeof storageLocations.$inferSelect | null = null;
    if (input.locationId) {
      const [loc] = await tx
        .select()
        .from(storageLocations)
        .where(eq(storageLocations.id, input.locationId))
        .for("update");
      if (!loc || !loc.isActive) throw new AppError(400, "Storage location is not available");
      if (loc.chamberId !== chamber.id) throw new AppError(400, "Location does not belong to the selected chamber");
      location = loc;
    }

    const packetWeight = round2(Number(input.packetWeightKg ?? bond.packetWeightKg));
    if (!Number.isFinite(packetWeight) || packetWeight <= 0) throw new AppError(400, "Packet weight must be positive");
    const totalWeight = round2(pc * packetWeight);

    const shedOcc = await occupancy(tx, eq(packets.shedId, shed.id));
    if (shedOcc.count + pc > shed.capacityPackets) {
      throw new AppError(
        409,
        `Shed ${shed.code} does not have enough space. ${shed.capacityPackets - shedOcc.count} packets available, ${pc} requested.`,
      );
    }
    if (shedOcc.kg + totalWeight > Number(shed.capacityKg) + 0.01) {
      throw new AppError(409, `Shed ${shed.code} weight capacity exceeded.`);
    }
    const chamberOcc = await occupancy(tx, eq(packets.chamberId, chamber.id));
    if (chamberOcc.count + pc > chamber.capacityPackets) {
      throw new AppError(
        409,
        `Chamber ${chamber.code} does not have enough space. ${chamber.capacityPackets - chamberOcc.count} packets available, ${pc} requested.`,
      );
    }
    if (chamberOcc.kg + totalWeight > Number(chamber.capacityKg) + 0.01) {
      throw new AppError(409, `Chamber ${chamber.code} weight capacity exceeded.`);
    }
    if (location) {
      const locOcc = await occupancy(tx, eq(packets.locationId, location.id));
      if (locOcc.count + pc > location.capacityPackets) {
        throw new AppError(
          409,
          `Location ${location.floor} / ${location.rowLabel} has only ${location.capacityPackets - locOcc.count} packets free.`,
        );
      }
      if (locOcc.kg + totalWeight > Number(location.capacityKg) + 0.01) {
        throw new AppError(409, `Location ${location.floor} / ${location.rowLabel} weight capacity exceeded.`);
      }
    }

    const [season] = await tx.select().from(seasons).where(eq(seasons.id, bond.seasonId)).limit(1);
    if (!season) throw new AppError(400, "Season not found for this bond");

    const fy = fyCode(dateStr);
    const loadingNumber = await nextNumber(tx, `loading:${fy}`, `LD-${fy}`, 5);
    const startNo = await reserveSequence(tx, `packet:${bond.seasonId}`, pc);

    const packetRows: (typeof packets.$inferInsert)[] = [];
    for (let i = 0; i < pc; i++) {
      const packetCode = `PKT-${season.bondPrefix}-${String(startNo + i).padStart(6, "0")}`;
      packetRows.push({
        packetCode,
        qrCode: `COLDERP|PKT|${packetCode}`,
        farmerId: bond.farmerId,
        bondId: bond.id,
        seasonId: bond.seasonId,
        variety: bond.variety,
        weightKg: packetWeight,
        shedId: shed.id,
        chamberId: chamber.id,
        locationId: location?.id ?? null,
        floor: location?.floor ?? null,
        rowLabel: location?.rowLabel ?? null,
        storageDate: dateStr,
        status: "stored",
      });
    }

    const insertedPackets: { id: number; packetCode: string; weightKg: number }[] = [];
    for (const chunk of chunks(packetRows)) {
      const rows = await tx
        .insert(packets)
        .values(chunk)
        .returning({ id: packets.id, packetCode: packets.packetCode, weightKg: packets.weightKg });
      insertedPackets.push(...rows);
    }

    const { gate, truck } = await createGateForMovement(tx, {
      vehicleNumber: input.vehicleNumber,
      driverName: input.driverName,
      driverMobile: input.driverMobile,
      truckOwner: input.truckOwner,
      purpose: "loading",
      farmerId: bond.farmerId,
      bondId: bond.id,
      packetCount: pc,
      at,
      actor,
      securityStaff: input.securityStaff,
    });

    const [record] = await tx
      .insert(loadingRecords)
      .values({
        loadingNumber,
        bondId: bond.id,
        farmerId: bond.farmerId,
        seasonId: bond.seasonId,
        gateEntryId: gate.id,
        truckId: truck.id,
        vehicleNumber: truck.registrationNumber,
        driverName: input.driverName ?? null,
        driverMobile: input.driverMobile ?? null,
        truckOwner: input.truckOwner ?? null,
        variety: bond.variety,
        packetCount: pc,
        packetWeightKg: packetWeight,
        totalWeightKg: totalWeight,
        shedId: shed.id,
        chamberId: chamber.id,
        locationId: location?.id ?? null,
        loadingCharges: round2(Number(input.loadingCharges ?? 0)),
        labourCharges: round2(Number(input.labourCharges ?? 0)),
        labourDetails: input.labourDetails ?? null,
        supervisor: input.supervisor ?? actor?.name ?? null,
        photoUrl: input.photoUrl ?? null,
        remarks: input.remarks ?? null,
        loadedAt: at,
        createdBy: actor?.id ?? null,
      })
      .returning();

    const movementRows: (typeof inventoryMovements.$inferInsert)[] = insertedPackets.map((p) => ({
      packetId: p.id,
      bondId: bond.id,
      movementType: "inbound" as const,
      toShedId: shed.id,
      toChamberId: chamber.id,
      toLocationId: location?.id ?? null,
      quantity: 1,
      weightKg: Number(p.weightKg),
      referenceType: "loading",
      referenceId: record.id,
      notes: `Loaded via ${loadingNumber}`,
      createdBy: actor?.id ?? null,
      createdAt: at,
    }));
    for (const chunk of chunks(movementRows)) await tx.insert(inventoryMovements).values(chunk);

    const newReceived = already + pc;
    const newRemaining = newReceived - Number(bond.releasedPackets) - Number(bond.damagedPackets) - Number(bond.missingPackets);
    const newStatus = newRemaining <= 0 ? "fully_released" : Number(bond.releasedPackets) > 0 ? "partially_released" : "active";
    await tx
      .update(bonds)
      .set({ receivedPackets: newReceived, remainingPackets: newRemaining, status: newStatus, updatedAt: new Date() })
      .where(eq(bonds.id, bond.id));

    const loadingCharges = round2(Number(input.loadingCharges ?? 0));
    if (loadingCharges > 0) {
      const [invoice] = await tx.select().from(invoices).where(eq(invoices.bondId, bond.id)).limit(1);
      if (invoice) {
        await addInvoiceCharge(tx, {
          invoiceId: invoice.id,
          description: `Loading charges — ${loadingNumber} (${pc} packets)`,
          category: "loading",
          quantity: pc,
          rate: round2(loadingCharges / pc),
          amount: loadingCharges,
          sourceType: "loading",
          sourceId: record.id,
          actor,
          date: at,
        });
      }
    }

    const receipt = await createReceipt(tx, {
      type: "loading",
      farmerId: bond.farmerId,
      bondId: bond.id,
      amount: loadingCharges,
      paymentMethod: "—",
      description: `Potato loading receipt — ${pc} packets of ${bond.variety} (${loadingNumber})`,
      date: at,
      actor,
      metadata: {
        loadingNumber,
        vehicleNumber: truck.registrationNumber,
        shed: shed.code,
        chamber: chamber.code,
        packets: pc,
        totalWeightKg: totalWeight,
      },
    });

    await logAudit(tx, actor, "create", "loading", record.id, `Loaded ${pc} packets for ${bond.bondNumber} into ${shed.code}/${chamber.code}`, {
      bondId: bond.id,
      loadingNumber,
    });
    await notify(tx, {
      title: "Potato loading completed",
      message: `${pc} packets (${totalWeight.toLocaleString("en-IN")} kg) loaded for bond ${bond.bondNumber} into ${shed.code}/${chamber.code}.`,
      type: "success",
      link: `/bonds/${bond.id}`,
    });

    return { record, gate, receipt, packetsCreated: insertedPackets.length };
  });
}

export type CreateUnloadingInput = {
  bondId: number;
  packetCount?: number;
  packetIds?: number[];
  vehicleNumber: string;
  driverName?: string | null;
  driverMobile?: string | null;
  truckOwner?: string | null;
  labourCharges?: number;
  transportCharges?: number;
  labourDetails?: string | null;
  supervisor?: string | null;
  releaseAuthorizedBy: string;
  paymentVerified?: boolean;
  remarks?: string | null;
  releasedAt?: Date;
  securityStaff?: string | null;
};

/** Outgoing potato release. Supports full and partial release with FIFO selection. */
export async function createUnloading(db: DB, actor: Actor | null, input: CreateUnloadingInput) {
  const at = input.releasedAt ?? new Date();
  const dateStr = toDateStr(at);

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [bond] = await tx.select().from(bonds).where(eq(bonds.id, input.bondId)).for("update");
    if (!bond) throw new AppError(404, "Bond not found");
    if (bond.status === "cancelled") throw new AppError(409, "Bond is cancelled");
    if (bond.status === "pending" || bond.status === "draft" || Number(bond.receivedPackets) === 0) {
      throw new AppError(409, "No potato stock has been loaded against this bond yet");
    }
    if (bond.status === "fully_released" || Number(bond.remainingPackets) <= 0) {
      throw new AppError(409, "This bond has no packets remaining for release");
    }

    let selected: (typeof packets.$inferSelect)[] = [];
    const requested = input.packetIds ? input.packetIds.length : Math.floor(Number(input.packetCount ?? 0));
    if (!Number.isFinite(requested) || requested <= 0) throw new AppError(400, "Release quantity must be greater than zero");

    if (input.packetIds?.length) {
      selected = await tx
        .select()
        .from(packets)
        .where(and(eq(packets.bondId, bond.id), inArray(packets.id, input.packetIds), inArray(packets.status, IN_STOCK)))
        .orderBy(asc(packets.id));
      if (selected.length !== input.packetIds.length) {
        throw new AppError(409, "Some selected packets are not available in stock for this bond");
      }
    } else {
      selected = await tx
        .select()
        .from(packets)
        .where(and(eq(packets.bondId, bond.id), inArray(packets.status, IN_STOCK)))
        .orderBy(asc(packets.id))
        .limit(requested);
    }
    if (selected.length === 0) throw new AppError(409, "No packets available for release");
    if (selected.length < requested) {
      throw new AppError(409, `Cannot release ${requested} packets. Only ${selected.length} packets are available in stock.`);
    }
    const pc = selected.length;
    const totalWeight = round2(selected.reduce((s, p) => s + Number(p.weightKg), 0));

    const [invoice] = await tx.select().from(invoices).where(eq(invoices.bondId, bond.id)).for("update");
    if (invoice && invoice.status !== "cancelled" && Number(invoice.balanceAmount) > 0.004 && !input.paymentVerified) {
      throw new AppError(
        409,
        `Outstanding payment of ₹${Number(invoice.balanceAmount).toFixed(2)} must be verified before release. Record the payment or tick payment verification.`,
      );
    }
    if (!input.releaseAuthorizedBy?.trim()) throw new AppError(400, "Release authorization name is required");

    const inStock = await occupancy(tx, eq(packets.bondId, bond.id));
    const releaseType = pc >= inStock.count ? "full" : "partial";

    const fy = fyCode(dateStr);
    const unloadingNumber = await nextNumber(tx, `unloading:${fy}`, `UL-${fy}`, 5);
    const { gate, truck } = await createGateForMovement(tx, {
      vehicleNumber: input.vehicleNumber,
      driverName: input.driverName,
      driverMobile: input.driverMobile,
      truckOwner: input.truckOwner,
      purpose: "unloading",
      farmerId: bond.farmerId,
      bondId: bond.id,
      packetCount: pc,
      at,
      actor,
      securityStaff: input.securityStaff,
    });

    const labour = round2(Number(input.labourCharges ?? 0));
    const transport = round2(Number(input.transportCharges ?? 0));
    const totalCharges = round2(labour + transport);
    const [record] = await tx
      .insert(unloadingRecords)
      .values({
        unloadingNumber,
        bondId: bond.id,
        farmerId: bond.farmerId,
        seasonId: bond.seasonId,
        gateEntryId: gate.id,
        truckId: truck.id,
        vehicleNumber: truck.registrationNumber,
        driverName: input.driverName ?? null,
        driverMobile: input.driverMobile ?? null,
        releaseType,
        packetCount: pc,
        totalWeightKg: totalWeight,
        labourCharges: labour,
        transportCharges: transport,
        totalCharges,
        labourDetails: input.labourDetails ?? null,
        supervisor: input.supervisor ?? actor?.name ?? null,
        releaseAuthorizedBy: input.releaseAuthorizedBy.trim(),
        paymentVerified: Boolean(input.paymentVerified) || !invoice || Number(invoice.balanceAmount) <= 0.004,
        remarks: input.remarks ?? null,
        releasedAt: at,
        createdBy: actor?.id ?? null,
      })
      .returning();

    const ids = selected.map((p) => p.id);
    await tx.update(packets).set({ status: "released", releasedAt: at, updatedAt: new Date() }).where(inArray(packets.id, ids));

    const movementRows: (typeof inventoryMovements.$inferInsert)[] = selected.map((p) => ({
      packetId: p.id,
      bondId: bond.id,
      movementType: "release" as const,
      fromShedId: p.shedId,
      fromChamberId: p.chamberId,
      fromLocationId: p.locationId,
      quantity: 1,
      weightKg: Number(p.weightKg),
      referenceType: "unloading",
      referenceId: record.id,
      notes: `${releaseType === "full" ? "Full" : "Partial"} release via ${unloadingNumber}`,
      createdBy: actor?.id ?? null,
      createdAt: at,
    }));
    for (const chunk of chunks(movementRows)) await tx.insert(inventoryMovements).values(chunk);

    const newReleased = Number(bond.releasedPackets) + pc;
    const newRemaining = Math.max(
      0,
      Number(bond.receivedPackets) - newReleased - Number(bond.damagedPackets) - Number(bond.missingPackets),
    );
    const newStatus = newRemaining <= 0 ? "fully_released" : "partially_released";
    await tx
      .update(bonds)
      .set({ releasedPackets: newReleased, remainingPackets: newRemaining, status: newStatus, updatedAt: new Date() })
      .where(eq(bonds.id, bond.id));

    if (totalCharges > 0 && invoice) {
      await addInvoiceCharge(tx, {
        invoiceId: invoice.id,
        description: `Unloading, labour & transport charges — ${unloadingNumber} (${pc} packets)`,
        category: "unloading",
        quantity: 1,
        rate: totalCharges,
        amount: totalCharges,
        sourceType: "unloading",
        sourceId: record.id,
        actor,
        date: at,
      });
    }

    const receipt = await createReceipt(tx, {
      type: "unloading",
      farmerId: bond.farmerId,
      bondId: bond.id,
      amount: totalCharges,
      paymentMethod: "—",
      description: `Potato unloading receipt — ${pc} packets released (${unloadingNumber})`,
      date: at,
      actor,
      metadata: {
        unloadingNumber,
        vehicleNumber: truck.registrationNumber,
        releaseType,
        packets: pc,
        totalWeightKg: totalWeight,
      },
    });

    await logAudit(tx, actor, "create", "unloading", record.id, `Released ${pc} packets from bond ${bond.bondNumber} (${releaseType})`, {
      bondId: bond.id,
      unloadingNumber,
    });
    await notify(tx, {
      title: newStatus === "fully_released" ? "Bond fully released" : "Potato release completed",
      message: `${pc} packets released from bond ${bond.bondNumber}. ${newRemaining} packets remain in storage.`,
      type: newStatus === "fully_released" ? "success" : "info",
      link: `/bonds/${bond.id}`,
    });

    return { record, gate, receipt, bondStatus: newStatus, remainingPackets: newRemaining, invoice };
  });
}

export async function transferPackets(
  db: DB,
  actor: Actor | null,
  input: {
    packetIds: number[];
    toShedId: number;
    toChamberId: number;
    toLocationId?: number | null;
    notes?: string | null;
  },
) {
  if (!input.packetIds?.length) throw new AppError(400, "Select at least one packet to transfer");
  const uniqueIds = [...new Set(input.packetIds)];

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const selected = await tx
      .select()
      .from(packets)
      .where(and(inArray(packets.id, uniqueIds), inArray(packets.status, IN_STOCK)))
      .for("update");
    if (selected.length !== uniqueIds.length) throw new AppError(409, "Some packets are no longer in stock");

    const [shed] = await tx.select().from(sheds).where(eq(sheds.id, input.toShedId)).for("update");
    if (!shed || !shed.isActive) throw new AppError(400, "Destination shed is not available");
    const [chamber] = await tx.select().from(chambers).where(eq(chambers.id, input.toChamberId)).for("update");
    if (!chamber || !chamber.isActive) throw new AppError(400, "Destination chamber is not available");
    if (chamber.shedId !== shed.id) throw new AppError(400, "Chamber does not belong to the selected shed");
    let location: typeof storageLocations.$inferSelect | null = null;
    if (input.toLocationId) {
      const [loc] = await tx.select().from(storageLocations).where(eq(storageLocations.id, input.toLocationId)).for("update");
      if (!loc || !loc.isActive) throw new AppError(400, "Destination location is not available");
      if (loc.chamberId !== chamber.id) throw new AppError(400, "Location does not belong to the selected chamber");
      location = loc;
    }

    const incomingShed = selected.filter((p) => p.shedId !== shed.id);
    const incomingChamber = selected.filter((p) => p.chamberId !== chamber.id);
    const incomingLocation = selected.filter((p) => p.locationId !== (location?.id ?? null));

    const check = async (
      where: ReturnType<typeof eq>,
      capP: number,
      capKg: number,
      rows: (typeof packets.$inferSelect)[],
      label: string,
    ) => {
      if (rows.length === 0) return;
      const occ = await occupancy(tx, where);
      const addKg = rows.reduce((s, p) => s + Number(p.weightKg), 0);
      if (occ.count + rows.length > capP || occ.kg + addKg > capKg + 0.01) {
        throw new AppError(409, `${label} does not have enough free capacity for this transfer`);
      }
    };
    await check(eq(packets.shedId, shed.id), shed.capacityPackets, Number(shed.capacityKg), incomingShed, `Shed ${shed.code}`);
    await check(eq(packets.chamberId, chamber.id), chamber.capacityPackets, Number(chamber.capacityKg), incomingChamber, `Chamber ${chamber.code}`);
    if (location) {
      await check(
        eq(packets.locationId, location.id),
        location.capacityPackets,
        Number(location.capacityKg),
        incomingLocation,
        `Location ${location.floor}/${location.rowLabel}`,
      );
    }

    for (const p of selected) {
      await tx
        .update(packets)
        .set({
          shedId: shed.id,
          chamberId: chamber.id,
          locationId: location?.id ?? null,
          floor: location?.floor ?? null,
          rowLabel: location?.rowLabel ?? null,
          status: p.status === "stored" ? "transferred" : p.status,
          updatedAt: new Date(),
        })
        .where(eq(packets.id, p.id));
    }
    await tx.insert(inventoryMovements).values(
      selected.map((p) => ({
        packetId: p.id,
        bondId: p.bondId,
        movementType: "transfer" as const,
        fromShedId: p.shedId,
        fromChamberId: p.chamberId,
        fromLocationId: p.locationId,
        toShedId: shed.id,
        toChamberId: chamber.id,
        toLocationId: location?.id ?? null,
        quantity: 1,
        weightKg: Number(p.weightKg),
        referenceType: "transfer",
        notes: input.notes ?? `Transferred to ${shed.code}/${chamber.code}`,
        createdBy: actor?.id ?? null,
      })),
    );
    await logAudit(tx, actor, "transfer", "packets", null, `Transferred ${selected.length} packets to ${shed.code}/${chamber.code}`, {
      packetIds: uniqueIds,
    });
    return { transferred: selected.length, to: `${shed.code}/${chamber.code}` };
  });
}

export async function markPackets(
  db: DB,
  actor: Actor | null,
  input: { packetIds: number[]; type: "damaged" | "missing"; notes?: string | null },
) {
  if (!input.packetIds?.length) throw new AppError(400, "Select at least one packet");
  const uniqueIds = [...new Set(input.packetIds)];

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const selected = await tx
      .select()
      .from(packets)
      .where(and(inArray(packets.id, uniqueIds), inArray(packets.status, IN_STOCK)))
      .for("update");
    if (selected.length !== uniqueIds.length) throw new AppError(409, "Some packets are no longer in stock");
    const now = new Date();
    await tx.update(packets).set({ status: input.type, releasedAt: now, updatedAt: now }).where(inArray(packets.id, uniqueIds));
    await tx.insert(inventoryMovements).values(
      selected.map((p) => ({
        packetId: p.id,
        bondId: p.bondId,
        movementType: input.type as "damage" | "missing",
        fromShedId: p.shedId,
        fromChamberId: p.chamberId,
        fromLocationId: p.locationId,
        quantity: 1,
        weightKg: Number(p.weightKg),
        referenceType: input.type,
        notes: input.notes ?? `Marked as ${input.type}`,
        createdBy: actor?.id ?? null,
      })),
    );

    const bondIds = [...new Set(selected.map((p) => p.bondId))];
    for (const bondId of bondIds) {
      const count = selected.filter((p) => p.bondId === bondId).length;
      const [bond] = await tx.select().from(bonds).where(eq(bonds.id, bondId)).for("update");
      if (!bond) continue;
      const damaged = Number(bond.damagedPackets) + (input.type === "damaged" ? count : 0);
      const missing = Number(bond.missingPackets) + (input.type === "missing" ? count : 0);
      const remaining = Math.max(0, Number(bond.receivedPackets) - Number(bond.releasedPackets) - damaged - missing);
      const status = remaining <= 0 ? "fully_released" : Number(bond.releasedPackets) > 0 ? "partially_released" : "active";
      await tx.update(bonds).set({ damagedPackets: damaged, missingPackets: missing, remainingPackets: remaining, status, updatedAt: now }).where(eq(bonds.id, bondId));
    }
    await logAudit(tx, actor, input.type, "packets", null, `Marked ${selected.length} packets as ${input.type}`, { packetIds: uniqueIds });
    await notify(tx, {
      title: input.type === "damaged" ? "Damaged packets recorded" : "Missing packets recorded",
      message: `${selected.length} packet(s) marked as ${input.type}. Inventory and bond balances were updated.`,
      type: "warning",
      link: "/packets",
    });
    return { updated: selected.length, type: input.type };
  });
}

export async function getBondAvailablePackets(db: DB, bondId: number) {
  const rows = await db
    .select({ id: packets.id, packetCode: packets.packetCode, weightKg: packets.weightKg })
    .from(packets)
    .where(and(eq(packets.bondId, bondId), inArray(packets.status, IN_STOCK)))
    .orderBy(asc(packets.id));
  return rows;
}

export async function getFarmerBondsForRelease(db: DB, farmerId: number) {
  const rows = await db
    .select({
      id: bonds.id,
      bondNumber: bonds.bondNumber,
      variety: bonds.variety,
      remainingPackets: bonds.remainingPackets,
      receivedPackets: bonds.receivedPackets,
      status: bonds.status,
    })
    .from(bonds)
    .where(and(eq(bonds.farmerId, farmerId), inArray(bonds.status, ["active", "partially_released"])))
    .orderBy(asc(bonds.id));
  return rows;
}

export function unusedInventoryRefs() {
  return { farmers };
}
