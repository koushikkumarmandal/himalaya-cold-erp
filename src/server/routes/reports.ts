import { NextResponse } from "next/server";
import { AppError } from "@/server/errors";
import { jsonData, requirePerm } from "@/server/http";
import type { RouteContext } from "@/server/route-types";
import { REPORT_DEFS, runReport, type ReportFilters } from "@/server/queries/reports";
import { buildReportWorkbook } from "@/server/exports/excel";
import { buildReportPdf } from "@/server/exports/pdf";
import { toDateStr } from "@/server/services/core";

function readFilters(ctx: RouteContext): ReportFilters & { type: string; format: string } {
  const { params } = ctx;
  return {
    type: params.get("type") ?? "bond",
    format: params.get("format") ?? "json",
    from: params.get("dateFrom") || undefined,
    to: params.get("dateTo") || undefined,
    seasonId: Number(params.get("seasonId") ?? 0) || undefined,
  };
}

export async function handleReportRoutes(ctx: RouteContext) {
  if (ctx.method !== "GET") throw new AppError(405, "Method not allowed");
  const path = ctx.path;

  if (path[1] === "definitions") {
    await requirePerm("reports.view");
    return jsonData(REPORT_DEFS);
  }

  const filters = readFilters(ctx);

  if (path[1] === "export") {
    await requirePerm("reports.export");
    const result = await runReport(ctx.db, filters.type, filters);
    const stamp = toDateStr();
    if (filters.format === "xlsx") {
      const buffer = await buildReportWorkbook(result);
      return new NextResponse(buffer as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${result.type}-report-${stamp}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }
    if (filters.format === "pdf") {
      const buffer = await buildReportPdf(result);
      return new NextResponse(buffer as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${result.type}-report-${stamp}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }
    throw new AppError(400, "Unsupported export format. Use xlsx or pdf.");
  }

  await requirePerm("reports.view");
  const result = await runReport(ctx.db, filters.type, filters);
  return jsonData(result);
}
