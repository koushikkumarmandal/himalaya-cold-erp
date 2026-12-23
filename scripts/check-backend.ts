import fs from "node:fs";
import { desc, eq } from "drizzle-orm";
import { getDb } from "../src/db";
import * as s from "../src/db/schema";
import { getDashboardData } from "../src/server/queries/dashboard";
import { REPORT_DEFS, runReport } from "../src/server/queries/reports";
import { buildReportWorkbook } from "../src/server/exports/excel";
import { buildBondPdf, buildGatePassPdf, buildInvoicePdf, buildReceiptPdf, buildReportPdf } from "../src/server/exports/pdf";
import { toDateStr } from "../src/server/services/core";

async function main() {
  const db = await getDb();
  const d = await getDashboardData(db);
  console.log("KPIs:", JSON.stringify(d.kpis));
  console.log("charts:", d.charts.monthlyMovement.map((m) => `${m.label}:${m.loading}/${m.unloading}`).join(" "));
  console.log("sheds:", d.charts.shedOccupancy.map((x) => `${x.code}:${x.occupiedPackets}/${x.capacityPackets}(${x.pct}%)`).join(" "));
  for (const def of REPORT_DEFS) {
    try {
      const r = await runReport(db, def.type, { from: "2025-01-01", to: toDateStr() });
      console.log("report", def.type, "rows", r.rows.length, "summary", r.summary.map((x) => `${x.label}=${x.value}`).slice(0, 3).join(", "));
    } catch (e) {
      console.error("REPORT FAIL", def.type, e);
    }
  }
  const [bond] = await db.select().from(s.bonds).orderBy(desc(s.bonds.id)).limit(1);
  fs.writeFileSync("/tmp/check-bond.pdf", await buildBondPdf(db, bond.id));
  const rcs = await db.select().from(s.receipts).limit(6);
  for (const r of rcs) {
    fs.writeFileSync(`/tmp/check-receipt-${r.id}-a4.pdf`, await buildReceiptPdf(db, r.id, "a4"));
    fs.writeFileSync(`/tmp/check-receipt-${r.id}-thermal.pdf`, await buildReceiptPdf(db, r.id, "thermal"));
  }
  const [inv] = await db.select().from(s.invoices).orderBy(desc(s.invoices.id)).limit(1);
  fs.writeFileSync("/tmp/check-invoice.pdf", await buildInvoicePdf(db, inv.id));
  const [gate] = await db.select().from(s.gateEntries).orderBy(desc(s.gateEntries.id)).limit(1);
  fs.writeFileSync("/tmp/check-gate-a4.pdf", await buildGatePassPdf(db, gate.id, "a4"));
  fs.writeFileSync("/tmp/check-gate-thermal.pdf", await buildGatePassPdf(db, gate.id, "thermal"));
  const rr = await runReport(db, "bond", {});
  fs.writeFileSync("/tmp/check-report.pdf", await buildReportPdf(rr));
  fs.writeFileSync("/tmp/check-report.xlsx", await buildReportWorkbook(rr));
  const rr2 = await runReport(db, "packet_inventory", {});
  console.log("packet inventory pdf start");
  fs.writeFileSync("/tmp/check-report-packets.pdf", await buildReportPdf({ ...rr2, rows: rr2.rows.slice(0, 30) }));
  console.log("OK backend checks complete");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
