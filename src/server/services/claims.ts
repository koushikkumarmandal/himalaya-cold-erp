import { and, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import {
  bondClaims,
  bonds,
  farmers,
  packets,
  payments,
  shedAllocations,
  sheds,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import { IN_STOCK } from "./inventory";
import {
  addLedger,
  createReceipt,
  fyCode,
  logAudit,
  nextNumber,
  notify,
  recordIncome,
  round2,
  toDateStr,
  type Actor,
} from "./core";

export type CreateClaimInput = {
  bondId: number;
  shedId: number;
  claimedPackets: number;
  storageRate: number;
  paidAmount?: number;
  paymentMethod?: "cash" | "upi" | "bank_transfer" | "cheque" | "other";
  transactionReference?: string | null;
  notes?: string | null;
};

/**
 * Process a bond claim inside a single database transaction:
 * 1. Validates unclaimed bond packets & available shed capacity (with row locks).
 * 2. Calculates total storage charges and validates payment amount.
 * 3. Creates the claim record, allocates packets to the shed, updates bond totals,
 *    records any payment/income, and issues a claim receipt.
 */
export async function createBondClaim(db: DB, actor: Actor | null, input: CreateClaimInput) {
  const claimedPackets = Math.floor(Number(input.claimedPackets));
  const storageRate = round2(Number(input.storageRate));
  const paidAmount = round2(Number(input.paidAmount ?? 0));

  if (!Number.isFinite(claimedPackets) || claimedPackets <= 0) {
    throw new AppError(400, "Claimed packet quantity must be a positive whole number");
  }
  if (!Number.isFinite(storageRate) || storageRate < 0) {
    throw new AppError(400, "Storage rate cannot be negative");
  }
  if (!Number.isFinite(paidAmount) || paidAmount < 0) {
    throw new AppError(400, "Paid amount cannot be negative");
  }

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [bond] = await tx.select().from(bonds).where(eq(bonds.id, input.bondId)).for("update");
    if (!bond) throw new AppError(404, "Bond not found");
    if (bond.status === "cancelled") throw new AppError(409, "Cannot claim a cancelled bond");

    const unclaimed = Number(bond.packetCount) - Number(bond.claimedPackets);
    if (claimedPackets > unclaimed) {
      throw new AppError(400, `Cannot claim ${claimedPackets} packets. Only ${unclaimed} unclaimed packets remain on ${bond.bondNumber}.`);
    }

    const [shed] = await tx.select().from(sheds).where(eq(sheds.id, input.shedId)).for("update");
    if (!shed || !shed.isActive) throw new AppError(400, "Selected shed is not active or does not exist");

    const [legacyOcc] = await tx
      .select({ c: sql<number>`count(*)::int` })
      .from(packets)
      .where(and(eq(packets.shedId, shed.id), inArray(packets.status, IN_STOCK)));

    const [allocOcc] = await tx
      .select({ c: sql<number>`coalesce(sum(${shedAllocations.remainingPackets}), 0)::int` })
      .from(shedAllocations)
      .where(and(eq(shedAllocations.shedId, shed.id), inArray(shedAllocations.status, ["active", "reserved"])));

    const occupied = Number(legacyOcc?.c ?? 0) + Number(allocOcc?.c ?? 0);
    const available = Math.max(0, Number(shed.capacityPackets) - occupied);
    if (claimedPackets > available) {
      throw new AppError(409, `Shed ${shed.code} (${shed.name}) only has ${available} packets of available capacity.`);
    }

    const totalAmount = round2(claimedPackets * storageRate);
    if (paidAmount > totalAmount + 0.01) {
      throw new AppError(400, `Paid amount (₹${paidAmount.toFixed(2)}) cannot exceed total charge (₹${totalAmount.toFixed(2)}).`);
    }
    const clampedPaid = round2(Math.min(paidAmount, totalAmount));
    const paymentStatus: "paid" | "partial" | "unpaid" =
      totalAmount <= 0 || clampedPaid >= totalAmount - 0.01
        ? "paid"
        : clampedPaid > 0.01
          ? "partial"
          : "unpaid";

    const [farmer] = await tx.select().from(farmers).where(eq(farmers.id, bond.farmerId)).limit(1);
    const farmerName = bond.farmerName || farmer?.fullName || "Farmer";
    const fy = fyCode(toDateStr());
    const claimNumber = await nextNumber(tx, `claim:${fy}`, `CLM-${fy}`, 4);
    const receiptNumber = await nextNumber(tx, `claim_rcp:${fy}`, `CLM-RCP-${fy}`, 4);
    const allocationNumber = await nextNumber(tx, `shed_alloc:${fy}`, `SHED-${fy}`, 4);

    const [claim] = await tx
      .insert(bondClaims)
      .values({
        claimNumber,
        receiptNumber,
        bondId: bond.id,
        shedId: shed.id,
        farmerName,
        claimedPackets,
        storageRate,
        totalAmount,
        paidAmount: clampedPaid,
        paymentMethod: input.paymentMethod ?? "cash",
        paymentStatus,
        transactionReference: input.transactionReference?.trim() || null,
        notes: input.notes?.trim() || null,
        createdBy: actor?.id ?? null,
      })
      .returning();

    const newClaimed = Number(bond.claimedPackets) + claimedPackets;
    await tx
      .update(bonds)
      .set({
        claimedPackets: newClaimed,
        status: bond.status === "pending" || bond.status === "draft" ? "active" : bond.status,
        updatedAt: new Date(),
      })
      .where(eq(bonds.id, bond.id));

    const [allocation] = await tx
      .insert(shedAllocations)
      .values({
        allocationNumber,
        bondId: bond.id,
        claimId: claim.id,
        farmerId: bond.farmerId,
        shedId: shed.id,
        packetCount: claimedPackets,
        allocatedPackets: claimedPackets,
        remainingPackets: claimedPackets,
        chargePerPacket: storageRate,
        totalCharges: totalAmount,
        paymentMethod: input.paymentMethod ?? "cash",
        paymentStatus: paymentStatus === "paid" ? "paid" : "pending",
        upiTxnRef: input.transactionReference?.trim() || null,
        status: "active",
        notes: input.notes?.trim() || `Claim ${claimNumber}`,
        allocatedBy: actor?.id ?? null,
      })
      .returning();

    let paymentRecord: typeof payments.$inferSelect | null = null;
    if (clampedPaid > 0) {
      const paymentNumber = await nextNumber(tx, `payment:${fy}`, `PAY-${fy}`, 5);
      const [pay] = await tx
        .insert(payments)
        .values({
          paymentNumber,
          farmerId: bond.farmerId,
          bondId: bond.id,
          claimId: claim.id,
          amount: clampedPaid,
          method: input.paymentMethod ?? "cash",
          paymentStatus: "paid",
          reference: input.transactionReference?.trim() || claimNumber,
          paymentDate: toDateStr(),
          notes: `Bond claim ${claimNumber} (${claimedPackets} pkts)`,
          createdBy: actor?.id ?? null,
        })
        .returning();
      paymentRecord = pay;

      await recordIncome(tx, actor, {
        category: "potato_storage",
        amount: clampedPaid,
        date: toDateStr(),
        method: input.paymentMethod ?? "cash",
        source: farmerName,
        description: `Claim payment ${paymentNumber} for ${bond.bondNumber} (${claimNumber})`,
        referenceType: "payment",
        referenceId: pay.id,
      });

      await addLedger(tx, {
        farmerId: bond.farmerId,
        bondId: bond.id,
        type: "payment",
        referenceType: "payment",
        referenceId: pay.id,
        description: `Claim ${claimNumber} payment (${paymentNumber})`,
        credit: clampedPaid,
      });
    }

    const receipt = await createReceipt(tx, {
      type: "other_payment",
      farmerId: bond.farmerId,
      bondId: bond.id,
      paymentId: paymentRecord?.id ?? null,
      amount: clampedPaid,
      paymentMethod: input.paymentMethod ?? "cash",
      description: `Bond Claim ${claimNumber} — ${claimedPackets} packets allocated to Shed ${shed.code} (Total ₹${totalAmount.toFixed(2)}, Paid ₹${clampedPaid.toFixed(2)})`,
      actor,
      metadata: {
        claimId: claim.id,
        claimNumber,
        shedCode: shed.code,
        shedName: shed.name,
        claimedPackets,
        storageRate,
        totalAmount,
        paidAmount: clampedPaid,
        paymentStatus,
      },
    });

    await logAudit(
      tx,
      actor,
      "create",
      "bond_claims",
      claim.id,
      `Claimed ${claimedPackets} pkts from ${bond.bondNumber} into Shed ${shed.code} (${claimNumber}, ₹${clampedPaid}/₹${totalAmount})`,
      { bondId: bond.id, shedId: shed.id, allocationId: allocation.id, receiptId: receipt.id },
    );
    await notify(tx, {
      title: "Bond claimed & shed allocated",
      message: `${farmerName} claimed ${claimedPackets} packets (${bond.bondNumber}) into Shed ${shed.code}.`,
      type: "success",
      link: "/claims",
    });

    return { claim, allocation, receipt, payment: paymentRecord };
  });
}

