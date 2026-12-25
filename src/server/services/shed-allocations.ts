import { and, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import {
  bonds,
  chambers,
  farmers,
  gateEntries,
  invoices,
  packets,
  shedAllocations,
  sheds,
  trucks,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import { addInvoiceCharge, recordPaymentTx } from "./billing";
import { IN_STOCK } from "./inventory";
import {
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

export function buildUpiUri(opts: {
  upiId?: string | null;
  payeeName: string;
  amount: number;
  note: string;
}): string | null {
  const pa = opts.upiId?.trim();
  if (!pa || opts.amount <= 0) return null;
  const params = new URLSearchParams({
    pa,
    pn: opts.payeeName.slice(0, 50),
    am: round2(opts.amount).toFixed(2),
    cu: "INR",
    tn: opts.note.slice(0, 80),
  });
  return `upi://pay?${params.toString()}`;
}

export async function createShedAllocation(
  db: DB,
  actor: Actor | null,
  input: {
    bondId: number;
    shedId: number;
    chamberId?: number | null;
    packetCount: number;
    chargePerPacket?: number;
    vendorName?: string | null;
    vehicleNumber?: string | null;
    paymentMethod?: "upi" | "cash" | "bank_transfer" | "cheque" | "other";
    markPaid?: boolean;
    upiTxnRef?: string | null;
    notes?: string | null;
  },
) {
  const packetCount = Math.floor(Number(input.packetCount));
  if (!Number.isFinite(packetCount) || packetCount <= 0) {
    throw new AppError(400, "Packet quantity must be greater than zero");
  }
  const chargePerPacket = round2(Number(input.chargePerPacket ?? 0));
  if (chargePerPacket < 0) throw new AppError(400, "Charge per packet cannot be negative");

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [bond] = await tx.select().from(bonds).where(eq(bonds.id, input.bondId)).for("update");
    if (!bond) throw new AppError(404, "Bond not found");
    if (bond.status === "cancelled") throw new AppError(409, "Cannot allocate shed for a cancelled bond");

    const [farmer] = await tx.select().from(farmers).where(eq(farmers.id, bond.farmerId)).limit(1);
    if (!farmer) throw new AppError(404, "Farmer not found");

    const [shed] = await tx.select().from(sheds).where(eq(sheds.id, input.shedId)).for("update");
    if (!shed || !shed.isActive) throw new AppError(400, "Selected shed is not available");

    if (input.chamberId) {
      const [chamber] = await tx.select().from(chambers).where(eq(chambers.id, input.chamberId)).limit(1);
      if (!chamber || chamber.shedId !== shed.id) throw new AppError(400, "Chamber does not belong to the selected shed");
    }

    const [pktOcc] = await tx
      .select({ c: sql<number>`count(*)::int` })
      .from(packets)
      .where(and(eq(packets.shedId, shed.id), inArray(packets.status, IN_STOCK)));

    const [allocOcc] = await tx
      .select({ c: sql<number>`coalesce(sum(${shedAllocations.packetCount}), 0)::int` })
      .from(shedAllocations)
      .where(and(eq(shedAllocations.shedId, shed.id), inArray(shedAllocations.status, ["reserved", "repacking"])));

    const usedPackets = Number(pktOcc?.c ?? 0) + Number(allocOcc?.c ?? 0);
    const available = Math.max(0, Number(shed.capacityPackets) - usedPackets);
    if (packetCount > available) {
      throw new AppError(
        409,
        `Shed ${shed.code} does not have enough capacity. Available: ${available} packets, requested: ${packetCount}.`,
      );
    }

    const totalCharges = round2(packetCount * chargePerPacket);
    const fy = fyCode(toDateStr());
    const allocationNumber = await nextNumber(tx, `shed_alloc:${fy}`, `SHED-${fy}`, 4);

    const [alloc] = await tx
      .insert(shedAllocations)
      .values({
        allocationNumber,
        bondId: bond.id,
        farmerId: farmer.id,
        shedId: shed.id,
        chamberId: input.chamberId ?? null,
        packetCount,
        chargePerPacket,
        totalCharges,
        paymentMethod: input.paymentMethod ?? "upi",
        paymentStatus: input.markPaid ? "paid" : totalCharges <= 0 ? "paid" : "pending",
        upiTxnRef: input.upiTxnRef?.trim() || null,
        status: "reserved",
        vendorName: input.vendorName?.trim() || null,
        vehicleNumber: input.vehicleNumber?.trim().toUpperCase() || bond.vehicleNumber || null,
        notes: input.notes?.trim() || null,
        allocatedBy: actor?.id ?? null,
      })
      .returning();

    let receipt: { id: number; receiptNumber: string } | null = null;
    if (totalCharges > 0) {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.bondId, bond.id)).limit(1);
      if (inv && inv.status !== "cancelled") {
        await addInvoiceCharge(tx, {
          invoiceId: inv.id,
          description: `Shed repacking slot (${allocationNumber}) — ${packetCount} packets × ₹${chargePerPacket.toFixed(2)}`,
          category: "repacking",
          quantity: packetCount,
          rate: chargePerPacket,
          amount: totalCharges,
          sourceType: "shed_allocation",
          sourceId: alloc.id,
          actor,
        });
        if (input.markPaid) {
          const payRes = await recordPaymentTx(tx, actor, {
            farmerId: farmer.id,
            bondId: bond.id,
            invoiceId: inv.id,
            amount: totalCharges,
            method: input.paymentMethod ?? "upi",
            reference: input.upiTxnRef?.trim() || allocationNumber,
            notes: `Shed repacking payment (${allocationNumber})`,
          });
          receipt = { id: payRes.receipt.id, receiptNumber: payRes.receipt.receiptNumber };
        }
      }
    }
    if (!receipt) {
      const createdReceipt = await createReceipt(tx, {
        type: "other_payment",
        farmerId: farmer.id,
        bondId: bond.id,
        amount: totalCharges,
        paymentMethod: input.paymentMethod ?? "upi",
        description: `Shed allocation ${allocationNumber} — Shed ${shed.code} (${packetCount} packets) for Bond ${bond.bondNumber}`,
        actor,
        metadata: { shedAllocationId: alloc.id, allocationNumber, shedCode: shed.code },
      });
      receipt = { id: createdReceipt.id, receiptNumber: createdReceipt.receiptNumber };
    }

    await logAudit(
      tx,
      actor,
      "create",
      "shed_allocations",
      alloc.id,
      `Allocated Shed ${shed.code} (${packetCount} pkts) for bond ${bond.bondNumber} (${allocationNumber})`,
    );
    await notify(tx, {
      title: "Shed slot reserved for repacking",
      message: `${farmer.fullName} allocated ${packetCount} packets in Shed ${shed.code} for bond ${bond.bondNumber}.`,
      type: "info",
      link: "/sheds",
    });

    const settings = await getSettings(tx);
    const upiUri = buildUpiUri({
      upiId: settings.upiId,
      payeeName: settings.companyName,
      amount: totalCharges,
      note: `${allocationNumber} ${bond.bondNumber}`,
    });

    return { allocation: alloc, receipt, upiUri, availableAfter: available - packetCount };
  });
}

