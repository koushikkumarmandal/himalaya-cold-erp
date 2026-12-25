import { eq } from "drizzle-orm";
import type { DB } from "@/db";
import {
  bonds,
  chambers,
  farmers,
  invoiceItems,
  invoices,
  seasons,
  sheds,
  storageLocations,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import { recalcInvoice, recordPaymentTx } from "./billing";
import {
  addDaysStr,
  addLedger,
  createReceipt,
  fyCode,
  getSettings,
  logAudit,
  nextNumber,
  notify,
  round2,
  toDateStr,
  type Actor,
} from "./core";

export type CreateBondInput = {
  farmerId?: number | null;
  farmerName?: string;
  farmerMobile?: string | null;
  seasonId: number;
  variety: string;
  depositDate?: string;
  packetCount: number;
  packetWeightKg: number;
  storageRate?: number;
  discount?: number;
  advanceAmount?: number;
  advanceMethod?: string;
  taxRate?: number;
  shedId?: number | null;
  chamberId?: number | null;
  locationId?: number | null;
  shelfLabel?: string | null;
  vehicleNumber?: string | null;
  storageTerms?: string | null;
  remarks?: string | null;
};

export async function createBond(db: DB, actor: Actor | null, input: CreateBondInput) {
  const packetCount = Math.floor(Number(input.packetCount));
  const packetWeightKg = round2(Number(input.packetWeightKg));
  if (!Number.isFinite(packetCount) || packetCount <= 0) throw new AppError(400, "Packet quantity must be a positive whole number");
  if (!Number.isFinite(packetWeightKg) || packetWeightKg <= 0) throw new AppError(400, "Packet weight must be greater than zero");
  const depositDate = input.depositDate ?? toDateStr();

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    let farmer: typeof farmers.$inferSelect | undefined;
    if (input.farmerId) {
      const [found] = await tx.select().from(farmers).where(eq(farmers.id, input.farmerId)).limit(1);
      if (!found || !found.isActive) throw new AppError(400, "Select an active farmer");
      farmer = found;
    } else {
      const name = input.farmerName?.trim();
      if (!name || name.length < 2) throw new AppError(400, "Farmer name is required");
      const [existing] = await tx.select().from(farmers).where(eq(farmers.fullName, name)).limit(1);
      if (existing) {
        farmer = existing;
      } else {
        const farmerCode = await nextNumber(tx, "farmer", "FRM", 4);
        const [created] = await tx
          .insert(farmers)
          .values({
            farmerCode,
            fullName: name,
            mobile: input.farmerMobile?.trim() || "0000000000",
            isActive: true,
          })
          .returning();
        farmer = created;
      }
    }
    const [season] = await tx.select().from(seasons).where(eq(seasons.id, input.seasonId)).limit(1);
    if (!season) throw new AppError(400, "Select a storage season");
    if (season.status === "closed") throw new AppError(409, `Season ${season.name} is closed. Create or open another season to register bonds.`);

    if (input.shedId) {
      const [shed] = await tx.select().from(sheds).where(eq(sheds.id, input.shedId)).limit(1);
      if (!shed) throw new AppError(400, "Selected shed was not found");
      if (input.chamberId) {
        const [chamber] = await tx.select().from(chambers).where(eq(chambers.id, input.chamberId)).limit(1);
        if (!chamber || chamber.shedId !== shed.id) throw new AppError(400, "Chamber does not belong to the selected shed");
        if (input.locationId) {
          const [loc] = await tx.select().from(storageLocations).where(eq(storageLocations.id, input.locationId)).limit(1);
          if (!loc || loc.chamberId !== chamber.id) throw new AppError(400, "Location does not belong to the selected chamber");
        }
      }
    }

    const storageRate = round2(Number(input.storageRate ?? season.storageRatePerPacket));
    if (storageRate < 0) throw new AppError(400, "Storage rate cannot be negative");
    const totalWeightKg = round2(packetCount * packetWeightKg);
    const storageCharges = round2(packetCount * storageRate);
    const discount = round2(Number(input.discount ?? 0));
    if (discount < 0) throw new AppError(400, "Discount cannot be negative");
    if (discount > storageCharges) throw new AppError(400, "Discount cannot be more than storage charges");
    const advanceAmount = round2(Number(input.advanceAmount ?? 0));
    if (advanceAmount < 0) throw new AppError(400, "Advance amount cannot be negative");

    const settings = await getSettings(tx);
    const taxRate = round2(Number(input.taxRate ?? settings.defaultTaxRate));
    const taxable = storageCharges - discount;
    const tax = round2((taxable * taxRate) / 100);
    const invoiceTotal = round2(taxable + tax);
    if (advanceAmount > invoiceTotal + 0.01) throw new AppError(400, "Advance amount cannot exceed the bond invoice total");

    const bondNumber = await nextNumber(tx, `bond:${season.id}`, `BOND-${season.bondPrefix}`, 4);
    const [bond] = await tx
      .insert(bonds)
      .values({
        bondNumber,
        seasonId: season.id,
        farmerId: farmer.id,
        farmerName: farmer.fullName,
        variety: input.variety.trim(),
        depositDate,
        packetCount,
        packetWeightKg,
        totalWeightKg,
        storageRate,
        storageCharges,
        storageTerms: input.storageTerms?.trim() || settings.bondTerms || null,
        discount,
        advanceAmount,
        shedId: input.shedId ?? null,
        chamberId: input.chamberId ?? null,
        locationId: input.locationId ?? null,
        shelfLabel: input.shelfLabel?.trim() || null,
        vehicleNumber: input.vehicleNumber?.trim().toUpperCase() || null,
        status: "pending",
        qrCode: `COLDERP|BOND|${bondNumber}`,
        remarks: input.remarks ?? null,
        createdBy: actor?.id ?? null,
      })
      .returning();

    const fy = fyCode(depositDate);
    const invoiceNumber = await nextNumber(tx, `invoice:${fy}`, `INV-${fy}`, 4);
    const [invoice] = await tx
      .insert(invoices)
      .values({
        invoiceNumber,
        bondId: bond.id,
        farmerId: farmer.id,
        seasonId: season.id,
        invoiceDate: depositDate,
        dueDate: addDaysStr(depositDate, 180),
        discount,
        taxRate,
        notes: `Storage charges for bond ${bondNumber} — ${packetCount} packets of ${bond.variety}`,
        createdBy: actor?.id ?? null,
      })
      .returning();

    await tx.insert(invoiceItems).values({
      invoiceId: invoice.id,
      description: `Potato storage charges — ${packetCount} packets × ₹${storageRate.toFixed(2)} (${season.name})`,
      category: "storage",
      quantity: packetCount,
      rate: storageRate,
      amount: storageCharges,
      sourceType: "bond",
      sourceId: bond.id,
    });
    const calculated = await recalcInvoice(tx, invoice.id);

    await addLedger(tx, {
      farmerId: farmer.id,
      bondId: bond.id,
      type: "invoice",
      referenceType: "invoice",
      referenceId: invoice.id,
      description: `Storage charges — bond ${bondNumber} (${invoiceNumber})`,
      debit: Number(calculated.totalAmount),
      date: new Date(`${depositDate}T12:00:00+05:30`),
    });

    let advanceResult: Awaited<ReturnType<typeof recordPaymentTx>> | null = null;
    if (advanceAmount > 0) {
      advanceResult = await recordPaymentTx(tx, actor, {
        farmerId: farmer.id,
        bondId: bond.id,
        invoiceId: invoice.id,
        amount: advanceAmount,
        method: input.advanceMethod ?? "cash",
        paymentDate: depositDate,
        notes: `Advance payment at bond creation — ${bondNumber}`,
        receiptType: "advance",
      });
    }

    const depositReceipt = await createReceipt(tx, {
      type: "deposit",
      farmerId: farmer.id,
      bondId: bond.id,
      amount: 0,
      paymentMethod: "—",
      description: `Potato deposit receipt — ${packetCount} packets of ${bond.variety}, ${totalWeightKg.toLocaleString("en-IN")} kg (Bond ${bondNumber})`,
      date: new Date(`${depositDate}T12:00:00+05:30`),
      actor,
      metadata: {
        bondNumber,
        variety: bond.variety,
        packets: packetCount,
        packetWeightKg,
        totalWeightKg,
        season: season.name,
      },
    });

    await logAudit(tx, actor, "create", "bonds", bond.id, `Created bond ${bondNumber} for ${farmer.fullName} (${packetCount} packets)`, {
      farmerId: farmer.id,
      invoiceNumber,
    });
    await notify(tx, {
      title: "New potato bond registered",
      message: `Bond ${bondNumber} registered for ${farmer.fullName} — ${packetCount} packets of ${bond.variety}. Invoice ${invoiceNumber} raised.`,
      type: "info",
      link: `/bonds/${bond.id}`,
    });

    return {
      bond,
      invoice: advanceResult?.invoice ?? calculated,
      depositReceipt,
      advanceReceipt: advanceResult?.receipt ?? null,
    };
  });
}