export async function recordClaimPayment(
  db: DB,
  actor: Actor | null,
  claimId: number,
  input: {
    amount: number;
    paymentMethod?: "cash" | "upi" | "bank_transfer" | "cheque" | "other";
    transactionReference?: string | null;
    notes?: string | null;
  },
) {
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError(400, "Payment amount must be greater than zero");
  }

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [claim] = await tx.select().from(bondClaims).where(eq(bondClaims.id, claimId)).for("update");
    if (!claim) throw new AppError(404, "Bond claim not found");
    if (claim.paymentStatus === "cancelled") throw new AppError(409, "Cannot pay a cancelled claim");
    if (claim.paymentStatus === "paid") throw new AppError(409, "This claim is already fully paid");

    const due = round2(Number(claim.totalAmount) - Number(claim.paidAmount));
    if (amount > due + 0.01) {
      throw new AppError(400, `Payment (₹${amount.toFixed(2)}) exceeds outstanding balance (₹${due.toFixed(2)})`);
    }

    const [bond] = await tx.select().from(bonds).where(eq(bonds.id, claim.bondId)).limit(1);
    if (!bond) throw new AppError(404, "Associated bond not found");

    const newPaid = round2(Number(claim.paidAmount) + amount);
    const newStatus: "paid" | "partial" = newPaid >= Number(claim.totalAmount) - 0.01 ? "paid" : "partial";

    const [updatedClaim] = await tx
      .update(bondClaims)
      .set({
        paidAmount: newPaid,
        paymentStatus: newStatus,
        paymentMethod: input.paymentMethod ?? claim.paymentMethod,
        transactionReference: input.transactionReference?.trim() || claim.transactionReference,
        updatedAt: new Date(),
      })
      .where(eq(bondClaims.id, claimId))
      .returning();

    if (newStatus === "paid") {
      await tx
        .update(shedAllocations)
        .set({ paymentStatus: "paid", updatedAt: new Date() })
        .where(eq(shedAllocations.claimId, claimId));
    }

    const fy = fyCode(toDateStr());
    const paymentNumber = await nextNumber(tx, `payment:${fy}`, `PAY-${fy}`, 5);
    const [payment] = await tx
      .insert(payments)
      .values({
        paymentNumber,
        farmerId: bond.farmerId,
        bondId: bond.id,
        claimId: claim.id,
        amount,
        method: input.paymentMethod ?? "cash",
        paymentStatus: "paid",
        reference: input.transactionReference?.trim() || claim.claimNumber,
        paymentDate: toDateStr(),
        notes: input.notes?.trim() || `Balance payment for ${claim.claimNumber}`,
        createdBy: actor?.id ?? null,
      })
      .returning();

    await recordIncome(tx, actor, {
      category: "potato_storage",
      amount,
      date: toDateStr(),
      method: input.paymentMethod ?? "cash",
      source: claim.farmerName,
      description: `Claim payment ${paymentNumber} for ${bond.bondNumber} (${claim.claimNumber})`,
      referenceType: "payment",
      referenceId: payment.id,
    });

    await addLedger(tx, {
      farmerId: bond.farmerId,
      bondId: bond.id,
      type: "payment",
      referenceType: "payment",
      referenceId: payment.id,
      description: `Claim ${claim.claimNumber} payment (${paymentNumber})`,
      credit: amount,
    });

    const receipt = await createReceipt(tx, {
      type: "other_payment",
      farmerId: bond.farmerId,
      bondId: bond.id,
      paymentId: payment.id,
      amount,
      paymentMethod: input.paymentMethod ?? "cash",
      description: `Payment ${paymentNumber} for Claim ${claim.claimNumber} (${bond.bondNumber})`,
      actor,
      metadata: { claimId: claim.id, claimNumber: claim.claimNumber, paymentNumber },
    });

    await logAudit(tx, actor, "payment", "bond_claims", claim.id, `Recorded ₹${amount.toFixed(2)} for ${claim.claimNumber} (${paymentNumber})`);
    return { claim: updatedClaim, payment, receipt };
  });
}