export async function markShedAllocationPaid(
  db: DB,
  actor: Actor | null,
  id: number,
  input: { paymentMethod?: string; upiTxnRef?: string | null },
) {
  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [alloc] = await tx.select().from(shedAllocations).where(eq(shedAllocations.id, id)).for("update");
    if (!alloc) throw new AppError(404, "Shed allocation not found");
    if (alloc.status === "cancelled") throw new AppError(409, "Allocation is cancelled");
    if (alloc.paymentStatus === "paid") throw new AppError(409, "Allocation charges are already paid");

    const [updated] = await tx
      .update(shedAllocations)
      .set({
        paymentStatus: "paid",
        paymentMethod: input.paymentMethod ?? alloc.paymentMethod,
        upiTxnRef: input.upiTxnRef?.trim() || alloc.upiTxnRef,
        updatedAt: new Date(),
      })
      .where(eq(shedAllocations.id, id))
      .returning();

    if (Number(alloc.totalCharges) > 0) {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.bondId, alloc.bondId)).limit(1);
      if (inv && inv.status !== "cancelled" && Number(inv.balanceAmount) >= Number(alloc.totalCharges) - 0.01) {
        await recordPaymentTx(tx, actor, {
          farmerId: alloc.farmerId,
          bondId: alloc.bondId,
          invoiceId: inv.id,
          amount: Number(alloc.totalCharges),
          method: input.paymentMethod ?? alloc.paymentMethod,
          reference: input.upiTxnRef?.trim() || alloc.allocationNumber,
          notes: `Shed repacking payment (${alloc.allocationNumber})`,
        });
      }
    }

    await logAudit(tx, actor, "payment", "shed_allocations", id, `Marked ${alloc.allocationNumber} as paid`);
    return updated;
  });
}