export async function updateBond(
  db: DB,
  actor: Actor | null,
  id: number,
  input: {
    variety?: string;
    packetCount?: number;
    packetWeightKg?: number;
    discount?: number;
    remarks?: string | null;
    shedId?: number | null;
    chamberId?: number | null;
    locationId?: number | null;
    shelfLabel?: string | null;
    vehicleNumber?: string | null;
  },
) {
  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [bond] = await tx.select().from(bonds).where(eq(bonds.id, id)).for("update");
    if (!bond) throw new AppError(404, "Bond not found");
    if (bond.status === "cancelled" || bond.status === "fully_released") {
      throw new AppError(409, "This bond can no longer be edited");
    }
    const hasStock = Number(bond.receivedPackets) > 0;
    if (hasStock && (input.packetCount !== undefined || input.packetWeightKg !== undefined || input.shedId !== undefined)) {
      throw new AppError(409, "Quantity, weight and storage location cannot be changed after loading has started. Use packet transfer instead.");
    }

    const patch: Partial<typeof bonds.$inferInsert> = { updatedAt: new Date() };
    if (input.variety !== undefined) patch.variety = input.variety.trim();
    if (input.remarks !== undefined) patch.remarks = input.remarks;
    if (input.shelfLabel !== undefined) patch.shelfLabel = input.shelfLabel?.trim() || null;
    if (input.vehicleNumber !== undefined) patch.vehicleNumber = input.vehicleNumber?.trim().toUpperCase() || null;

    let invoice = null as typeof invoices.$inferSelect | null;
    if (!hasStock) {
      const packetCount = input.packetCount !== undefined ? Math.floor(Number(input.packetCount)) : Number(bond.packetCount);
      const packetWeightKg = input.packetWeightKg !== undefined ? round2(Number(input.packetWeightKg)) : Number(bond.packetWeightKg);
      if (packetCount <= 0 || packetWeightKg <= 0) throw new AppError(400, "Packet quantity and weight must be positive");
      const storageCharges = round2(packetCount * Number(bond.storageRate));
      const discount = input.discount !== undefined ? round2(Number(input.discount)) : Number(bond.discount);
      if (discount < 0 || discount > storageCharges) throw new AppError(400, "Discount must be between zero and storage charges");
      patch.packetCount = packetCount;
      patch.packetWeightKg = packetWeightKg;
      patch.totalWeightKg = round2(packetCount * packetWeightKg);
      patch.storageCharges = storageCharges;
      patch.discount = discount;
      if (input.shedId !== undefined) patch.shedId = input.shedId;
      if (input.chamberId !== undefined) patch.chamberId = input.chamberId;
      if (input.locationId !== undefined) patch.locationId = input.locationId;

      const [inv] = await tx.select().from(invoices).where(eq(invoices.bondId, bond.id)).for("update");
      if (inv) {
        if (inv.status === "paid" || inv.status === "cancelled") throw new AppError(409, "Invoice is already settled or cancelled");
        if (Number(inv.paidAmount) > storageCharges - discount) {
          throw new AppError(409, "New total is lower than payments already received. Refund or adjust the payment first.");
        }
        const items = await tx.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
        const storageItem = items.find((i) => i.category === "storage");
        if (storageItem) {
          await tx.update(invoiceItems).set({ quantity: packetCount, amount: storageCharges }).where(eq(invoiceItems.id, storageItem.id));
        }
        await tx.update(invoices).set({ discount }).where(eq(invoices.id, inv.id));
        const oldTotal = Number(inv.totalAmount);
        invoice = await recalcInvoice(tx, inv.id);
        const delta = round2(Number(invoice.totalAmount) - oldTotal);
        if (Math.abs(delta) > 0.004) {
          await addLedger(tx, {
            farmerId: bond.farmerId,
            bondId: bond.id,
            type: "adjustment",
            referenceType: "invoice",
            referenceId: invoice.id,
            description: `Bond ${bond.bondNumber} revised — storage charges adjusted`,
            debit: delta > 0 ? delta : 0,
            credit: delta < 0 ? Math.abs(delta) : 0,
          });
        }
      }
    }
    const [updated] = await tx.update(bonds).set(patch).where(eq(bonds.id, id)).returning();
    await logAudit(tx, actor, "update", "bonds", id, `Updated bond ${bond.bondNumber}`);
    return { bond: updated, invoice };
  });
}

