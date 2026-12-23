import ExcelJS from "exceljs";
import type { ReportResult, ReportRow } from "@/server/queries/reports";
import { formatDate, formatDateTime, num } from "@/lib/dates";

function cellValue(value: unknown, format: string | undefined): string | number | null {
  if (value === null || value === undefined) return null;
  if (format === "currency" || format === "number" || format === "kg" || format === "percent") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  if (format === "date") return formatDate(value as string);
  if (format === "datetime") return formatDateTime(value as string);
  return typeof value === "boolean" ? String(value) : typeof value === "number" ? value : String(value);
}

function numFmt(format: string | undefined): string | undefined {
  if (format === "currency") return '"₹"#,##0.00';
  if (format === "number") return "#,##0";
  if (format === "kg") return '#,##0.00" kg"';
  if (format === "percent") return '0.0"%"';
  return undefined;
}

export async function buildReportWorkbook(result: ReportResult): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Himalaya Cold Storage ERP";
  wb.created = new Date();
  const sheetName = result.title.replace(/[\\/*?:[\]]/g, "").slice(0, 31) || "Report";
  const ws = wb.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 6 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });

  const colCount = Math.max(result.columns.length, 1);
  ws.mergeCells(1, 1, 1, colCount);
  ws.getCell(1, 1).value = "HIMALAYA COLD STORAGE";
  ws.getCell(1, 1).font = { bold: true, size: 10, color: { argb: "FF1B3DA8" } };
  ws.mergeCells(2, 1, 2, colCount);
  ws.getCell(2, 1).value = result.title;
  ws.getCell(2, 1).font = { bold: true, size: 16, color: { argb: "FF0F172A" } };
  ws.getRow(2).height = 24;
  ws.mergeCells(3, 1, 3, colCount);
  const from = result.filters.from ? formatDate(result.filters.from) : "All dates";
  const to = result.filters.to ? formatDate(result.filters.to) : "All dates";
  ws.getCell(3, 1).value = `${result.description}   |   Period: ${from} to ${to}   |   Generated: ${formatDateTime(result.generatedAt)}${result.truncated ? "   |   Limited to first 5000 rows — apply filters for a narrower report" : ""}`;
  ws.getCell(3, 1).font = { size: 9, color: { argb: "FF475569" } };
  ws.getRow(3).height = 18;
  ws.getRow(4).height = 6;

  const headerRow = ws.getRow(6);
  result.columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col.label;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B3DA8" } };
    cell.alignment = { vertical: "middle", horizontal: col.align === "right" ? "right" : "left", wrapText: true };
    cell.border = { bottom: { style: "thin", color: { argb: "FF1B3DA8" } } };
    ws.getColumn(idx + 1).width = Math.max(12, Math.min(34, col.label.length + 5, col.format === "currency" || col.format === "kg" ? 18 : 28));
  });
  headerRow.height = 24;
  headerRow.commit();

  result.rows.forEach((row: ReportRow, rIdx) => {
    const excelRow = ws.getRow(7 + rIdx);
    result.columns.forEach((col, cIdx) => {
      const cell = excelRow.getCell(cIdx + 1);
      cell.value = cellValue(row[col.key], col.format);
      cell.numFmt = numFmt(col.format) ?? "";
      cell.font = { size: 9.5, color: { argb: "FF1E293B" } };
      cell.alignment = { vertical: "top", horizontal: col.align === "right" ? "right" : "left", wrapText: col.format === "text" || !col.format };
      if (rIdx % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F7FB" } };
      cell.border = { bottom: { style: "hair", color: { argb: "FFE2E8F0" } } };
    });
  });

  let cursor = 7 + result.rows.length + 1;
  ws.mergeCells(cursor, 1, cursor, colCount);
  ws.getCell(cursor, 1).value = "SUMMARY";
  ws.getCell(cursor, 1).font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
  cursor += 1;

  for (const s of result.summary) {
    ws.mergeCells(cursor, 1, cursor, Math.max(1, colCount - 2));
    ws.getCell(cursor, 1).value = s.label;
    ws.getCell(cursor, 1).font = { bold: true, size: 9.5, color: { argb: "FF475569" } };
    ws.getCell(cursor, 1).alignment = { horizontal: "right" };
    const valueCell = ws.getCell(cursor, colCount);
    if (s.format === "currency" || s.format === "number" || s.format === "kg" || s.format === "percent") {
      valueCell.value = Number(s.value);
      valueCell.numFmt = numFmt(s.format) ?? "";
    } else {
      valueCell.value = String(s.value);
    }
    valueCell.font = { bold: true, size: 10, color: { argb: "FF0F172A" } };
    valueCell.alignment = { horizontal: "right" };
    cursor += 1;
  }

  ws.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6, column: colCount } };
  ws.headerFooter.oddFooter = "&L HIMALAYA COLD STORAGE · " + result.title + "&R Page &P of &N";

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

void num;
