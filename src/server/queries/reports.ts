import { and, desc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import type { DB } from "@/db";
import { bonds, farmers, loanTransactions, loans } from "@/db/schema";
import { computeLoanPosition } from "@/server/services/loans";
import { istEndOfDay, istStartOfDay } from "@/lib/dates";
import { round2, toDateStr } from "@/server/services/core";

export type ReportFormat = "text" | "number" | "currency" | "kg" | "date" | "datetime" | "percent";
export type ReportColumn = { key: string; label: string; format?: ReportFormat; align?: "left" | "right" | "center" };
export type ReportRow = Record<string, string | number | boolean | null>;
export type ReportFilters = { from?: string; to?: string; seasonId?: number };
export type ReportResult = {
  type: string;
  title: string;
  description: string;
  generatedAt: string;
  filters: { from: string | null; to: string | null; seasonId: number | null };
  columns: ReportColumn[];
  rows: ReportRow[];
  summary: { label: string; value: number | string; format?: ReportFormat }[];
  truncated?: boolean;
};

export const REPORT_DEFS: { type: string; title: string; description: string; group: string; usesDates: boolean; usesSeason: boolean }[] = [
  { type: "farmer", title: "Farmer-wise report", description: "Farmer registrations, storage activity, billing and dues.", group: "Farmers & Bonds", usesDates: true, usesSeason: true },
  { type: "bond", title: "Bond-wise report", description: "Every potato bond with loaded, released and billed quantities.", group: "Farmers & Bonds", usesDates: true, usesSeason: true },
  { type: "packet_inventory", title: "Packet inventory report", description: "Packet-level stock register with location and status.", group: "Inventory", usesDates: true, usesSeason: true },
  { type: "shed_stock", title: "Shed-wise stock report", description: "Current stock, capacity and occupancy by shed.", group: "Inventory", usesDates: false, usesSeason: true },
  { type: "chamber_occupancy", title: "Chamber occupancy report", description: "Chamber capacity utilisation with remaining space.", group: "Inventory", usesDates: false, usesSeason: true },
  { type: "stock_reconciliation", title: "Stock reconciliation report", description: "Compares bond counters, packet stock and the movement ledger.", group: "Inventory", usesDates: true, usesSeason: true },
  { type: "daily_loading", title: "Daily loading report", description: "Incoming trucks, packets loaded and loading charges.", group: "Operations", usesDates: true, usesSeason: true },
  { type: "daily_unloading", title: "Daily unloading report", description: "Outgoing releases, weights and handling charges.", group: "Operations", usesDates: true, usesSeason: true },
  { type: "truck_movement", title: "Truck movement report", description: "Gate entry and exit register with durations.", group: "Operations", usesDates: true, usesSeason: false },
  { type: "payment_collection", title: "Payment collection report", description: "Receipt-wise collections by method and date.", group: "Finance", usesDates: true, usesSeason: true },
  { type: "outstanding", title: "Outstanding balance report", description: "Unpaid and partially paid invoices with ageing.", group: "Finance", usesDates: true, usesSeason: true },
  { type: "loan", title: "Loan report", description: "Farmer loans with principal, accrued interest and outstanding.", group: "Finance", usesDates: true, usesSeason: true },
  { type: "expense", title: "Expense report", description: "Operating expenses by category, payee and date.", group: "Finance", usesDates: true, usesSeason: false },
  { type: "income", title: "Income report", description: "Income from storage, loading, unloading and other services.", group: "Finance", usesDates: true, usesSeason: false },
  { type: "season", title: "Season-wise report", description: "Historic season comparison of stock, billing and collections.", group: "Overview", usesDates: false, usesSeason: false },
];

const sFilter = (alias: string, seasonId?: number): SQL =>
  seasonId ? sql`and ${sql.raw(alias)}.season_id = ${seasonId}` : sql``;

const whereSql = (conds: SQL[]): SQL => (conds.length ? sql`where ${sql.join(conds, sql` and `)}` : sql``);

async function rawRows(db: DB, query: SQL): Promise<ReportRow[]> {
  const res = (await db.execute(query)) as unknown as { rows?: Record<string, unknown>[] };
  return (res.rows ?? []) as ReportRow[];
}

function sum(rows: ReportRow[], key: string): number {
  return round2(rows.reduce((s, r) => s + Number(r[key] ?? 0), 0));
}

const moneyCols: ReportColumn[] = [];
void moneyCols;

export async function runReport(db: DB, type: string, filters: ReportFilters): Promise<ReportResult> {
  const def = REPORT_DEFS.find((d) => d.type === type);
  if (!def) {
    const { AppError } = await import("@/server/errors");
    throw new AppError(400, `Unknown report type: ${type}`);
  }
  const { from, to, seasonId } = filters;
  const base = {
    type,
    title: def.title,
    description: def.description,
    generatedAt: new Date().toISOString(),
    filters: { from: from ?? null, to: to ?? null, seasonId: seasonId ?? null },
  };

  /* ------------------------------ Farmer -------------------------------- */
  if (type === "farmer") {
    const conds: SQL[] = [sql`f.is_active = true`];
    if (from) conds.push(sql`f.registration_date >= ${from}`);
    if (to) conds.push(sql`f.registration_date <= ${to}`);
    const rows = await rawRows(db, sql`
      select f.farmer_code as "farmerCode", f.full_name as "farmerName", f.mobile as "mobile",
        coalesce(f.village, '') as "village", coalesce(f.district, '') as "district", f.registration_date as "registrationDate",
        (select count(*)::int from bonds b where b.farmer_id = f.id ${sFilter("b", seasonId)}) as "totalBonds",
        (select count(*)::int from packets p where p.farmer_id = f.id and p.status in ('stored','transferred') ${sFilter("p", seasonId)}) as "storedPackets",
        (select count(*)::int from packets p where p.farmer_id = f.id and p.status = 'released' ${sFilter("p", seasonId)}) as "releasedPackets",
        (select coalesce(sum(i.total_amount),0)::float from invoices i where i.farmer_id = f.id and i.status <> 'cancelled' ${sFilter("i", seasonId)}) as "invoiced",
        (select coalesce(sum(pay.amount),0)::float from payments pay where pay.farmer_id = f.id) as "collected",
        (select coalesce(sum(i.balance_amount),0)::float from invoices i where i.farmer_id = f.id and i.status <> 'cancelled' ${sFilter("i", seasonId)}) as "outstanding"
      from farmers f ${whereSql(conds)} order by "outstanding" desc, f.full_name limit 5000`);
    return {
      ...base,
      columns: [
        { key: "farmerCode", label: "Farmer ID" }, { key: "farmerName", label: "Farmer name" }, { key: "mobile", label: "Mobile" },
        { key: "village", label: "Village" }, { key: "district", label: "District" }, { key: "registrationDate", label: "Registered", format: "date" },
        { key: "totalBonds", label: "Bonds", format: "number", align: "right" }, { key: "storedPackets", label: "In stock", format: "number", align: "right" },
        { key: "releasedPackets", label: "Released", format: "number", align: "right" }, { key: "invoiced", label: "Invoiced", format: "currency", align: "right" },
        { key: "collected", label: "Collected", format: "currency", align: "right" }, { key: "outstanding", label: "Outstanding", format: "currency", align: "right" },
      ],
      rows,
      summary: [
        { label: "Farmers", value: rows.length, format: "number" },
        { label: "Stored packets", value: sum(rows, "storedPackets"), format: "number" },
        { label: "Released packets", value: sum(rows, "releasedPackets"), format: "number" },
        { label: "Total invoiced", value: sum(rows, "invoiced"), format: "currency" },
        { label: "Total outstanding", value: sum(rows, "outstanding"), format: "currency" },
      ],
    };
  }

  /* ------------------------------- Bond --------------------------------- */
  if (type === "bond") {
    const conds: SQL[] = [sql`1 = 1`];
    if (from) conds.push(sql`b.deposit_date >= ${from}`);
    if (to) conds.push(sql`b.deposit_date <= ${to}`);
    if (seasonId) conds.push(sql`b.season_id = ${seasonId}`);
    const rows = await rawRows(db, sql`
      select b.bond_number as "bondNumber", f.farmer_code as "farmerCode", f.full_name as "farmerName", s.name as "seasonName",
        b.variety as "variety", b.deposit_date as "depositDate", b.packet_count as "packetCount", b.total_weight_kg::float as "totalWeightKg",
        b.received_packets as "receivedPackets", b.released_packets as "releasedPackets", b.remaining_packets as "remainingPackets",
        b.status as "status", coalesce(i.invoice_number, '') as "invoiceNumber", coalesce(i.total_amount, 0)::float as "invoiceTotal",
        coalesce(i.paid_amount, 0)::float as "paidAmount", coalesce(i.balance_amount, 0)::float as "balanceAmount",
        coalesce(sh.code, '') as "shedCode", coalesce(c.code, '') as "chamberCode"
      from bonds b join farmers f on f.id = b.farmer_id join seasons s on s.id = b.season_id
        left join invoices i on i.bond_id = b.id and i.status <> 'cancelled'
        left join sheds sh on sh.id = b.shed_id left join chambers c on c.id = b.chamber_id
      ${whereSql(conds)} order by b.deposit_date desc, b.id desc limit 5000`);
    return {
      ...base,
      columns: [
        { key: "bondNumber", label: "Bond number" }, { key: "farmerCode", label: "Farmer ID" }, { key: "farmerName", label: "Farmer" },
        { key: "seasonName", label: "Season" }, { key: "variety", label: "Variety" }, { key: "depositDate", label: "Deposit date", format: "date" },
        { key: "packetCount", label: "Bond packets", format: "number", align: "right" }, { key: "totalWeightKg", label: "Total weight (kg)", format: "kg", align: "right" },
        { key: "receivedPackets", label: "Loaded", format: "number", align: "right" }, { key: "releasedPackets", label: "Released", format: "number", align: "right" },
        { key: "remainingPackets", label: "Balance stock", format: "number", align: "right" }, { key: "status", label: "Status" },
        { key: "shedCode", label: "Shed" }, { key: "chamberCode", label: "Chamber" },
        { key: "invoiceNumber", label: "Invoice" }, { key: "invoiceTotal", label: "Invoice total", format: "currency", align: "right" },
        { key: "paidAmount", label: "Paid", format: "currency", align: "right" }, { key: "balanceAmount", label: "Balance", format: "currency", align: "right" },
      ],
      rows,
      summary: [
        { label: "Bonds", value: rows.length, format: "number" },
        { label: "Loaded packets", value: sum(rows, "receivedPackets"), format: "number" },
        { label: "Stock in storage", value: sum(rows, "remainingPackets"), format: "number" },
        { label: "Invoiced", value: sum(rows, "invoiceTotal"), format: "currency" },
        { label: "Outstanding", value: sum(rows, "balanceAmount"), format: "currency" },
      ],
    };
  }

  /* --------------------------- Packet inventory -------------------------- */
  if (type === "packet_inventory") {
    const conds: SQL[] = [sql`1 = 1`];
    if (from) conds.push(sql`p.storage_date >= ${from}`);
    if (to) conds.push(sql`p.storage_date <= ${to}`);
    if (seasonId) conds.push(sql`p.season_id = ${seasonId}`);
    const rows = await rawRows(db, sql`
      select p.packet_code as "packetCode", b.bond_number as "bondNumber", f.full_name as "farmerName", p.variety as "variety",
        p.weight_kg::float as "weightKg", s.name as "seasonName", coalesce(sh.code, '') as "shedCode", coalesce(c.code, '') as "chamberCode",
        coalesce(p.floor, '') as "floor", coalesce(p.row_label, '') as "rowLabel", p.storage_date as "storageDate", p.status as "status"
      from packets p join bonds b on b.id = p.bond_id join farmers f on f.id = p.farmer_id join seasons s on s.id = p.season_id
        left join sheds sh on sh.id = p.shed_id left join chambers c on c.id = p.chamber_id
      ${whereSql(conds)} order by p.id desc limit 5000`);
    return {
      ...base,
      columns: [
        { key: "packetCode", label: "Packet ID" }, { key: "bondNumber", label: "Bond" }, { key: "farmerName", label: "Farmer" },
        { key: "variety", label: "Variety" }, { key: "weightKg", label: "Weight (kg)", format: "kg", align: "right" }, { key: "seasonName", label: "Season" },
        { key: "shedCode", label: "Shed" }, { key: "chamberCode", label: "Chamber" }, { key: "floor", label: "Floor" }, { key: "rowLabel", label: "Row" },
        { key: "storageDate", label: "Storage date", format: "date" }, { key: "status", label: "Status" },
      ],
      rows,
      truncated: rows.length >= 5000,
      summary: [
        { label: "Packets", value: rows.length, format: "number" },
        { label: "Total weight", value: sum(rows, "weightKg"), format: "kg" },
        { label: "In stock", value: rows.filter((r) => r.status === "stored" || r.status === "transferred").length, format: "number" },
        { label: "Released", value: rows.filter((r) => r.status === "released").length, format: "number" },
      ],
    };
  }

  /* ----------------------------- Shed stock ------------------------------ */
  if (type === "shed_stock") {
    const rows = await rawRows(db, sql`
      select s.code as "shedCode", s.name as "shedName", s.capacity_packets as "capacityPackets", s.capacity_kg::float as "capacityKg",
        count(p.id) filter (where p.status in ('stored','transferred'))::int as "occupiedPackets",
        coalesce(sum(p.weight_kg) filter (where p.status in ('stored','transferred')), 0)::float as "occupiedKg",
        (s.capacity_packets - count(p.id) filter (where p.status in ('stored','transferred')))::int as "availablePackets",
        round(100.0 * count(p.id) filter (where p.status in ('stored','transferred')) / nullif(s.capacity_packets, 0), 1)::float as "occupancyPct"
      from sheds s left join packets p on p.shed_id = s.id ${seasonId ? sql`and p.season_id = ${seasonId}` : sql``}
      where s.is_active = true group by s.id order by s.code`);
    return {
      ...base,
      columns: [
        { key: "shedCode", label: "Shed" }, { key: "shedName", label: "Shed name" }, { key: "capacityPackets", label: "Capacity (packets)", format: "number", align: "right" },
        { key: "capacityKg", label: "Capacity (kg)", format: "kg", align: "right" }, { key: "occupiedPackets", label: "Occupied packets", format: "number", align: "right" },
        { key: "occupiedKg", label: "Occupied weight (kg)", format: "kg", align: "right" }, { key: "availablePackets", label: "Available packets", format: "number", align: "right" },
        { key: "occupancyPct", label: "Occupancy %", format: "percent", align: "right" },
      ],
      rows,
      summary: [
        { label: "Sheds", value: rows.length, format: "number" },
        { label: "Total capacity", value: sum(rows, "capacityPackets"), format: "number" },
        { label: "Occupied packets", value: sum(rows, "occupiedPackets"), format: "number" },
        { label: "Available packets", value: sum(rows, "availablePackets"), format: "number" },
      ],
    };
  }

  /* -------------------------- Chamber occupancy -------------------------- */
  if (type === "chamber_occupancy") {
    const rows = await rawRows(db, sql`
      select sh.code as "shedCode", c.code as "chamberCode", c.name as "chamberName", c.capacity_packets as "capacityPackets", c.capacity_kg::float as "capacityKg",
        count(p.id) filter (where p.status in ('stored','transferred'))::int as "occupiedPackets",
        coalesce(sum(p.weight_kg) filter (where p.status in ('stored','transferred')), 0)::float as "occupiedKg",
        (c.capacity_packets - count(p.id) filter (where p.status in ('stored','transferred')))::int as "availablePackets",
        round(100.0 * count(p.id) filter (where p.status in ('stored','transferred')) / nullif(c.capacity_packets, 0), 1)::float as "occupancyPct"
      from chambers c join sheds sh on sh.id = c.shed_id left join packets p on p.chamber_id = c.id ${seasonId ? sql`and p.season_id = ${seasonId}` : sql``}
      where c.is_active = true and sh.is_active = true group by c.id, sh.code order by sh.code, c.code`);
    return {
      ...base,
      columns: [
        { key: "shedCode", label: "Shed" }, { key: "chamberCode", label: "Chamber" }, { key: "chamberName", label: "Chamber name" },
        { key: "capacityPackets", label: "Capacity (packets)", format: "number", align: "right" }, { key: "occupiedPackets", label: "Occupied", format: "number", align: "right" },
        { key: "availablePackets", label: "Available", format: "number", align: "right" }, { key: "occupiedKg", label: "Occupied kg", format: "kg", align: "right" },
        { key: "occupancyPct", label: "Occupancy %", format: "percent", align: "right" },
      ],
      rows,
      summary: [
        { label: "Chambers", value: rows.length, format: "number" },
        { label: "Capacity", value: sum(rows, "capacityPackets"), format: "number" },
        { label: "Occupied", value: sum(rows, "occupiedPackets"), format: "number" },
        { label: "Available", value: sum(rows, "availablePackets"), format: "number" },
      ],
    };
  }

  /* --------------------------- Daily loading ----------------------------- */
  if (type === "daily_loading") {
    const conds: SQL[] = [sql`1 = 1`];
    if (from) conds.push(sql`l.loaded_at >= ${istStartOfDay(from)}`);
    if (to) conds.push(sql`l.loaded_at <= ${istEndOfDay(to)}`);
    if (seasonId) conds.push(sql`l.season_id = ${seasonId}`);
    const rows = await rawRows(db, sql`
      select l.loading_number as "loadingNumber", l.loaded_at as "loadedAt", b.bond_number as "bondNumber", f.full_name as "farmerName",
        l.variety as "variety", l.packet_count as "packetCount", l.total_weight_kg::float as "totalWeightKg", l.vehicle_number as "vehicleNumber",
        coalesce(sh.code, '') as "shedCode", coalesce(c.code, '') as "chamberCode", l.loading_charges::float as "loadingCharges", coalesce(l.supervisor, '') as "supervisor"
      from loading_records l join bonds b on b.id = l.bond_id join farmers f on f.id = l.farmer_id
        left join sheds sh on sh.id = l.shed_id left join chambers c on c.id = l.chamber_id
      ${whereSql(conds)} order by l.loaded_at desc limit 5000`);
    return {
      ...base,
      columns: [
        { key: "loadingNumber", label: "Loading no." }, { key: "loadedAt", label: "Loaded at", format: "datetime" }, { key: "bondNumber", label: "Bond" },
        { key: "farmerName", label: "Farmer" }, { key: "variety", label: "Variety" }, { key: "packetCount", label: "Packets", format: "number", align: "right" },
        { key: "totalWeightKg", label: "Weight (kg)", format: "kg", align: "right" }, { key: "vehicleNumber", label: "Truck" }, { key: "shedCode", label: "Shed" },
        { key: "chamberCode", label: "Chamber" }, { key: "loadingCharges", label: "Loading charges", format: "currency", align: "right" }, { key: "supervisor", label: "Supervisor" },
      ],
      rows,
      summary: [
        { label: "Loading trips", value: rows.length, format: "number" },
        { label: "Packets loaded", value: sum(rows, "packetCount"), format: "number" },
        { label: "Total weight", value: sum(rows, "totalWeightKg"), format: "kg" },
        { label: "Loading charges", value: sum(rows, "loadingCharges"), format: "currency" },
      ],
    };
  }

  /* -------------------------- Daily unloading ---------------------------- */
  if (type === "daily_unloading") {
    const conds: SQL[] = [sql`1 = 1`];
    if (from) conds.push(sql`u.released_at >= ${istStartOfDay(from)}`);
    if (to) conds.push(sql`u.released_at <= ${istEndOfDay(to)}`);
    if (seasonId) conds.push(sql`u.season_id = ${seasonId}`);
    const rows = await rawRows(db, sql`
      select u.unloading_number as "unloadingNumber", u.released_at as "releasedAt", b.bond_number as "bondNumber", f.full_name as "farmerName",
        u.release_type as "releaseType", u.packet_count as "packetCount", u.total_weight_kg::float as "totalWeightKg", u.vehicle_number as "vehicleNumber",
        u.labour_charges::float as "labourCharges", u.transport_charges::float as "transportCharges", u.total_charges::float as "totalCharges",
        coalesce(u.release_authorized_by, '') as "releaseAuthorizedBy"
      from unloading_records u join bonds b on b.id = u.bond_id join farmers f on f.id = u.farmer_id
      ${whereSql(conds)} order by u.released_at desc limit 5000`);
    return {
      ...base,
      columns: [
        { key: "unloadingNumber", label: "Unloading no." }, { key: "releasedAt", label: "Released at", format: "datetime" }, { key: "bondNumber", label: "Bond" },
        { key: "farmerName", label: "Farmer" }, { key: "releaseType", label: "Type" }, { key: "packetCount", label: "Packets", format: "number", align: "right" },
        { key: "totalWeightKg", label: "Weight (kg)", format: "kg", align: "right" }, { key: "vehicleNumber", label: "Truck" },
        { key: "labourCharges", label: "Labour", format: "currency", align: "right" }, { key: "transportCharges", label: "Transport", format: "currency", align: "right" },
        { key: "totalCharges", label: "Total charges", format: "currency", align: "right" }, { key: "releaseAuthorizedBy", label: "Authorized by" },
      ],
      rows,
      summary: [
        { label: "Release trips", value: rows.length, format: "number" },
        { label: "Packets released", value: sum(rows, "packetCount"), format: "number" },
        { label: "Total weight", value: sum(rows, "totalWeightKg"), format: "kg" },
        { label: "Handling charges", value: sum(rows, "totalCharges"), format: "currency" },
      ],
    };
  }

  /* --------------------------- Truck movement ---------------------------- */
  if (type === "truck_movement") {
    const conds: SQL[] = [sql`1 = 1`];
    if (from) conds.push(sql`g.entry_at >= ${istStartOfDay(from)}`);
    if (to) conds.push(sql`g.entry_at <= ${istEndOfDay(to)}`);
    const rows = await rawRows(db, sql`
      select g.gate_number as "gateNumber", g.vehicle_number as "vehicleNumber", coalesce(g.driver_name, '') as "driverName", g.purpose as "purpose",
        coalesce(f.full_name, '') as "farmerName", coalesce(b.bond_number, '') as "bondNumber", g.packet_count as "packetCount",
        coalesce(g.security_staff, '') as "securityStaff", g.entry_at as "entryAt", g.exit_at as "exitAt", g.status as "status",
        case when g.exit_at is not null then round(extract(epoch from (g.exit_at - g.entry_at)) / 60.0)::int else null end as "durationMinutes"
      from gate_entries g left join farmers f on f.id = g.farmer_id left join bonds b on b.id = g.bond_id
      ${whereSql(conds)} order by g.entry_at desc limit 5000`);
    return {
      ...base,
      columns: [
        { key: "gateNumber", label: "Gate pass" }, { key: "vehicleNumber", label: "Vehicle" }, { key: "driverName", label: "Driver" }, { key: "purpose", label: "Purpose" },
        { key: "farmerName", label: "Farmer" }, { key: "bondNumber", label: "Bond" }, { key: "packetCount", label: "Packets", format: "number", align: "right" },
        { key: "securityStaff", label: "Security" }, { key: "entryAt", label: "Entry", format: "datetime" }, { key: "exitAt", label: "Exit", format: "datetime" },
        { key: "durationMinutes", label: "Minutes inside", format: "number", align: "right" }, { key: "status", label: "Status" },
      ],
      rows,
      summary: [
        { label: "Gate movements", value: rows.length, format: "number" },
        { label: "Trucks inside", value: rows.filter((r) => r.status === "inside").length, format: "number" },
        { label: "Trucks exited", value: rows.filter((r) => r.status === "exited").length, format: "number" },
        { label: "Packets moved", value: sum(rows, "packetCount"), format: "number" },
      ],
    };
  }

  /* ------------------------- Payment collection -------------------------- */
  if (type === "payment_collection") {
    const conds: SQL[] = [sql`1 = 1`];
    if (from) conds.push(sql`pay.payment_date >= ${from}`);
    if (to) conds.push(sql`pay.payment_date <= ${to}`);
    if (seasonId) conds.push(sql`i.season_id = ${seasonId}`);
    const rows = await rawRows(db, sql`
      select pay.payment_number as "paymentNumber", pay.payment_date as "paymentDate", f.farmer_code as "farmerCode", f.full_name as "farmerName",
        coalesce(b.bond_number, '') as "bondNumber", coalesce(i.invoice_number, '') as "invoiceNumber", coalesce(r.receipt_number, '') as "receiptNumber",
        pay.amount::float as "amount", pay.method as "method", coalesce(pay.reference, '') as "reference", coalesce(pay.notes, '') as "notes"
      from payments pay join farmers f on f.id = pay.farmer_id left join bonds b on b.id = pay.bond_id
        left join invoices i on i.id = pay.invoice_id left join receipts r on r.payment_id = pay.id
      ${whereSql(conds)} order by pay.payment_date desc, pay.id desc limit 5000`);
    const byMethod = new Map<string, number>();
    for (const r of rows) byMethod.set(String(r.method), round2((byMethod.get(String(r.method)) ?? 0) + Number(r.amount)));
    return {
      ...base,
      columns: [
        { key: "paymentNumber", label: "Payment no." }, { key: "paymentDate", label: "Date", format: "date" }, { key: "farmerCode", label: "Farmer ID" },
        { key: "farmerName", label: "Farmer" }, { key: "bondNumber", label: "Bond" }, { key: "invoiceNumber", label: "Invoice" }, { key: "receiptNumber", label: "Receipt" },
        { key: "amount", label: "Amount", format: "currency", align: "right" }, { key: "method", label: "Method" }, { key: "reference", label: "Reference" }, { key: "notes", label: "Notes" },
      ],
      rows,
      summary: [
        { label: "Receipts", value: rows.length, format: "number" },
        { label: "Total collected", value: sum(rows, "amount"), format: "currency" },
        ...Array.from(byMethod.entries()).map(([m, v]) => ({ label: `${m.replace(/_/g, " ")} collections`, value: v, format: "currency" as ReportFormat })),
      ],
    };
  }

  /* ---------------------------- Outstanding ------------------------------ */
  if (type === "outstanding") {
    const conds: SQL[] = [sql`i.status in ('unpaid','partial')`, sql`i.balance_amount > 0.004`];
    if (from) conds.push(sql`i.invoice_date >= ${from}`);
    if (to) conds.push(sql`i.invoice_date <= ${to}`);
    if (seasonId) conds.push(sql`i.season_id = ${seasonId}`);
    const rows = await rawRows(db, sql`
      select i.invoice_number as "invoiceNumber", i.invoice_date as "invoiceDate", i.due_date as "dueDate", f.farmer_code as "farmerCode", f.full_name as "farmerName",
        f.mobile as "mobile", coalesce(b.bond_number, '') as "bondNumber", i.total_amount::float as "totalAmount", i.paid_amount::float as "paidAmount",
        i.balance_amount::float as "balanceAmount", i.status as "status", greatest(0, current_date - i.due_date)::int as "daysOverdue"
      from invoices i join farmers f on f.id = i.farmer_id left join bonds b on b.id = i.bond_id
      ${whereSql(conds)} order by i.balance_amount desc limit 5000`);
    return {
      ...base,
      columns: [
        { key: "invoiceNumber", label: "Invoice no." }, { key: "invoiceDate", label: "Invoice date", format: "date" }, { key: "dueDate", label: "Due date", format: "date" },
        { key: "farmerCode", label: "Farmer ID" }, { key: "farmerName", label: "Farmer" }, { key: "mobile", label: "Mobile" }, { key: "bondNumber", label: "Bond" },
        { key: "totalAmount", label: "Invoice total", format: "currency", align: "right" }, { key: "paidAmount", label: "Paid", format: "currency", align: "right" },
        { key: "balanceAmount", label: "Outstanding", format: "currency", align: "right" }, { key: "daysOverdue", label: "Days overdue", format: "number", align: "right" }, { key: "status", label: "Status" },
      ],
      rows,
      summary: [
        { label: "Pending invoices", value: rows.length, format: "number" },
        { label: "Total outstanding", value: sum(rows, "balanceAmount"), format: "currency" },
        { label: "Overdue invoices", value: rows.filter((r) => Number(r.daysOverdue) > 0).length, format: "number" },
      ],
    };
  }

  /* -------------------------------- Loan --------------------------------- */
  if (type === "loan") {
    const conds = [];
    if (from) conds.push(gte(loans.disbursementDate, from));
    if (to) conds.push(lte(loans.disbursementDate, to));
    if (seasonId) conds.push(sql`exists (select 1 from bonds sb where sb.id = ${loans.bondId} and sb.season_id = ${seasonId})`);
    const where = conds.length ? and(...conds) : undefined;
    const loanRows = await db
      .select({
        id: loans.id,
        loanNumber: loans.loanNumber,
        farmerCode: farmers.farmerCode,
        farmerName: farmers.fullName,
        bondNumber: bonds.bondNumber,
        principalAmount: loans.principalAmount,
        interestRate: loans.interestRate,
        interestMethod: loans.interestMethod,
        disbursementDate: loans.disbursementDate,
        dueDate: loans.dueDate,
        storedStatus: loans.status,
      })
      .from(loans)
      .innerJoin(farmers, eq(loans.farmerId, farmers.id))
      .leftJoin(bonds, eq(loans.bondId, bonds.id))
      .where(where)
      .orderBy(desc(loans.id));
    const txns = loanRows.length ? await db.select().from(loanTransactions).where(inArray(loanTransactions.loanId, loanRows.map((l) => l.id))) : [];
    const today = toDateStr();
    const rows: ReportRow[] = loanRows.map((l) => {
      const pos = computeLoanPosition(
        { principalAmount: l.principalAmount, interestRate: l.interestRate, interestMethod: l.interestMethod, disbursementDate: l.disbursementDate, dueDate: l.dueDate },
        txns.filter((t) => t.loanId === l.id),
        today,
      );
      return {
        loanNumber: l.loanNumber, farmerCode: l.farmerCode, farmerName: l.farmerName, bondNumber: l.bondNumber ?? "", disbursementDate: l.disbursementDate,
        dueDate: l.dueDate, principalAmount: pos.principal, interestRate: Number(l.interestRate), interestMethod: l.interestMethod,
        principalOutstanding: pos.principalOutstanding, interestOutstanding: pos.interestOutstanding, totalOutstanding: pos.totalOutstanding, status: pos.computedStatus,
      };
    });
    return {
      ...base,
      columns: [
        { key: "loanNumber", label: "Loan no." }, { key: "farmerCode", label: "Farmer ID" }, { key: "farmerName", label: "Farmer" }, { key: "bondNumber", label: "Bond" },
        { key: "disbursementDate", label: "Disbursed", format: "date" }, { key: "dueDate", label: "Due date", format: "date" },
        { key: "principalAmount", label: "Principal", format: "currency", align: "right" }, { key: "interestRate", label: "Rate %", format: "number", align: "right" },
        { key: "interestMethod", label: "Interest method" }, { key: "principalOutstanding", label: "Principal due", format: "currency", align: "right" },
        { key: "interestOutstanding", label: "Interest due", format: "currency", align: "right" }, { key: "totalOutstanding", label: "Total outstanding", format: "currency", align: "right" },
        { key: "status", label: "Status" },
      ],
      rows,
      summary: [
        { label: "Loans", value: rows.length, format: "number" },
        { label: "Principal disbursed", value: sum(rows, "principalAmount"), format: "currency" },
        { label: "Principal outstanding", value: sum(rows, "principalOutstanding"), format: "currency" },
        { label: "Interest outstanding", value: sum(rows, "interestOutstanding"), format: "currency" },
        { label: "Total outstanding", value: sum(rows, "totalOutstanding"), format: "currency" },
      ],
    };
  }

  /* ------------------------------- Expense ------------------------------- */
  if (type === "expense") {
    const conds: SQL[] = [sql`1 = 1`];
    if (from) conds.push(sql`e.expense_date >= ${from}`);
    if (to) conds.push(sql`e.expense_date <= ${to}`);
    const rows = await rawRows(db, sql`
      select e.expense_number as "expenseNumber", e.expense_date as "expenseDate", e.category as "category", coalesce(e.payee, '') as "payee",
        coalesce(e.description, '') as "description", e.payment_method as "paymentMethod", e.amount::float as "amount"
      from expenses e ${whereSql(conds)} order by e.expense_date desc, e.id desc limit 5000`);
    const byCat = new Map<string, number>();
    for (const r of rows) byCat.set(String(r.category), round2((byCat.get(String(r.category)) ?? 0) + Number(r.amount)));
    return {
      ...base,
      columns: [
        { key: "expenseNumber", label: "Voucher no." }, { key: "expenseDate", label: "Date", format: "date" }, { key: "category", label: "Category" },
        { key: "payee", label: "Payee" }, { key: "description", label: "Description" }, { key: "paymentMethod", label: "Method" },
        { key: "amount", label: "Amount", format: "currency", align: "right" },
      ],
      rows,
      summary: [
        { label: "Vouchers", value: rows.length, format: "number" },
        { label: "Total expenses", value: sum(rows, "amount"), format: "currency" },
        ...Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, v]) => ({ label: c, value: v, format: "currency" as ReportFormat })),
      ],
    };
  }

  /* -------------------------------- Income ------------------------------- */
  if (type === "income") {
    const conds: SQL[] = [sql`1 = 1`];
    if (from) conds.push(sql`inc.income_date >= ${from}`);
    if (to) conds.push(sql`inc.income_date <= ${to}`);
    const rows = await rawRows(db, sql`
      select inc.income_number as "incomeNumber", inc.income_date as "incomeDate", inc.category as "category", coalesce(inc.source, '') as "source",
        coalesce(inc.description, '') as "description", inc.payment_method as "paymentMethod", inc.amount::float as "amount"
      from income inc ${whereSql(conds)} order by inc.income_date desc, inc.id desc limit 5000`);
    const byCat = new Map<string, number>();
    for (const r of rows) byCat.set(String(r.category), round2((byCat.get(String(r.category)) ?? 0) + Number(r.amount)));
    return {
      ...base,
      columns: [
        { key: "incomeNumber", label: "Income no." }, { key: "incomeDate", label: "Date", format: "date" }, { key: "category", label: "Category" },
        { key: "source", label: "Source" }, { key: "description", label: "Description" }, { key: "paymentMethod", label: "Method" },
        { key: "amount", label: "Amount", format: "currency", align: "right" },
      ],
      rows,
      summary: [
        { label: "Entries", value: rows.length, format: "number" },
        { label: "Total income", value: sum(rows, "amount"), format: "currency" },
        ...Array.from(byCat.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, v]) => ({ label: c, value: v, format: "currency" as ReportFormat })),
      ],
    };
  }

  /* ------------------------------- Season -------------------------------- */
  if (type === "season") {
    const rows = await rawRows(db, sql`
      select s.name as "seasonName", s.start_date as "startDate", s.end_date as "endDate", s.status as "status",
        (select count(*)::int from bonds b where b.season_id = s.id) as "bonds",
        (select count(*)::int from packets p where p.season_id = s.id and p.status in ('stored','transferred')) as "storedPackets",
        (select count(*)::int from packets p where p.season_id = s.id and p.status = 'released') as "releasedPackets",
        (select coalesce(sum(i.total_amount),0)::float from invoices i where i.season_id = s.id and i.status <> 'cancelled') as "invoiced",
        (select coalesce(sum(pay.amount),0)::float from payments pay join invoices i on i.id = pay.invoice_id where i.season_id = s.id) as "collected",
        (select coalesce(sum(i.balance_amount),0)::float from invoices i where i.season_id = s.id and i.status <> 'cancelled') as "outstanding"
      from seasons s ${seasonId ? sql`where s.id = ${seasonId}` : sql``} order by s.start_date desc`);
    return {
      ...base,
      columns: [
        { key: "seasonName", label: "Season" }, { key: "startDate", label: "Start date", format: "date" }, { key: "endDate", label: "End date", format: "date" },
        { key: "status", label: "Status" }, { key: "bonds", label: "Bonds", format: "number", align: "right" },
        { key: "storedPackets", label: "In stock now", format: "number", align: "right" }, { key: "releasedPackets", label: "Released", format: "number", align: "right" },
        { key: "invoiced", label: "Invoiced", format: "currency", align: "right" }, { key: "collected", label: "Collected", format: "currency", align: "right" },
        { key: "outstanding", label: "Outstanding", format: "currency", align: "right" },
      ],
      rows,
      summary: [
        { label: "Seasons", value: rows.length, format: "number" },
        { label: "Total bonds", value: sum(rows, "bonds"), format: "number" },
        { label: "Invoiced", value: sum(rows, "invoiced"), format: "currency" },
        { label: "Collected", value: sum(rows, "collected"), format: "currency" },
        { label: "Outstanding", value: sum(rows, "outstanding"), format: "currency" },
      ],
    };
  }

  /* ------------------------- Stock reconciliation ------------------------ */
  if (type === "stock_reconciliation") {
    const conds: SQL[] = [sql`1 = 1`];
    if (from) conds.push(sql`b.deposit_date >= ${from}`);
    if (to) conds.push(sql`b.deposit_date <= ${to}`);
    if (seasonId) conds.push(sql`b.season_id = ${seasonId}`);
    const rows = await rawRows(db, sql`
      with inbound as (
        select bond_id, count(*)::int as cnt from inventory_movements where movement_type = 'inbound' group by bond_id
      ), outbound as (
        select bond_id, count(*) filter (where movement_type in ('release','damage','missing'))::int as cnt from inventory_movements group by bond_id
      ), stock as (
        select bond_id, count(*)::int as cnt, coalesce(sum(weight_kg),0)::float as kg from packets where status in ('stored','transferred') group by bond_id
      )
      select b.bond_number as "bondNumber", f.full_name as "farmerName", s.name as "seasonName",
        b.received_packets as "bondLoaded", coalesce(ib.cnt, 0) as "ledgerInbound",
        (b.released_packets + b.damaged_packets + b.missing_packets) as "bondOutbound", coalesce(o.cnt, 0) as "ledgerOutbound",
        b.remaining_packets as "bondRemaining", coalesce(st.cnt, 0) as "packetStock", coalesce(st.kg, 0)::float as "packetStockKg",
        case when b.remaining_packets = coalesce(st.cnt, 0) and b.received_packets = coalesce(ib.cnt, 0)
          and (b.released_packets + b.damaged_packets + b.missing_packets) = coalesce(o.cnt, 0) then 'Matched' else 'Difference' end as "reconciliation"
      from bonds b join farmers f on f.id = b.farmer_id join seasons s on s.id = b.season_id
        left join inbound ib on ib.bond_id = b.id left join outbound o on o.bond_id = b.id left join stock st on st.bond_id = b.id
      ${whereSql(conds)} order by case when b.remaining_packets = coalesce(st.cnt, 0) and b.received_packets = coalesce(ib.cnt, 0)
          and (b.released_packets + b.damaged_packets + b.missing_packets) = coalesce(o.cnt, 0) then 1 else 0 end, b.id desc limit 5000`);
    return {
      ...base,
      columns: [
        { key: "bondNumber", label: "Bond" }, { key: "farmerName", label: "Farmer" }, { key: "seasonName", label: "Season" },
        { key: "bondLoaded", label: "Bond loaded", format: "number", align: "right" }, { key: "ledgerInbound", label: "Ledger in", format: "number", align: "right" },
        { key: "bondOutbound", label: "Bond out", format: "number", align: "right" }, { key: "ledgerOutbound", label: "Ledger out", format: "number", align: "right" },
        { key: "bondRemaining", label: "Bond balance", format: "number", align: "right" }, { key: "packetStock", label: "Packet stock", format: "number", align: "right" },
        { key: "packetStockKg", label: "Stock kg", format: "kg", align: "right" }, { key: "reconciliation", label: "Result" },
      ],
      rows,
      summary: [
        { label: "Bonds checked", value: rows.length, format: "number" },
        { label: "Matched", value: rows.filter((r) => r.reconciliation === "Matched").length, format: "number" },
        { label: "Differences", value: rows.filter((r) => r.reconciliation !== "Matched").length, format: "number" },
        { label: "Stock in ledger", value: sum(rows, "packetStock"), format: "number" },
      ],
    };
  }

  throw new Error("Unsupported report");
}
