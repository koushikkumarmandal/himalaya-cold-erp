import crypto from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import {
  bonds,
  gatepassBonds,
  gatepasses,
  gatepassVerifications,
  shedAllocations,
  sheds,
  users,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import { fyCode, logAudit, nextNumber, notify, round2, toDateStr, type Actor } from "./core";

export function hashQrToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken.trim()).digest("hex");
}

export function generateQrToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export type CreateGatepassInput = {
  truckNumber: string;
  driverName?: string | null;
  driverMobile?: string | null;
  loadingDate: string;
  loadingTime?: string | null;
  totalCharges?: number;
  paymentStatus?: "paid" | "partial" | "unpaid";
  remarks?: string | null;
  items: Array<{
    bondId: number;
    shedAllocationId: number;
    packetQuantity: number;
  }>;
};

/**
 * Create a multi-bond gatepass with an unpredictable one-time QR token.
 * Does NOT deduct shed inventory until Gatekeeper approves exit.
 */
export async function createGatepass(db: DB, actor: Actor | null, input: CreateGatepassInput) {
  const truckNumber = input.truckNumber.trim().toUpperCase();
  if (truckNumber.length < 4) throw new AppError(400, "Valid truck number is required");
  if (!input.items.length) throw new AppError(400, "Select at least one bond allocation to dispatch");

  // Merge duplicate allocation rows if any
  const merged = new Map<number, { bondId: number; shedAllocationId: number; packetQuantity: number }>();
  for (const item of input.items) {
    const qty = Math.floor(Number(item.packetQuantity));
    if (!Number.isFinite(qty) || qty <= 0) throw new AppError(400, "Packet quantity must be greater than zero");
    const prev = merged.get(item.shedAllocationId);
    if (prev) {
      if (prev.bondId !== item.bondId) throw new AppError(400, "Mismatched bond for shed allocation");
      prev.packetQuantity += qty;
    } else {
      merged.set(item.shedAllocationId, { bondId: item.bondId, shedAllocationId: item.shedAllocationId, packetQuantity: qty });
    }
  }
  const items = [...merged.values()];

  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    let totalPackets = 0;

    for (const item of items) {
      const [alloc] = await tx
        .select()
        .from(shedAllocations)
        .where(eq(shedAllocations.id, item.shedAllocationId))
        .for("update");
      if (!alloc) throw new AppError(404, `Shed allocation #${item.shedAllocationId} not found`);
      if (alloc.bondId !== item.bondId) throw new AppError(400, "Allocation does not belong to the selected bond");
      if (alloc.status !== "active" && alloc.status !== "reserved") {
        throw new AppError(409, `Allocation ${alloc.allocationNumber} is ${alloc.status} and cannot be dispatched`);
      }

      const [pendingRow] = await tx
        .select({ reserved: sql<number>`coalesce(sum(${gatepassBonds.packetQuantity}), 0)::int` })
        .from(gatepassBonds)
        .innerJoin(gatepasses, eq(gatepassBonds.gatepassId, gatepasses.id))
        .where(and(eq(gatepassBonds.shedAllocationId, alloc.id), inArray(gatepasses.status, ["draft", "pending_verification"])));

      const availableForGatepass = Math.max(0, Number(alloc.remainingPackets) - Number(pendingRow?.reserved ?? 0));
      if (item.packetQuantity > availableForGatepass) {
        throw new AppError(
          409,
          `Only ${availableForGatepass} packets available on allocation ${alloc.allocationNumber} (requested ${item.packetQuantity}).`,
        );
      }
      totalPackets += item.packetQuantity;
    }

    const fy = fyCode(input.loadingDate || toDateStr());
    const gatepassNumber = await nextNumber(tx, `gatepass:${fy}`, `GP-${fy}`, 5);
    const receiptNumber = await nextNumber(tx, `gp_rcp:${fy}`, `GP-RCP-${fy}`, 5);
    const rawToken = generateQrToken();
    const qrTokenHash = hashQrToken(rawToken);
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

    const [gp] = await tx
      .insert(gatepasses)
      .values({
        gatepassNumber,
        receiptNumber,
        truckNumber,
        driverName: input.driverName?.trim() || null,
        driverMobile: input.driverMobile?.trim() || null,
        loadingDate: input.loadingDate || toDateStr(),
        loadingTime: input.loadingTime?.trim() || new Date().toTimeString().slice(0, 5),
        totalPackets,
        totalCharges: round2(Number(input.totalCharges ?? 0)),
        paymentStatus: input.paymentStatus ?? "paid",
        remarks: input.remarks?.trim() || null,
        status: "pending_verification",
        qrTokenHash,
        expiresAt,
        createdBy: actor?.id ?? null,
      })
      .returning();

    await tx.insert(gatepassBonds).values(
      items.map((i) => ({
        gatepassId: gp.id,
        bondId: i.bondId,
        shedAllocationId: i.shedAllocationId,
        packetQuantity: i.packetQuantity,
      })),
    );

    await logAudit(
      tx,
      actor,
      "create",
      "gatepasses",
      gp.id,
      `Generated gatepass ${gatepassNumber} for truck ${truckNumber} (${totalPackets} packets across ${items.length} bond(s))`,
      { items, receiptNumber },
    );
    await notify(tx, {
      title: "New gatepass pending verification",
      message: `Gatepass ${gatepassNumber} (${truckNumber}, ${totalPackets} pkts) is awaiting gatekeeper QR verification.`,
      type: "info",
      link: "/gate-verify",
    });

    return {
      gatepass: gp,
      qrToken: rawToken,
      qrPayload: `COLDERP|GP|${rawToken}`,
    };
  });
}

