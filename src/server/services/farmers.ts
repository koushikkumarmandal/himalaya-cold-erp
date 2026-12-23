import { eq } from "drizzle-orm";
import type { DB } from "@/db";
import { farmers } from "@/db/schema";
import { AppError } from "@/server/errors";
import { logAudit, nextNumber, notify, type Actor } from "./core";

export type FarmerInput = {
  fullName: string;
  fatherName?: string | null;
  mobile: string;
  altMobile?: string | null;
  village?: string | null;
  postOffice?: string | null;
  policeStation?: string | null;
  district?: string | null;
  state?: string | null;
  pinCode?: string | null;
  address?: string | null;
  photoUrl?: string | null;
  idDocumentUrl?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  ifscCode?: string | null;
  branchName?: string | null;
  upiId?: string | null;
};

export async function createFarmer(db: DB, actor: Actor | null, input: FarmerInput) {
  const mobile = input.mobile.replace(/\s+/g, "");
  if (!/^[6-9]\d{9}$/.test(mobile)) throw new AppError(400, "Enter a valid 10-digit Indian mobile number");
  const dup = await db.select({ id: farmers.id }).from(farmers).where(eq(farmers.mobile, mobile)).limit(1);
  if (dup.length) throw new AppError(409, "A farmer with this mobile number already exists. Search before registering.");
  return db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as DB;
    const farmerCode = await nextNumber(tx, "farmer", "FMR", 4);
    const [farmer] = await tx
      .insert(farmers)
      .values({
        farmerCode,
        fullName: input.fullName.trim(),
        fatherName: input.fatherName ?? null,
        mobile,
        altMobile: input.altMobile ?? null,
        village: input.village ?? null,
        postOffice: input.postOffice ?? null,
        policeStation: input.policeStation ?? null,
        district: input.district ?? null,
        state: input.state ?? "Uttar Pradesh",
        pinCode: input.pinCode ?? null,
        address: input.address ?? null,
        photoUrl: input.photoUrl ?? null,
        idDocumentUrl: input.idDocumentUrl ?? null,
        bankName: input.bankName ?? null,
        accountNumber: input.accountNumber ?? null,
        ifscCode: input.ifscCode ?? null,
        branchName: input.branchName ?? null,
        upiId: input.upiId ?? null,
        createdBy: actor?.id ?? null,
      })
      .returning();
    await logAudit(tx, actor, "create", "farmers", farmer.id, `Registered farmer ${farmer.farmerCode} — ${farmer.fullName}`);
    await notify(tx, {
      title: "New farmer registered",
      message: `${farmer.fullName} (${farmer.farmerCode}) was added from ${farmer.village ?? "—"}, ${farmer.district ?? "—"}.`,
      type: "info",
      link: `/farmers/${farmer.id}`,
    });
    return farmer;
  });
}

export async function updateFarmer(db: DB, actor: Actor | null, id: number, input: Partial<FarmerInput> & { isActive?: boolean }) {
  const [existing] = await db.select().from(farmers).where(eq(farmers.id, id)).limit(1);
  if (!existing) throw new AppError(404, "Farmer not found");
  if (input.mobile) {
    const mobile = input.mobile.replace(/\s+/g, "");
    if (!/^[6-9]\d{9}$/.test(mobile)) throw new AppError(400, "Enter a valid 10-digit Indian mobile number");
    input.mobile = mobile;
  }
  const { id: _id, farmerCode: _code, createdAt: _c, updatedAt: _u, createdBy: _cb, ...safe } = input as Record<string, unknown>;
  void _id;
  void _code;
  void _c;
  void _u;
  void _cb;
  const [updated] = await db
    .update(farmers)
    .set({ ...(safe as Partial<typeof farmers.$inferInsert>), updatedAt: new Date() })
    .where(eq(farmers.id, id))
    .returning();
  await logAudit(db, actor, "update", "farmers", id, `Updated farmer ${updated.farmerCode}`);
  return updated;
}

export function unusedFarmersRef() {
  return { AppError };
}