export async function cancelBond(db: DB, actor: Actor | null, id: number) {
  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [bond] = await tx.select().from(bonds).where(eq(bonds.id, id)).for("update");
    if (!bond) throw new AppError(404, "Bond not found");
    if (bond.status === "cancelled") throw new AppError(409, "Bond is already cancelled");
    if (Number(bond.receivedPackets) > 0) throw new AppError(409, "Bond has loaded packets. Release all packets before cancelling.");
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.bondId, id)).limit(1);
    if (invoice && Number(invoice.paidAmount) > 0) throw new AppError(409, "Bond has received payments. Refund or adjust the payments before cancelling.");
    await tx.update(bonds).set({ status: "cancelled", updatedAt: new Date() }).where(eq(bonds.id, id));
    if (invoice) {
      await tx.update(invoices).set({ status: "cancelled", updatedAt: new Date() }).where(eq(invoices.id, invoice.id));
      if (Number(invoice.totalAmount) > 0) {
        await addLedger(tx, {
          farmerId: bond.farmerId,
          bondId: bond.id,
          type: "adjustment",
          referenceType: "invoice",
          referenceId: invoice.id,
          description: `Bond ${bond.bondNumber} cancelled — invoice ${invoice.invoiceNumber} reversed`,
          credit: Number(invoice.balanceAmount),
        });
      }
    }
    await logAudit(tx, actor, "cancel", "bonds", id, `Cancelled bond ${bond.bondNumber}`);
    await notify(tx, {
      title: "Bond cancelled",
      message: `Bond ${bond.bondNumber} was cancelled.`,
      type: "warning",
      link: `/bonds/${id}`,
    });
    return { id, status: "cancelled" as const };
  });
}