export async function getGatepassDetail(db: DB, gatepassId: number) {
  const [gp] = await db.select().from(gatepasses).where(eq(gatepasses.id, gatepassId)).limit(1);
  if (!gp) throw new AppError(404, "Gatepass not found");

  const [creator] = gp.createdBy
    ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, gp.createdBy)).limit(1)
    : [null];

  const items = await db
    .select({
      id: gatepassBonds.id,
      bondId: gatepassBonds.bondId,
      shedAllocationId: gatepassBonds.shedAllocationId,
      packetQuantity: gatepassBonds.packetQuantity,
      bondNumber: bonds.bondNumber,
      farmerName: bonds.farmerName,
      variety: bonds.variety,
      shedCode: sheds.code,
      shedName: sheds.name,
      allocationNumber: shedAllocations.allocationNumber,
      remainingPackets: shedAllocations.remainingPackets,
    })
    .from(gatepassBonds)
    .innerJoin(bonds, eq(gatepassBonds.bondId, bonds.id))
    .innerJoin(shedAllocations, eq(gatepassBonds.shedAllocationId, shedAllocations.id))
    .innerJoin(sheds, eq(shedAllocations.shedId, sheds.id))
    .where(eq(gatepassBonds.gatepassId, gatepassId));

  const verifications = await db
    .select({
      id: gatepassVerifications.id,
      verificationStatus: gatepassVerifications.verificationStatus,
      rejectionReason: gatepassVerifications.rejectionReason,
      scannedAt: gatepassVerifications.scannedAt,
      approvedAt: gatepassVerifications.approvedAt,
      gatekeeperName: users.name,
    })
    .from(gatepassVerifications)
    .leftJoin(users, eq(gatepassVerifications.gatekeeperId, users.id))
    .where(eq(gatepassVerifications.gatepassId, gatepassId))
    .orderBy(desc(gatepassVerifications.id));

  return { gatepass: gp, creator, items, verifications };
}

export async function lookupGatepassByCode(db: DB, actor: Actor | null, rawCode: string) {
  const trimmed = rawCode.trim();
  if (!trimmed) throw new AppError(400, "Scan a gatepass QR code or enter a gatepass number");

  let gpId: number | null = null;
  const tokenMatch = trimmed.match(/(?:COLDERP\|GP\|)?([a-f0-9]{48})/i);
  if (tokenMatch) {
    const hash = hashQrToken(tokenMatch[1]);
    const [found] = await db.select({ id: gatepasses.id }).from(gatepasses).where(eq(gatepasses.qrTokenHash, hash)).limit(1);
    gpId = found?.id ?? null;
  } else {
    const cleaned = trimmed.toUpperCase();
    const numId = /^\d+$/.test(cleaned) ? Number(cleaned) : 0;
    const [found] = await db
      .select({ id: gatepasses.id })
      .from(gatepasses)
      .where(numId ? eq(gatepasses.id, numId) : eq(gatepasses.gatepassNumber, cleaned))
      .limit(1);
    gpId = found?.id ?? null;
  }

  if (!gpId) throw new AppError(404, "Invalid or unknown gatepass QR code / number");

  await db.insert(gatepassVerifications).values({
    gatepassId: gpId,
    gatekeeperId: actor?.id ?? null,
    verificationStatus: "scanned",
    scannedAt: new Date(),
  });
  await logAudit(db, actor, "scan", "gatepasses", gpId, `Gatekeeper scanned gatepass #${gpId}`);

  return getGatepassDetail(db, gpId);
}

