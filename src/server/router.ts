import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { getDb } from "@/db";
import { AppError } from "@/server/errors";
import QRCode from "qrcode";
import { jsonData, jsonError, requirePerm, requireUser } from "@/server/http";
import type { RouteContext } from "@/server/route-types";
import { MASTER_RESOURCES, handleMaster } from "@/server/routes/master";
import { OPERATIONS_RESOURCES, handleOperations } from "@/server/routes/operations";
import { FINANCE_RESOURCES, handleFinanceRoutes } from "@/server/routes/finance";
import { WORKFORCE_RESOURCES, handleWorkforceRoutes } from "@/server/routes/workforce";
import { handleUpload } from "@/server/routes/upload";
import { getDashboardData } from "@/server/queries/dashboard";
import { handleReportRoutes } from "@/server/routes/reports";
import { handleDocumentRoutes } from "@/server/routes/documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Central REST router for /api/*. Auth.js owns /api/auth/* via its own route.
 * Every handler validates the session and permission on the server.
 */
export async function handleApi(req: NextRequest, path: string[]): Promise<NextResponse> {
  try {
    const db = await getDb();
    const ctx: RouteContext = {
      req,
      db,
      path,
      params: req.nextUrl.searchParams,
      method: req.method.toUpperCase(),
    };
    const resource = path[0] ?? "";

    if (resource === "dashboard") {
      await requirePerm("dashboard.view");
      return jsonData(await getDashboardData(db));
    }
    if (resource === "qr") {
      await requireUser();
      const text = (ctx.params.get("text") ?? "").trim();
      if (!text || text.length > 300) return jsonError("Invalid QR text", 400);
      const png = await QRCode.toBuffer(text, { type: "png", width: 240, margin: 1, errorCorrectionLevel: "M" });
      return new NextResponse(png as unknown as BodyInit, { status: 200, headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" } });
    }
    if (resource === "upload") return await handleUpload(ctx);
    if (resource === "documents") return await handleDocumentRoutes(ctx);
    if (resource === "reports") return await handleReportRoutes(ctx);
    if (MASTER_RESOURCES.has(resource)) return await handleMaster(ctx);
    if (OPERATIONS_RESOURCES.has(resource)) return await handleOperations(ctx);
    if (FINANCE_RESOURCES.has(resource)) return await handleFinanceRoutes(ctx);
    if (WORKFORCE_RESOURCES.has(resource)) return await handleWorkforceRoutes(ctx);
    return jsonError("API route not found", 404);
  } catch (err) {
    if (err instanceof AppError) return jsonError(err.message, err.status);
    if (err instanceof ZodError) {
      return jsonError(err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "), 400);
    }
    console.error("[api] Unhandled error:", err);
    const message = err instanceof Error ? err.message : "Unexpected server error";
    const isProd = process.env.NODE_ENV === "production";
    return jsonError(isProd ? "Unexpected server error" : message, 500);
  }
}
