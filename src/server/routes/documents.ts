import { NextResponse } from "next/server";
import { eq, sql } from "drizzle-orm";
import { receipts } from "@/db/schema";
import { AppError } from "@/server/errors";
import { idFrom, requirePerm } from "@/server/http";
import type { RouteContext } from "@/server/route-types";
import { logAudit } from "@/server/services/core";
import { buildBondPdf, buildClaimReceiptPdf, buildGatePassPdf, buildGatepassSlipPdf, buildInvoicePdf, buildReceiptPdf } from "@/server/exports/pdf";

const PERMISSION: Record<string, string> = {
  bond: "bonds.view",
  claim: "bonds.view",
  receipt: "billing.view",
  invoice: "billing.view",
  "gate-pass": "gate.view",
  gatepass: "gate.view",
};

export async function handleDocumentRoutes(ctx: RouteContext) {
  if (ctx.method !== "GET") throw new AppError(405, "Method not allowed");
  const type = ctx.path[1] ?? "";
  const id = idFrom(ctx.path[2], "document");
  const perm = PERMISSION[type];
  if (!perm) throw new AppError(404, "Unknown document type");
  const actor = await requirePerm(perm);
  const formatParam = ctx.params.get("format");
  const format: "a4" | "thermal" = formatParam === "thermal" ? "thermal" : "a4";

  let bytes: Uint8Array;
  let filename = `${type}-${id}.pdf`;
  if (type === "bond") {
    bytes = await buildBondPdf(ctx.db, id);
    filename = `bond-${id}.pdf`;
  } else if (type === "claim") {
    bytes = await buildClaimReceiptPdf(ctx.db, id, format);
    filename = `claim-receipt-${id}-${format}.pdf`;
  } else if (type === "gatepass") {
    const token = ctx.params.get("token");
    bytes = await buildGatepassSlipPdf(ctx.db, id, format, token ? `COLDERP|GP|${token}` : null);
    filename = `gatepass-${id}-${format}.pdf`;
  } else if (type === "receipt") {
    bytes = await buildReceiptPdf(ctx.db, id, format);
    const [r] = await ctx.db
      .update(receipts)
      .set({ printCount: sql`${receipts.printCount} + 1` })
      .where(eq(receipts.id, id))
      .returning({ receiptNumber: receipts.receiptNumber });
    if (!r) throw new AppError(404, "Receipt not found");
    filename = `${r.receiptNumber}-${format}.pdf`;
    await logAudit(ctx.db, actor, "print", "receipts", id, `Generated ${format.toUpperCase()} PDF for receipt ${r.receiptNumber}`);
  } else if (type === "invoice") {
    bytes = await buildInvoicePdf(ctx.db, id);
    filename = `invoice-${id}.pdf`;
  } else {
    bytes = await buildGatePassPdf(ctx.db, id, format);
    filename = `gate-pass-${id}-${format}.pdf`;
  }
  void filename;
  const finalName = type === "bond" ? `bond-${id}.pdf` : type === "invoice" ? `invoice-${id}.pdf` : filename;
  return new NextResponse(bytes as unknown as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${finalName.replace(/[^a-zA-Z0-9._-]/g, "_")}"`,
      "Cache-Control": "no-store",
    },
  });
}