export async function approveGatepassExit(db: DB, actor: Actor | null, gatepassId: number) {
  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [gp] = await tx.select().from(gatepasses).where(eq(gatepasses.id, gatepassId)).for("update");
    if (!gp) throw new AppError(404, "Gatepass not found");
    if (gp.status === "exit_approved") throw new AppError(409, "This QR code has already been used — exit was already approved.");
    if (gp.status === "rejected") throw new AppError(409, "This gatepass was rejected and cannot authorize exit.");
    if (gp.status === "cancelled") throw new AppError(409, "This gatepass is cancelled and cannot authorize exit.");
    if (gp.status === "expired" || (gp.expiresAt && new Date(gp.expiresAt) < new Date())) {
      await tx.update(gatepasses).set({ status: "expired", updatedAt: new Date() }).where(eq(gatepasses.id, gp.id));
      throw new AppError(409, "This gatepass QR code has expired.");
    }

    const gpItems = await tx.select().from(gatepassBonds).where(eq(gatepassBonds.gatepassId, gp.id));
    if (!gpItems.length) throw new AppError(400, "Gatepass has no bond items");

    for (const item of gpItems) {
      const [alloc] = await tx
        .select()
        .from(shedAllocations)
        .where(eq(shedAllocations.id, item.shedAllocationId))
        .for("update");
      if (!alloc) throw new AppError(404, "Shed allocation not found");
      if (Number(alloc.remainingPackets) < item.packetQuantity) {
        throw new AppError(
          409,
          `Insufficient shed stock on allocation ${alloc.allocationNumber}: remaining ${alloc.remainingPackets}, required ${item.packetQuantity}.`,
        );
      }

      const newRemaining = Number(alloc.remainingPackets) - item.packetQuantity;
      await tx
        .update(shedAllocations)
        .set({
          remainingPackets: newRemaining,
          status: newRemaining === 0 ? "depleted" : "active",
          updatedAt: new Date(),
        })
        .where(eq(shedAllocations.id, alloc.id));

      const [bond] = await tx.select().from(bonds).where(eq(bonds.id, item.bondId)).for("update");
      if (bond) {
        const newDispatched = Number(bond.dispatchedPackets) + item.packetQuantity;
        const newStatus =
          newDispatched >= Number(bond.claimedPackets) && Number(bond.claimedPackets) >= Number(bond.packetCount)
            ? "fully_released"
            : newDispatched > 0
              ? "partially_released"
              : bond.status;
        await tx
          .update(bonds)
          .set({
            dispatchedPackets: newDispatched,
            releasedPackets: newDispatched,
            remainingPackets: Math.max(0, Number(bond.claimedPackets) - newDispatched),
            status: newStatus,
            updatedAt: new Date(),
          })
          .where(eq(bonds.id, bond.id));
      }
    }

    const now = new Date();
    await tx.update(gatepasses).set({ status: "exit_approved", updatedAt: now }).where(eq(gatepasses.id, gp.id));
    await tx.insert(gatepassVerifications).values({
      gatepassId: gp.id,
      gatekeeperId: actor?.id ?? null,
      verificationStatus: "approved",
      scannedAt: now,
      approvedAt: now,
    });

    await logAudit(
      tx,
      actor,
      "approve_exit",
      "gatepasses",
      gp.id,
      `Gatekeeper approved exit for ${gp.gatepassNumber} (Truck ${gp.truckNumber}, ${gp.totalPackets} packets)`,
    );
    await notify(tx, {
      title: "Truck exit approved",
      message: `Gatepass ${gp.gatepassNumber} (${gp.truckNumber}, ${gp.totalPackets} pkts) approved by ${actor?.name ?? "Gatekeeper"}.`,
      type: "success",
      link: "/gate",
    });

    return getGatepassDetail(tx, gp.id);
  });
}

export async function rejectGatepassExit(db: DB, actor: Actor | null, gatepassId: number, reason: string) {
  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const [gp] = await tx.select().from(gatepasses).where(eq(gatepasses.id, gatepassId)).for("update");
    if (!gp) throw new AppError(404, "Gatepass not found");
    if (gp.status !== "pending_verification" && gp.status !== "draft") {
      throw new AppError(409, `Gatepass is already ${gp.status} and cannot be rejected.`);
    }

    const now = new Date();
    await tx.update(gatepasses).set({ status: "rejected", updatedAt: now }).where(eq(gatepasses.id, gp.id));
    await tx.insert(gatepassVerifications).values({
      gatepassId: gp.id,
      gatekeeperId: actor?.id ?? null,
      verificationStatus: "rejected",
      rejectionReason: reason.trim(),
      scannedAt: now,
    });

    await logAudit(
      tx,
      actor,
      "reject_exit",
      "gatepasses",
      gp.id,
      `Gatekeeper rejected ${gp.gatepassNumber} (${gp.truckNumber}): ${reason.trim()}`,
    );
    await notify(tx, {
      title: "Gatepass exit rejected",
      message: `Gatepass ${gp.gatepassNumber} (${gp.truckNumber}) was rejected: ${reason.trim()}`,
      type: "warning",
      link: "/gate",
    });

    return getGatepassDetail(tx, gp.id);
  });
}

export async function cancelGatepass(db: DB, actor: Actor | null, gatepassId: number) {
  const [gp] = await db.select().from(gatepasses).where(eq(gatepasses.id, gatepassId)).for("update");
  if (!gp) throw new AppError(404, "Gatepass not found");
  if (gp.status !== "draft" && gp.status !== "pending_verification") {
    throw new AppError(409, `Cannot cancel a gatepass that is ${gp.status}`);
  }
  const [updated] = await db
    .update(gatepasses)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(eq(gatepasses.id, gatepassId))
    .returning();
  await logAudit(db, actor, "cancel", "gatepasses", gatepassId, `Cancelled gatepass ${gp.gatepassNumber}`);
  return updated;
}