export async function completeRepackAndGenerateGatePass(
  db: DB,
  actor: Actor | null,
  id: number,
  input: {
    vehicleNumber: string;
    driverName?: string | null;
    driverMobile?: string | null;
    vendorName?: string | null;
    packetCount?: number;
    billAmount?: number;
    paymentStatus?: "pending" | "paid";
    securityStaff?: string | null;
    remarks?: string | null;
  },
) {
  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [alloc] = await tx.select().from(shedAllocations).where(eq(shedAllocations.id, id)).for("update");
    if (!alloc) throw new AppError(404, "Shed allocation not found");
    if (alloc.status === "completed") throw new AppError(409, "Repacking is already completed and gate pass generated");
    if (alloc.status === "cancelled") throw new AppError(409, "Cannot complete a cancelled allocation");

    const [bond] = await tx.select().from(bonds).where(eq(bonds.id, alloc.bondId)).limit(1);
    const [farmer] = await tx.select().from(farmers).where(eq(farmers.id, alloc.farmerId)).limit(1);

    const reg = input.vehicleNumber.trim().toUpperCase();
    let [truck] = await tx.select().from(trucks).where(eq(trucks.registrationNumber, reg)).limit(1);
    if (!truck) {
      [truck] = await tx
        .insert(trucks)
        .values({
          registrationNumber: reg,
          vehicleType: "Truck",
          ownerMobile: input.driverMobile || null,
        })
        .returning();
    }

    const packetCount = input.packetCount ?? alloc.packetCount;
    const billAmount = round2(input.billAmount ?? Number(alloc.totalCharges));
    const paymentStatus = input.paymentStatus ?? (alloc.paymentStatus as "pending" | "paid");
    const vendorName = input.vendorName?.trim() || alloc.vendorName || farmer?.fullName || null;

    const fy = fyCode(toDateStr());
    const gateNumber = await nextNumber(tx, `gate:${fy}`, `GATE-${fy}`, 5);
    const [gateEntry] = await tx
      .insert(gateEntries)
      .values({
        gateNumber,
        truckId: truck.id,
        vehicleNumber: reg,
        driverName: input.driverName?.trim() || null,
        driverMobile: input.driverMobile?.trim() || null,
        purpose: "delivery",
        farmerId: alloc.farmerId,
        vendorName,
        bondId: alloc.bondId,
        packetCount,
        billAmount,
        paymentStatus,
        securityStaff: input.securityStaff?.trim() || actor?.name || "Gate Desk",
        entryAt: new Date(),
        status: "inside",
        verificationStatus: "pending",
        remarks: input.remarks?.trim() || `Repacked delivery from ${alloc.allocationNumber} (${bond?.bondNumber ?? ""})`,
        createdBy: actor?.id ?? null,
      })
      .returning();

    const [updatedAlloc] = await tx
      .update(shedAllocations)
      .set({
        status: "completed",
        gateEntryId: gateEntry.id,
        vehicleNumber: reg,
        vendorName,
        repackedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(shedAllocations.id, id))
      .returning();

    await logAudit(
      tx,
      actor,
      "complete",
      "shed_allocations",
      id,
      `Completed repacking ${alloc.allocationNumber} and generated gate pass ${gateNumber} for truck ${reg}`,
    );
    await notify(tx, {
      title: "Repacking complete — Gate pass ready",
      message: `Gate pass ${gateNumber} generated for ${reg} (${packetCount} packets, ${vendorName ?? "Farmer"}).`,
      type: "success",
      link: "/gate-verify",
    });

    return { allocation: updatedAlloc, gateEntry };
  });
}

export async function cancelShedAllocation(db: DB, actor: Actor | null, id: number) {
  const [alloc] = await db.select().from(shedAllocations).where(eq(shedAllocations.id, id)).for("update");
  if (!alloc) throw new AppError(404, "Shed allocation not found");
  if (alloc.status === "completed") throw new AppError(409, "Cannot cancel a completed allocation");
  if (alloc.status === "cancelled") throw new AppError(409, "Allocation is already cancelled");
  const [updated] = await db
    .update(shedAllocations)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(eq(shedAllocations.id, id))
    .returning();
  await logAudit(db, actor, "cancel", "shed_allocations", id, `Cancelled shed allocation ${alloc.allocationNumber}`);
  return updated;
}
