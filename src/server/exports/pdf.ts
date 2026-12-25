import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import { eq } from "drizzle-orm";
import type { DB } from "@/db";
import { bondClaims, bonds, companySettings, farmers, gateEntries, gatepassBonds, gatepasses, invoiceItems, invoices, payments, receipts, seasons, shedAllocations, sheds, chambers, users } from "@/db/schema";
import { AppError } from "@/server/errors";
import type { ReportResult } from "@/server/queries/reports";
import { formatDate, formatDateTime, inr } from "@/lib/dates";

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont };
type Settings = typeof companySettings.$inferSelect | null | undefined;

const C = {
  navy: rgb(0.067, 0.118, 0.267),
  blue: rgb(0.122, 0.302, 0.72),
  blueSoft: rgb(0.925, 0.953, 1),
  green: rgb(0.086, 0.48, 0.275),
  greenSoft: rgb(0.922, 0.976, 0.945),
  ink: rgb(0.1, 0.14, 0.22),
  slate: rgb(0.36, 0.41, 0.49),
  light: rgb(0.965, 0.973, 0.985),
  border: rgb(0.847, 0.878, 0.922),
  white: rgb(1, 1, 1),
  amber: rgb(0.72, 0.45, 0.05),
  amberSoft: rgb(1, 0.965, 0.87),
};

const A4: [number, number] = [595.28, 841.89];
const A4L: [number, number] = [841.89, 595.28];

/** pdf-lib standard fonts use WinAnsi; replace characters outside that set. */
function safe(value: unknown): string {
  return String(value ?? "")
    .replace(/â‚¹/g, "Rs. ")
    .replace(/[â€“â€”]/g, "-")
    .replace(/[â€™â€˜]/g, "'")
    .replace(/[â€œâ€]/g, '"')
    .replace(/[â€¢]/g, "-")
    .replace(/[^\x00-\xFF]/g, "?");
}

const money = (n: number | string | null | undefined) => inr(Number(n ?? 0), 2).replace("â‚¹", "Rs. ");

function formatVal(value: unknown, format?: string): string {
  if (value === null || value === undefined) return "-";
  if (format === "currency") return money(value as number);
  if (format === "number") return Number(value).toLocaleString("en-IN");
  if (format === "kg") return `${Number(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;
  if (format === "percent") return `${Number(value).toFixed(1)}%`;
  if (format === "date") return formatDate(value as string);
  if (format === "datetime") return formatDateTime(value as string);
  return safe(value);
}

const RECEIPT_LABELS: Record<string, string> = {
  deposit: "Potato Deposit Receipt",
  loading: "Loading Receipt",
  unloading: "Unloading Receipt",
  advance: "Advance Payment Receipt",
  final_payment: "Final Payment Receipt",
  loan_disbursement: "Loan Disbursement Receipt",
  loan_repayment: "Loan Repayment Receipt",
  other_payment: "Other Payment Receipt",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft", pending: "Pending Loading", active: "Active", partially_released: "Partially Released",
  fully_released: "Fully Released", cancelled: "Cancelled", unpaid: "Unpaid", partial: "Partially Paid",
  paid: "Paid", inside: "Inside", exited: "Exited",
};

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = safe(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(test, size) <= maxWidth) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      if (font.widthOfTextAtSize(w, size) > maxWidth) {
        let part = "";
        for (const ch of w) {
          if (font.widthOfTextAtSize(part + ch, size) > maxWidth) {
            lines.push(part);
            part = ch;
          } else part += ch;
        }
        cur = part;
      } else cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function T(
  page: PDFPage,
  text: unknown,
  x: number,
  y: number,
  size: number,
  font: PDFFont,
  color = C.ink,
  opts?: { align?: "left" | "right" | "center"; width?: number; maxWidth?: number },
) {
  const str = safe(text);
  let px = x;
  if (opts?.align === "right" && opts.width) px = x + opts.width - font.widthOfTextAtSize(str, size);
  else if (opts?.align === "center" && opts.width) px = x + (opts.width - font.widthOfTextAtSize(str, size)) / 2;
  page.drawText(str, { x: px, y, size, font, color, maxWidth: opts?.maxWidth });
}

/** Draw wrapped text starting with its first line's top at `topY`. Returns the y coordinate below the last line. */
function paragraph(
  page: PDFPage,
  text: unknown,
  x: number,
  topY: number,
  width: number,
  size: number,
  font: PDFFont,
  color = C.slate,
  lineHeight = size * 1.35,
  maxLines = 6,
  align: "left" | "center" | "right" = "left",
): number {
  const lines = wrapText(String(text ?? ""), font, size, width).slice(0, maxLines);
  let y = topY - size;
  for (const line of lines) {
    T(page, line, x, y, size, font, color, { align, width });
    y -= lineHeight;
  }
  return y + lineHeight - size;
}

function dashed(page: PDFPage, y: number, x1: number, x2: number, color = C.border) {
  page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.6, color, dashArray: [2.5, 2.5] });
}
function solid(page: PDFPage, y: number, x1: number, x2: number, color = C.border, thickness = 0.8) {
  page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color });
}
function box(page: PDFPage, x: number, y: number, w: number, h: number, fill = C.light, border = C.border, radius = 5) {
  void radius;
  page.drawRectangle({ x, y, width: w, height: h, color: fill, borderColor: border, borderWidth: 0.7 });
}

function amountInWords(amount: number): string {
  const ones = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n: number): string => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`);
  const three = (n: number): string => `${n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? " " : ""}` : ""}${n % 100 ? two(n % 100) : ""}`;
  const abs = Math.abs(Number(amount) || 0);
  let n = Math.floor(abs);
  const paise = Math.round((abs - n) * 100);
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  n %= 10_000_000;
  const lakh = Math.floor(n / 100_000);
  n %= 100_000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${three(lakh)} Lakh`);
  if (thousand) parts.push(`${three(thousand)} Thousand`);
  if (n) parts.push(three(n));
  let out = `${parts.join(" ") || "Zero"} Rupees`;
  if (paise) out += ` and ${two(paise)} Paise`;
  return `${out} Only`;
}

async function initDoc(title: string, subject: string, size: [number, number] = A4) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setSubject(subject);
  doc.setAuthor("Himalaya Cold Storage");
  doc.setCreator("Himalaya Cold Storage ERP");
  doc.setProducer("Himalaya Cold Storage ERP");
  doc.setCreationDate(new Date());
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
  };
  return { doc, fonts, size };
}

async function qrImage(doc: PDFDocument, text: string): Promise<Awaited<ReturnType<PDFDocument["embedPng"]>>> {
  const dataUrl = await QRCode.toDataURL(text, { margin: 1, width: 320, errorCorrectionLevel: "M" });
  return doc.embedPng(Buffer.from(dataUrl.split(",")[1], "base64"));
}

function company(settings: Settings) {
  return {
    name: settings?.companyName ?? "Himalaya Cold Storage",
    tagline: settings?.tagline ?? "Potato Cold Storage & Warehousing",
    address: settings?.address ?? "NH-28, Bareilly Road, Uttar Pradesh",
    phone: settings?.phone ?? "+91 98765 43210",
    email: settings?.email ?? "accounts@himalayacold.in",
    gstin: settings?.gstin ?? "",
    terms: settings?.bondTerms ?? "",
  };
}

function drawA4Header(page: PDFPage, f: Fonts, st: Settings, title: string, subtitle?: string): number {
  const W = page.getWidth();
  const H = page.getHeight();
  const c = company(st);
  page.drawRectangle({ x: 0, y: H - 92, width: W, height: 92, color: C.navy });
  page.drawRectangle({ x: 0, y: H - 96, width: W, height: 4, color: C.green });
  page.drawCircle({ x: 58, y: H - 46, size: 21, color: C.blue });
  T(page, "H", 49, H - 53, 21, f.bold, C.white);
  T(page, c.name, 90, H - 38, 19, f.bold, C.white);
  T(page, c.tagline, 90, H - 54, 7.5, f.regular, rgb(0.78, 0.85, 0.98));
  T(page, c.address, 90, H - 70, 7.2, f.regular, rgb(0.78, 0.85, 0.98), { maxWidth: W - 260 });
  T(page, `GSTIN: ${c.gstin || "-"}`, W - 40, H - 38, 7.5, f.regular, rgb(0.85, 0.9, 0.98), { align: "right", width: 190 });
  T(page, c.phone, W - 40, H - 52, 7.5, f.regular, rgb(0.85, 0.9, 0.98), { align: "right", width: 190 });
  T(page, c.email, W - 40, H - 66, 7.5, f.regular, rgb(0.85, 0.9, 0.98), { align: "right", width: 190 });
  T(page, title, 40, H - 126, 15, f.bold, C.navy);
  if (subtitle) T(page, subtitle, W - 40, H - 124, 8.5, f.regular, C.slate, { align: "right", width: W - 250 });
  solid(page, H - 138, 40, W - 40, C.border, 0.9);
  return H - 156;
}

function addFooters(doc: PDFDocument, f: Fonts, leftText = "Computer-generated document - Himalaya Cold Storage ERP") {
  const pages = doc.getPages();
  pages.forEach((page, i) => {
    const W = page.getWidth();
    const H = page.getHeight();
    if (H < 400) return; // thermal receipts use their own footer
    solid(page, 34, 40, W - 40, C.border, 0.6);
    T(page, leftText, 40, 22, 6.5, f.regular, C.slate);
    T(page, `Page ${i + 1} of ${pages.length}`, W - 40, 22, 6.5, f.regular, C.slate, { align: "right", width: 100 });
  });
}

function infoBox(page: PDFPage, f: Fonts, x: number, topY: number, w: number, label: string, value: string, opts?: { accent?: boolean; h?: number }) {
  const h = opts?.h ?? 44;
  box(page, x, topY - h, w, h, opts?.accent ? C.blueSoft : C.light, opts?.accent ? rgb(0.78, 0.85, 0.98) : C.border);
  T(page, label.toUpperCase(), x + 9, topY - 15, 5.8, f.bold, C.slate);
  T(page, value, x + 9, topY - 31, 9.2, f.bold, C.navy, { maxWidth: w - 18 });
}

/* ============================== BOND PDF ================================ */
export async function buildBondPdf(db: DB, bondId: number): Promise<Uint8Array> {
  const [row] = await db
    .select({
      bond: bonds, farmer: farmers, season: seasons,
      shedCode: sheds.code, shedName: sheds.name, chamberCode: chambers.code,
    })
    .from(bonds)
    .innerJoin(farmers, eq(bonds.farmerId, farmers.id))
    .innerJoin(seasons, eq(bonds.seasonId, seasons.id))
    .leftJoin(sheds, eq(bonds.shedId, sheds.id))
    .leftJoin(chambers, eq(bonds.chamberId, chambers.id))
    .where(eq(bonds.id, bondId))
    .limit(1);
  if (!row) throw new AppError(404, "Bond not found");
  const [inv] = await db.select().from(invoices).where(eq(invoices.bondId, bondId)).limit(1);
  const [st] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const { bond, farmer, season } = row;

  const { doc, fonts: f } = await initDoc(`Potato Storage Bond ${bond.bondNumber}`, "Potato storage bond");
  const page = doc.addPage(A4);
  const W = page.getWidth();
  const y0 = drawA4Header(page, f, st, "POTATO STORAGE BOND", `Bond No. ${bond.bondNumber}  Â·  Season ${season.name}`);
  const qr = await qrImage(doc, bond.qrCode || `COLDERP|BOND|${bond.bondNumber}`);

  // Farmer card
  const farmerW = W - 80 - 122;
  const cardTop = y0;
  const cardH = 118;
  box(page, 40, cardTop - cardH, farmerW, cardH, C.light);
  T(page, "FARMER / BOND HOLDER", 52, cardTop - 17, 6.8, f.bold, C.blue);
  T(page, farmer.fullName, 52, cardTop - 35, 13, f.bold, C.navy, { maxWidth: farmerW - 24 });
  T(page, `Farmer ID: ${farmer.farmerCode}   Â·   Mobile: ${farmer.mobile}${farmer.altMobile ? ` / ${farmer.altMobile}` : ""}`, 52, cardTop - 51, 8, f.regular, C.ink, { maxWidth: farmerW - 24 });
  if (farmer.fatherName) T(page, `Father's name: ${farmer.fatherName}`, 52, cardTop - 64, 8, f.regular, C.ink);
  T(page, `${farmer.address || [farmer.village, farmer.district].filter(Boolean).join(", ") || "-"}`, 52, cardTop - 78, 7.8, f.regular, C.slate, { maxWidth: farmerW - 24 });
  T(page, `${[farmer.village, farmer.postOffice && `PO ${farmer.postOffice}`, farmer.policeStation && `PS ${farmer.policeStation}`, farmer.district, farmer.state, farmer.pinCode].filter(Boolean).join(" Â· ")}`, 52, cardTop - 91, 7.3, f.regular, C.slate, { maxWidth: farmerW - 24 });
  T(page, `Bank: ${farmer.bankName || "-"}${farmer.accountNumber ? ` Â· A/c ${farmer.accountNumber}` : ""}${farmer.ifscCode ? ` Â· ${farmer.ifscCode}` : ""}`, 52, cardTop - 105, 7.3, f.regular, C.slate, { maxWidth: farmerW - 24 });

  // QR card
  const qrX = 40 + farmerW + 10;
  box(page, qrX, cardTop - cardH, 112, cardH, C.white);
  page.drawImage(qr, { x: qrX + 12, y: cardTop - 96, width: 88, height: 88 });
  T(page, bond.bondNumber, qrX, cardTop - 110, 6.8, f.bold, C.navy, { align: "center", width: 112 });

  // Info boxes (2 rows x 4)
  const boxW = (W - 80 - 18) / 4;
  const row1Top = cardTop - cardH - 12;
  const row2Top = row1Top - 50;
  const placement = [row.shedCode ? `Shed ${row.shedCode}` : "Not allocated", row.chamberCode ? `Chamber ${row.chamberCode}` : ""].filter(Boolean).join(" / ");
  infoBox(page, f, 40, row1Top, boxW, "Bond Number", bond.bondNumber, { accent: true });
  infoBox(page, f, 40 + boxW + 6, row1Top, boxW, "Deposit Date", formatDate(bond.depositDate));
  infoBox(page, f, 40 + (boxW + 6) * 2, row1Top, boxW, "Potato Variety", bond.variety);
  infoBox(page, f, 40 + (boxW + 6) * 3, row1Top, boxW, "Bond Status", STATUS_LABELS[bond.status] ?? bond.status, { accent: true });
  infoBox(page, f, 40, row2Top, boxW, "Storage Season", season.name);
  infoBox(page, f, 40 + boxW + 6, row2Top, boxW, "Packet Quantity", `${bond.packetCount} packets Ã— ${Number(bond.packetWeightKg)} kg`);
  infoBox(page, f, 40 + (boxW + 6) * 2, row2Top, boxW, "Total Weight", `${Number(bond.totalWeightKg).toLocaleString("en-IN")} kg`);
  infoBox(page, f, 40 + (boxW + 6) * 3, row2Top, boxW, "Storage Location", `${placement}${bond.locationId ? "" : ""}`);

  // Charges table
  let y = row2Top - 64;
  T(page, "STORAGE CHARGES & PAYMENT SUMMARY", 40, y, 8, f.bold, C.blue);
  T(page, inv ? `Invoice ${inv.invoiceNumber}` : "Invoice pending", W - 40, y, 7.5, f.regular, C.slate, { align: "right", width: 180 });
  y -= 10;
  const tableW = W - 80;
  const cols = [40, 300, 150, 105];
  const headerH = 19;
  page.drawRectangle({ x: 40, y: y - headerH, width: tableW, height: headerH, color: C.navy });
  ["PARTICULARS", "BASIS", "AMOUNT (INR)"].forEach((label, i) => {
    T(page, label, cols[i] + 9, y - 13, 7, f.bold, C.white, { align: i === 2 ? "right" : "left", width: i === 2 ? cols[i + 1] - 18 : undefined });
  });
  y -= headerH;
  const chargeRows: [string, string, string][] = [
    ["Potato storage charges", `${bond.packetCount} packets Ã— Rs. ${Number(bond.storageRate).toFixed(2)}`, money(bond.storageCharges)],
    ["Less: discount / concession", "Approved adjustment", `- ${money(bond.discount)}`],
    ...(inv ? [["GST / applicable tax", `${Number(inv.taxRate).toFixed(2)}%`, money(inv.taxAmount)] as [string, string, string]] : []),
    ["Invoice total", inv?.invoiceNumber ?? "-", money(inv?.totalAmount ?? Number(bond.storageCharges) - Number(bond.discount))],
    ["Advance received at registration", bond.advanceAmount > 0 ? "Recorded against invoice" : "No advance", money(bond.advanceAmount)],
    ["Total paid to date", "All receipts", money(inv?.paidAmount ?? 0)],
  ];
  for (let i = 0; i < chargeRows.length; i++) {
    const [a, b, c] = chargeRows[i];
    const rh = 21;
    if (i % 2 === 1) page.drawRectangle({ x: 40, y: y - rh, width: tableW, height: rh, color: C.light });
    solid(page, y - rh, 40, W - 40, C.border, 0.5);
    T(page, a, cols[0] + 9, y - 14, 8.3, f.bold, C.ink);
    T(page, b, cols[1] + 9, y - 14, 8, f.regular, C.slate);
    T(page, c, cols[2] + 9, y - 14, 8.3, f.bold, C.ink, { align: "right", width: cols[3] - 18 });
    y -= rh;
  }
  // Outstanding bar
  const outstanding = inv?.balanceAmount ?? Math.max(0, Number(bond.storageCharges) - Number(bond.discount) - Number(bond.advanceAmount));
  y -= 12;
  page.drawRectangle({ x: 40, y: y - 36, width: tableW, height: 36, color: outstanding > 0.004 ? C.amberSoft : C.greenSoft, borderColor: outstanding > 0.004 ? rgb(0.95, 0.82, 0.55) : rgb(0.7, 0.9, 0.8), borderWidth: 0.7 });
  T(page, "OUTSTANDING BALANCE", 54, y - 22, 8.5, f.bold, C.navy);
  T(page, money(outstanding), W - 54, y - 24, 13, f.bold, outstanding > 0.004 ? C.amber : C.green, { align: "right", width: 200 });
  y -= 54;

  T(page, "TERMS & CONDITIONS", 40, y, 7.5, f.bold, C.slate);
  y = paragraph(page, company(st).terms, 40, y - 5, tableW, 7, f.regular, C.slate, 9.5, 5);
  y -= 14;

  if (bond.remarks) {
    T(page, "Remarks: ", 40, y, 7.3, f.bold, C.slate);
    paragraph(page, bond.remarks, 78, y + 7, tableW - 38, 7.3, f.italic, C.slate, 9.5, 2);
  }

  const sigY = 82;
  solid(page, sigY + 22, 40, 210, C.slate, 0.8);
  T(page, "Farmer / Authorised Representative", 40, sigY + 11, 7.5, f.regular, C.slate);
  solid(page, sigY + 22, W - 210, W - 40, C.slate, 0.8);
  T(page, "For " + company(st).name, W - 210, sigY + 11, 7.5, f.regular, C.slate);
  T(page, `Place: ${farmer.district || "Bareilly"}  Â·  Date: ${formatDate(bond.depositDate)}`, 40, sigY - 4, 7, f.regular, C.slate);
  T(page, "This bond is governed by the terms printed above and the records of the cold storage.", 40, 44, 6.5, f.regular, C.slate);

  addFooters(doc, f, `Bond ${bond.bondNumber} Â· ${farmer.fullName} Â· Season ${season.name}`);
  return doc.save();
}
/* ============================= RECEIPT PDF ============================== */
export async function buildReceiptPdf(db: DB, receiptId: number, format: "a4" | "thermal" = "a4"): Promise<Uint8Array> {
  const [receipt] = await db.select().from(receipts).where(eq(receipts.id, receiptId)).limit(1);
  if (!receipt) throw new AppError(404, "Receipt not found");
  const [farmer] = receipt.farmerId ? await db.select().from(farmers).where(eq(farmers.id, receipt.farmerId)).limit(1) : [];
  const [bond] = receipt.bondId ? await db.select().from(bonds).where(eq(bonds.id, receipt.bondId)).limit(1) : [];
  const [payment] = receipt.paymentId ? await db.select().from(payments).where(eq(payments.id, receipt.paymentId)).limit(1) : [];
  const [st] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const c = company(st);
  const label = RECEIPT_LABELS[receipt.type] ?? "Payment Receipt";
  const amount = Number(receipt.amount);
  const qrText = `COLDERP|RECEIPT|${receipt.receiptNumber}|${amount.toFixed(2)}`;

  if (format === "thermal") {
    const { doc, fonts: f } = await initDoc(`Receipt ${receipt.receiptNumber}`, label, [226, 790]);
    const page = doc.addPage([226, 790]);
    const W = 226;
    const cx = 14;
    const cw = W - 28;
    let y = 756;
    T(page, c.name, cx, y, 13, f.bold, C.navy, { align: "center", width: cw });
    y -= 13;
    T(page, c.tagline, cx, y, 6.5, f.regular, C.slate, { align: "center", width: cw });
    y -= 10;
    y = paragraph(page, c.address, cx, y + 8, cw, 6.5, f.regular, C.slate, 8.5, 3, "center") - 2;
    T(page, `GSTIN: ${c.gstin || "-"}  |  ${c.phone}`, cx, y, 6.2, f.regular, C.slate, { align: "center", width: cw });
    y -= 10;
    dashed(page, y, cx, W - cx, C.slate);
    y -= 16;
    T(page, label.toUpperCase(), cx, y, 9.5, f.bold, C.navy, { align: "center", width: cw });
    y -= 12;
    T(page, `Receipt No: ${receipt.receiptNumber}`, cx, y, 7.4, f.bold, C.ink);
    y -= 11;
    T(page, `Date: ${formatDateTime(receipt.transactionDate)}`, cx, y, 7.4, f.regular, C.ink);
    y -= 8;
    dashed(page, y, cx, W - cx, C.slate);
    y -= 14;
    T(page, "RECEIVED FROM", cx, y, 6, f.bold, C.slate);
    y -= 12;
    T(page, farmer?.fullName ?? "Walk-in / Other", cx, y, 9.5, f.bold, C.navy);
    y -= 11;
    T(page, `Farmer ID: ${farmer?.farmerCode ?? "-"}  |  Mobile: ${farmer?.mobile ?? "-"}`, cx, y, 6.8, f.regular, C.ink);
    if (farmer?.village || farmer?.district) {
      y -= 9;
      T(page, `${[farmer?.village, farmer?.district].filter(Boolean).join(", ")}`, cx, y, 6.8, f.regular, C.ink, { maxWidth: cw });
    }
    if (bond) {
      y -= 10;
      T(page, `Bond: ${bond.bondNumber}  |  ${bond.variety}`, cx, y, 6.8, f.regular, C.ink);
    }
    y -= 10;
    dashed(page, y, cx, W - cx, C.slate);
    y -= 14;
    T(page, "DESCRIPTION", cx, y, 6, f.bold, C.slate);
    y -= 11;
    y = paragraph(page, receipt.description ?? label, cx, y + 7, cw, 7.2, f.regular, C.ink, 9.6, 6) - 4;
    y -= 8;
    page.drawRectangle({ x: cx, y: y - 36, width: cw, height: 36, color: C.blueSoft, borderColor: rgb(0.78, 0.85, 0.98), borderWidth: 0.6 });
    T(page, "AMOUNT", cx + 9, y - 12, 6, f.bold, C.slate);
    T(page, money(amount), cx + 9, y - 28, 14, f.bold, C.navy);
    y -= 48;
    T(page, `Payment method: ${(receipt.paymentMethod || "-").replace(/_/g, " ")}`, cx, y, 7, f.regular, C.ink);
    if (payment?.reference) { y -= 10; T(page, `Reference: ${payment.reference}`, cx, y, 7, f.regular, C.ink, { maxWidth: cw }); }
    if (farmer?.mobile) { y -= 10; T(page, `Farmer mobile: ${farmer.mobile}`, cx, y, 7, f.regular, C.ink); }
    y -= 12;
    dashed(page, y, cx, W - cx, C.slate);
    y -= 12;
    const qr = await qrImage(doc, qrText);
    page.drawImage(qr, { x: (W - 58) / 2, y: y - 58, width: 58, height: 58 });
    y -= 66;
    T(page, "Scan to verify receipt", cx, y, 5.8, f.regular, C.slate, { align: "center", width: cw });
    y -= 14;
    T(page, "Authorised Signatory", cx, y, 7, f.bold, C.navy, { align: "right", width: cw });
    solid(page, y + 8, W - 100, W - cx, C.slate, 0.6);
    y -= 14;
    T(page, "Thank you for storing with us.", cx, y, 6.5, f.italic, C.slate, { align: "center", width: cw });
    y -= 10;
    T(page, "Goods are stored at owner's risk.", cx, y, 5.8, f.regular, C.slate, { align: "center", width: cw });
    return doc.save();
  }

  // A4 receipt
  const { doc, fonts: f } = await initDoc(`Receipt ${receipt.receiptNumber}`, label);
  const page = doc.addPage(A4);
  const W = page.getWidth();
  let y = drawA4Header(page, f, st, label.toUpperCase(), `Receipt No. ${receipt.receiptNumber}`);
  const innerW = W - 80;

  // Meta strip
  box(page, 40, y - 48, innerW, 48, C.blueSoft, rgb(0.78, 0.85, 0.98));
  const metaCols = [40, 195, 350, 455];
  const metaVals = [
    ["RECEIPT NUMBER", receipt.receiptNumber],
    ["TRANSACTION DATE", formatDateTime(receipt.transactionDate)],
    ["PAYMENT METHOD", (receipt.paymentMethod || "-").replace(/_/g, " ")],
    ["AMOUNT RECEIVED", money(amount)],
  ];
  metaVals.forEach(([l, v], i) => {
    T(page, l, metaCols[i] + 12, y - 17, 6, f.bold, C.slate);
    T(page, v, metaCols[i] + 12, y - 34, i === 3 ? 11.5 : 8.5, f.bold, C.navy, { maxWidth: i === 3 ? 112 : 170 });
  });
  y -= 66;

  // Party + bond card
  box(page, 40, y - 92, innerW, 92, C.light);
  T(page, "RECEIVED WITH THANKS FROM", 54, y - 17, 6.5, f.bold, C.blue);
  T(page, farmer?.fullName ?? "Walk-in / Other", 54, y - 36, 14, f.bold, C.navy);
  T(page, `Farmer ID: ${farmer?.farmerCode ?? "-"}   Â·   Mobile: ${farmer?.mobile ?? "-"}`, 54, y - 52, 8.2, f.regular, C.ink);
  T(page, `${farmer?.address || [farmer?.village, farmer?.postOffice, farmer?.district, farmer?.state, farmer?.pinCode].filter(Boolean).join(", ") || "-"}`, 54, y - 66, 7.8, f.regular, C.slate, { maxWidth: innerW - 210 });
  T(page, farmer?.bankName ? `Bank: ${farmer.bankName}${farmer.accountNumber ? ` Â· A/c ${farmer.accountNumber}` : ""}` : "", 54, y - 80, 7.5, f.regular, C.slate);
  if (bond) {
    T(page, `BOND DETAILS`, W - 210, y - 17, 6.5, f.bold, C.blue);
    T(page, bond.bondNumber, W - 210, y - 34, 10.5, f.bold, C.navy);
    T(page, `${bond.variety}  Â·  ${bond.packetCount} packets`, W - 210, y - 49, 8, f.regular, C.ink);
    T(page, `Status: ${STATUS_LABELS[bond.status] ?? bond.status}`, W - 210, y - 63, 8, f.regular, C.slate);
  }
  y -= 110;

  // Particulars table
  T(page, "PAYMENT PARTICULARS", 40, y, 8, f.bold, C.blue);
  y -= 10;
  const rows: [string, string][] = [
    ["Receipt type", label],
    ["Description", receipt.description ?? label],
    ...(payment ? [["Internal payment number", payment.paymentNumber] as [string, string]] : []),
    ...(payment?.reference ? [["Payment reference", payment.reference] as [string, string]] : []),
    ["Amount in words", amountInWords(amount)],
  ];
  const tableW = innerW;
  page.drawRectangle({ x: 40, y: y - 20, width: tableW, height: 20, color: C.navy });
  T(page, "PARTICULARS", 52, y - 14, 7, f.bold, C.white);
  T(page, "DETAILS", 240, y - 14, 7, f.bold, C.white);
  y -= 20;
  for (let i = 0; i < rows.length; i++) {
    const [a, b] = rows[i];
    const lines = wrapText(b, f.regular, 8.2, tableW - 225).slice(0, 3);
    const rh = Math.max(26, lines.length * 11 + 13);
    if (i % 2 === 1) page.drawRectangle({ x: 40, y: y - rh, width: tableW, height: rh, color: C.light });
    solid(page, y, 40, W - 40, C.border, 0.5);
    T(page, a, 52, y - 16, 8, f.bold, C.ink);
    lines.forEach((line, li) => T(page, line, 240, y - 16 - li * 11, 8.2, f.regular, C.ink));
    y -= rh;
  }
  solid(page, y, 40, W - 40, C.border, 0.8);
  y -= 34;
  box(page, 40, y - 54, 250, 54, C.greenSoft, rgb(0.7, 0.9, 0.8));
  T(page, "AMOUNT RECEIVED", 54, y - 17, 7, f.bold, C.slate);
  T(page, money(amount), 54, y - 41, 20, f.bold, C.green);
  const qr = await qrImage(doc, qrText);
  page.drawImage(qr, { x: W - 40 - 82, y: y - 54, width: 82, height: 82 });
  T(page, "Scan to verify", W - 40 - 150, y - 72, 6.5, f.regular, C.slate, { align: "right", width: 60 });

  solid(page, 116, W - 230, W - 40, C.slate, 0.8);
  T(page, `For ${c.name}`, W - 230, 104, 8, f.regular, C.slate);
  T(page, "Authorised Signatory", W - 230, 92, 7.5, f.bold, C.navy);
  T(page, `Place: ${farmer?.district || "Bareilly"}  Â·  Date: ${formatDate(receipt.transactionDate)}`, 40, 102, 7.5, f.regular, C.slate);
  T(page, c.terms ? "Subject to terms and conditions of storage." : "", 40, 90, 7, f.regular, C.slate);
  addFooters(doc, f, `Receipt ${receipt.receiptNumber} Â· ${farmer?.fullName ?? ""}`);
  return doc.save();
}
/* ============================ INVOICE PDF =============================== */
export async function buildInvoicePdf(db: DB, invoiceId: number): Promise<Uint8Array> {
  const [row] = await db
    .select({ invoice: invoices, farmer: farmers, bondNumber: bonds.bondNumber, bondVariety: bonds.variety, bondPackets: bonds.packetCount, seasonName: seasons.name })
    .from(invoices)
    .innerJoin(farmers, eq(invoices.farmerId, farmers.id))
    .leftJoin(bonds, eq(invoices.bondId, bonds.id))
    .leftJoin(seasons, eq(invoices.seasonId, seasons.id))
    .where(eq(invoices.id, invoiceId))
    .limit(1);
  if (!row) throw new AppError(404, "Invoice not found");
  const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, invoiceId));
  const payRows = await db.select().from(payments).where(eq(payments.invoiceId, invoiceId)).orderBy(payments.id);
  const [st] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const c = company(st);
  const { invoice, farmer } = row;

  const { doc, fonts: f } = await initDoc(`Invoice ${invoice.invoiceNumber}`, "Potato storage invoice");
  let page = doc.addPage(A4);
  const W = page.getWidth();
  let y = drawA4Header(page, f, st, invoice.status === "cancelled" ? "CANCELLED INVOICE" : "TAX INVOICE", `Invoice No. ${invoice.invoiceNumber}`);

  const metaBoxW = (W - 80 - 18) / 4;
  infoBox(page, f, 40, y, metaBoxW, "Invoice Number", invoice.invoiceNumber, { accent: true });
  infoBox(page, f, 40 + (metaBoxW + 6), y, metaBoxW, "Invoice Date", formatDate(invoice.invoiceDate));
  infoBox(page, f, 40 + (metaBoxW + 6) * 2, y, metaBoxW, "Due Date", formatDate(invoice.dueDate));
  infoBox(page, f, 40 + (metaBoxW + 6) * 3, y, metaBoxW, "Status", STATUS_LABELS[invoice.status] ?? invoice.status, { accent: true });
  y -= 56;

  // Bill to + storage details
  const half = (W - 80 - 10) / 2;
  box(page, 40, y - 86, half, 86, C.light);
  T(page, "BILL TO", 52, y - 17, 6.8, f.bold, C.blue);
  T(page, farmer.fullName, 52, y - 35, 12.5, f.bold, C.navy);
  T(page, `Farmer ID: ${farmer.farmerCode}  Â·  Mobile: ${farmer.mobile}`, 52, y - 50, 7.8, f.regular, C.ink);
  T(page, [farmer.village, farmer.postOffice, farmer.district, farmer.state, farmer.pinCode].filter(Boolean).join(", ") || "-", 52, y - 63, 7.6, f.regular, C.slate, { maxWidth: half - 24 });
  T(page, "GSTIN: Not applicable (individual farmer)  Â·  Identity document: on file", 52, y - 76, 7.4, f.regular, C.slate);
  box(page, 40 + half + 10, y - 86, half, 86, C.light);
  T(page, "STORAGE / BOND DETAILS", 52 + half + 10, y - 17, 6.8, f.bold, C.blue);
  T(page, row.bondNumber ? `Bond ${row.bondNumber}` : "General invoice", 52 + half + 10, y - 35, 10.5, f.bold, C.navy);
  T(page, `${row.bondVariety ?? "-"}${row.bondPackets ? `  Â·  ${row.bondPackets} packets` : ""}`, 52 + half + 10, y - 50, 7.8, f.regular, C.ink);
  T(page, `Season: ${row.seasonName ?? "-"}`, 52 + half + 10, y - 63, 7.8, f.regular, C.slate);
  T(page, `Due date: ${formatDate(invoice.dueDate)}`, 52 + half + 10, y - 76, 7.6, f.regular, C.slate);
  y -= 104;

  // Items table
  T(page, "BILL DETAILS", 40, y, 8, f.bold, C.blue);
  y -= 9;
  const colX = [40, 68, 372, 424, 494, W - 40];
  const drawItemsHeader = (pg: PDFPage, top: number) => {
    pg.drawRectangle({ x: 40, y: top - 20, width: W - 80, height: 20, color: C.navy });
    ["#", "DESCRIPTION", "QTY", "RATE", "AMOUNT"].forEach((h, i) => {
      T(pg, h, colX[i] + 6, top - 13.5, 7, f.bold, C.white, { align: i >= 2 ? "right" : "left", width: i >= 2 ? colX[i + 1] - colX[i] - 12 : undefined });
    });
    return top - 20;
  };
  y = drawItemsHeader(page, y);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const descLines = wrapText(it.description, f.regular, 8, colX[2] - colX[1] - 14).slice(0, 2);
    const rh = Math.max(24, descLines.length * 10.5 + 12);
    if (y - rh < 150) {
      page = doc.addPage(A4);
      y = drawA4Header(page, f, st, "TAX INVOICE (continued)", `Invoice No. ${invoice.invoiceNumber}`);
      y = drawItemsHeader(page, y);
    }
    if (i % 2 === 1) page.drawRectangle({ x: 40, y: y - rh, width: W - 80, height: rh, color: C.light });
    solid(page, y - rh, 40, W - 40, C.border, 0.5);
    T(page, i + 1, colX[0] + 6, y - 15, 7.8, f.regular, C.slate);
    descLines.forEach((ln, li) => T(page, ln, colX[1] + 1, y - 15 - li * 10.5, 8, f.regular, C.ink));
    T(page, Number(it.quantity).toLocaleString("en-IN"), colX[3] - 6, y - 15, 8, f.regular, C.ink, { align: "right" });
    T(page, Number(it.rate).toFixed(2), colX[4] - 6, y - 15, 8, f.regular, C.ink, { align: "right" });
    T(page, Number(it.amount).toFixed(2), colX[5] - 8, y - 15, 8, f.bold, C.ink, { align: "right" });
    y -= rh;
  }
  y -= 14;

  // Totals block (right) + payment history (left)
  if (y < 210) {
    page = doc.addPage(A4);
    y = drawA4Header(page, f, st, "TAX INVOICE (continued)", `Invoice No. ${invoice.invoiceNumber}`);
  }
  const totalsRows: [string, string, boolean?][] = [
    ["Subtotal", Number(invoice.subtotal).toFixed(2)],
    ["Discount", `- ${Number(invoice.discount).toFixed(2)}`],
    ["Taxable amount", Number(invoice.taxableAmount).toFixed(2)],
    [`GST / Tax (${Number(invoice.taxRate).toFixed(2)}%)`, Number(invoice.taxAmount).toFixed(2)],
    ["Invoice total", Number(invoice.totalAmount).toFixed(2), true],
    ["Amount paid", Number(invoice.paidAmount).toFixed(2)],
    ["Balance due", Number(invoice.balanceAmount).toFixed(2), true],
  ];
  const tX = W - 40 - 220;
  const tW = 220;
  let ty = y;
  for (let i = 0; i < totalsRows.length; i++) {
    const [label, val, strong] = totalsRows[i];
    if (strong) {
      page.drawRectangle({ x: tX, y: ty - 22, width: tW, height: 22, color: i === totalsRows.length - 1 ? C.greenSoft : C.blueSoft });
    }
    solid(page, ty - 22, tX, tX + tW, C.border, 0.4);
    T(page, label, tX + 8, ty - 15, strong ? 8.6 : 8, strong ? f.bold : f.regular, strong ? C.navy : C.slate);
    T(page, `Rs. ${val}`, tX + tW - 8, ty - 15, strong ? 9.5 : 8.3, strong ? f.bold : f.regular, strong ? C.navy : C.ink, { align: "right" });
    ty -= 22;
  }
  const leftW = tX - 40 - 16;
  T(page, "AMOUNT IN WORDS", 40, y - 10, 6.5, f.bold, C.slate);
  paragraph(page, amountInWords(Number(invoice.totalAmount)), 40, y - 14, leftW, 8, f.italic, C.ink, 11, 2);
  if (payRows.length) {
    T(page, "PAYMENT HISTORY", 40, y - 54, 6.5, f.bold, C.slate);
    let py = y - 64;
    payRows.slice(0, 5).forEach((p) => {
      T(page, `${formatDate(p.paymentDate)} Â· ${p.paymentNumber} (${p.method.replace(/_/g, " ")})`, 40, py - 10, 7.2, f.regular, C.slate, { maxWidth: leftW - 70 });
      T(page, money(p.amount), 40 + leftW, py - 10, 7.4, f.bold, C.ink, { align: "right" });
      py -= 12;
    });
  }
  y = Math.min(ty, y - 100) - 12;

  if (y < 150) {
    page = doc.addPage(A4);
    y = drawA4Header(page, f, st, "TAX INVOICE (continued)", `Invoice No. ${invoice.invoiceNumber}`);
  }
  T(page, "TERMS & NOTES", 40, y, 7.2, f.bold, C.slate);
  paragraph(page, invoice.notes ? `${invoice.notes}. ${c.terms}` : c.terms, 40, y - 5, W - 80, 6.8, f.regular, C.slate, 9, 3);
  solid(page, 104, W - 220, W - 40, C.slate, 0.8);
  T(page, `For ${c.name}`, W - 220, 92, 8, f.regular, C.slate);
  T(page, "Authorised Signatory", W - 220, 80, 7.5, f.bold, C.navy);

  addFooters(doc, f, `Invoice ${invoice.invoiceNumber} Â· ${farmer.fullName}`);
  return doc.save();
}
/* ============================ GATE PASS PDF ============================= */
export async function buildGatePassPdf(db: DB, gateId: number, format: "a4" | "thermal" = "a4"): Promise<Uint8Array> {
  const [row] = await db
    .select({ gate: gateEntries, farmerName: farmers.fullName, farmerCode: farmers.farmerCode, farmerMobile: farmers.mobile, bondNumber: bonds.bondNumber })
    .from(gateEntries)
    .leftJoin(farmers, eq(gateEntries.farmerId, farmers.id))
    .leftJoin(bonds, eq(gateEntries.bondId, bonds.id))
    .where(eq(gateEntries.id, gateId))
    .limit(1);
  if (!row) throw new AppError(404, "Gate entry not found");
  const { gate } = row;
  const [st] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const c = company(st);
  const statusLabel = STATUS_LABELS[gate.status] ?? gate.status;
  const purposeLabel = gate.purpose.charAt(0).toUpperCase() + gate.purpose.slice(1);
  const billAmount = Number(gate.billAmount ?? 0);
  const partyLabel = gate.vendorName
    ? row.farmerName && gate.vendorName !== row.farmerName
      ? `${gate.vendorName} (Farmer: ${row.farmerName})`
      : gate.vendorName
    : row.farmerName
      ? `${row.farmerName} (${row.farmerCode})`
      : "-";
  const upiUri =
    billAmount > 0 && st?.upiId
      ? `upi://pay?pa=${encodeURIComponent(st.upiId)}&pn=${encodeURIComponent(c.name.slice(0, 50))}&am=${billAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`${gate.gateNumber} ${gate.vehicleNumber}`)}`
      : null;

  if (format === "thermal") {
    const H = upiUri ? 720 : 650;
    const { doc, fonts: f } = await initDoc(`Gate Pass ${gate.gateNumber}`, "Gate pass", [226, H]);
    const page = doc.addPage([226, H]);
    const W = 226;
    const cx = 14;
    const cw = W - 28;
    let y = H - 28;
    T(page, c.name, cx, y, 12.5, f.bold, C.navy, { align: "center", width: cw });
    y -= 12;
    T(page, c.tagline, cx, y, 6.3, f.regular, C.slate, { align: "center", width: cw });
    y -= 9;
    y = paragraph(page, c.address, cx, y + 6, cw, 6.2, f.regular, C.slate, 8, 2, "center");
    y -= 8;
    dashed(page, y, cx, W - cx, C.slate);
    y -= 17;
    T(page, "GATE PASS", cx, y, 11, f.bold, C.navy, { align: "center", width: cw });
    y -= 13;
    T(page, `${gate.gateNumber}  Â·  ${statusLabel.toUpperCase()}`, cx, y, 8, f.bold, gate.status === "inside" ? C.green : C.slate, { align: "center", width: cw });
    y -= 14;
    const addPair = (label: string, value: string) => {
      T(page, label.toUpperCase(), cx, y, 5.8, f.bold, C.slate);
      y -= 10;
      const end = paragraph(page, value, cx, y + 6, cw, 8.5, f.bold, C.navy, 11, 2);
      y = end - 7;
    };
    addPair("Vehicle", gate.vehicleNumber);
    addPair("Driver", `${gate.driverName || "-"}  Â·  ${gate.driverMobile || "-"}`);
    addPair("Purpose of entry", `${purposeLabel}${gate.packetCount ? ` Â· ${gate.packetCount} packets` : ""}`);
    addPair("Farmer / Vendor", partyLabel);
    if (row.bondNumber) addPair("Bond reference", row.bondNumber);
    if (billAmount > 0) addPair("Bill charges", `Rs. ${billAmount.toFixed(2)} (${(gate.paymentStatus ?? "pending").toUpperCase()})`);
    addPair("Verification", gate.verificationStatus === "verified" ? "VERIFIED" : "PENDING VERIFICATION");
    addPair("Entry", formatDateTime(gate.entryAt));
    addPair("Exit", gate.exitAt ? formatDateTime(gate.exitAt) : "Not exited yet");
    addPair("Security staff", gate.securityStaff || "-");
    if (gate.remarks) addPair("Remarks", gate.remarks);
    dashed(page, y, cx, W - cx, C.slate);
    y -= 12;
    const qr = await qrImage(doc, `COLDERP|GATE|${gate.gateNumber}`);
    if (upiUri) {
      const upiQr = await qrImage(doc, upiUri);
      page.drawImage(qr, { x: cx + 12, y: y - 56, width: 56, height: 56 });
      page.drawImage(upiQr, { x: W - cx - 68, y: y - 56, width: 56, height: 56 });
      y -= 64;
      T(page, "GATE PASS QR", cx + 8, y, 5.5, f.bold, C.navy, { align: "center", width: 64 });
      T(page, "SCAN TO PAY UPI", W - cx - 72, y, 5.5, f.bold, C.blue, { align: "center", width: 64 });
      y -= 12;
    } else {
      page.drawImage(qr, { x: (W - 52) / 2, y: y - 52, width: 52, height: 52 });
      y -= 60;
    }
    T(page, "Authorised Gate Security", cx, y, 7, f.bold, C.navy, { align: "center", width: cw });
    y -= 11;
    T(page, "Vehicle must carry this gate pass at exit.", cx, y, 5.8, f.regular, C.slate, { align: "center", width: cw });
    return doc.save();
  }

  const { doc, fonts: f } = await initDoc(`Gate Pass ${gate.gateNumber}`, "Truck gate pass");
  const page = doc.addPage(A4);
  const W = page.getWidth();
  let y = drawA4Header(page, f, st, "GATE PASS", `Gate Pass No. ${gate.gateNumber}`);
  const bw = (W - 80 - 18) / 4;
  infoBox(page, f, 40, y, bw, "Gate Pass Number", gate.gateNumber, { accent: true });
  infoBox(page, f, 40 + bw + 6, y, bw, "Entry Status", statusLabel, { accent: true });
  infoBox(page, f, 40 + (bw + 6) * 2, y, bw, "Purpose", purposeLabel);
  infoBox(page, f, 40 + (bw + 6) * 3, y, bw, "Packet Quantity", String(gate.packetCount));
  y -= 62;

  const qr = await qrImage(doc, `COLDERP|GATE|${gate.gateNumber}`);
  const leftW = W - 80 - 122;
  box(page, 40, y - 112, leftW, 112, C.light);
  T(page, "VEHICLE & DRIVER", 54, y - 17, 6.8, f.bold, C.blue);
  T(page, gate.vehicleNumber, 54, y - 38, 17, f.bold, C.navy);
  T(page, `Driver: ${gate.driverName || "-"}   Â·   Mobile: ${gate.driverMobile || "-"}`, 54, y - 55, 9, f.regular, C.ink);
  T(page, `Security staff: ${gate.securityStaff || "-"}`, 54, y - 71, 8.3, f.regular, C.ink);
  T(page, `Entry: ${formatDateTime(gate.entryAt)}`, 54, y - 86, 8.3, f.regular, C.ink);
  T(page, `Exit: ${gate.exitAt ? formatDateTime(gate.exitAt) : "Not exited yet"}`, 54, y - 100, 8.3, f.regular, C.ink);
  const qrX = 40 + leftW + 10;
  box(page, qrX, y - 112, 112, 112, C.white);
  page.drawImage(qr, { x: qrX + 12, y: y - 94, width: 88, height: 88 });
  T(page, gate.gateNumber, qrX, y - 106, 6.8, f.bold, C.navy, { align: "center", width: 112 });
  y -= 130;

  box(page, 40, y - 92, upiUri ? W - 80 - 122 : W - 80, 92, C.light);
  T(page, "FARMER / VENDOR, BOND & CHARGES", 54, y - 17, 6.8, f.bold, C.blue);
  T(page, partyLabel, 54, y - 37, 11.5, f.bold, C.navy);
  T(page, `Mobile: ${row.farmerMobile || "-"}   Â·   Bond: ${row.bondNumber || "-"}`, 54, y - 54, 8.6, f.regular, C.ink);
  T(page, `Bill Charges: Rs. ${billAmount.toFixed(2)} (${(gate.paymentStatus ?? "pending").toUpperCase()})   Â·   Gate Verify: ${gate.verificationStatus === "verified" ? "VERIFIED" : "PENDING"}`, 54, y - 69, 8.4, f.bold, gate.verificationStatus === "verified" ? C.green : C.navy);
  T(page, gate.remarks ? `Remarks: ${gate.remarks}` : "No remarks recorded.", 54, y - 83, 8.0, f.regular, C.slate, { maxWidth: upiUri ? W - 220 : W - 110 });
  if (upiUri) {
    const upiQr = await qrImage(doc, upiUri);
    const upiX = 40 + (W - 80 - 122) + 10;
    box(page, upiX, y - 92, 112, 92, C.white);
    page.drawImage(upiQr, { x: upiX + 20, y: y - 74, width: 72, height: 72 });
    T(page, `UPI PAY Rs.${billAmount.toFixed(0)}`, upiX, y - 86, 6.4, f.bold, C.blue, { align: "center", width: 112 });
  }
  y -= 114;

  T(page, "GATE INSTRUCTIONS", 40, y, 8, f.bold, C.blue);
  y = paragraph(
    page,
    "1. This gate pass is valid only for the vehicle, driver and purpose recorded above.  2. Entry and exit must be recorded by security staff at the gate desk.  3. Any discrepancy in packet quantity, weight or vehicle number must be reported to the Warehouse Supervisor before movement.  4. The vehicle must surrender this pass at exit after completion of loading or unloading.",
    40, y - 6, W - 80, 8, f.regular, C.slate, 11.5, 5,
  );
  solid(page, 112, W - 230, W - 40, C.slate, 0.8);
  T(page, `For ${c.name}`, W - 230, 100, 8, f.regular, C.slate);
  T(page, "Authorised Security / Warehouse", W - 230, 88, 7.5, f.bold, C.navy);
  T(page, `Gate pass generated on ${formatDate(new Date())}`, 40, 98, 7.5, f.regular, C.slate);
  addFooters(doc, f, `Gate pass ${gate.gateNumber} Â· ${gate.vehicleNumber}`);
  return doc.save();
}
/* ============================ REPORT PDF ================================ */
export async function buildReportPdf(result: ReportResult): Promise<Uint8Array> {
  const { doc, fonts: f } = await initDoc(result.title, result.description, A4L);
  const W = A4L[0];
  const H = A4L[1];
  const margin = 30;
  const contentW = W - margin * 2;
  const MAX_ROWS = 250;
  const rows = result.rows.slice(0, MAX_ROWS);
  const chunks: typeof result.columns[] = [];
  for (let i = 0; i < result.columns.length; i += 8) chunks.push(result.columns.slice(i, i + 8));

  const newPage = () => doc.addPage(A4L);
  let page = newPage();
  let y = H - 34;

  // Brand header
  page.drawRectangle({ x: 0, y: H - 64, width: W, height: 64, color: C.navy });
  page.drawRectangle({ x: 0, y: H - 67, width: W, height: 3, color: C.green });
  page.drawCircle({ x: 44, y: H - 32, size: 15, color: C.blue });
  T(page, "H", 37.5, H - 37, 15, f.bold, C.white);
  T(page, "HIMALAYA COLD STORAGE", 68, H - 27, 12.5, f.bold, C.white);
  T(page, result.title, 68, H - 45, 14, f.bold, C.white);
  T(page, `Generated ${formatDateTime(result.generatedAt)}`, W - margin, H - 28, 7.5, f.regular, rgb(0.82, 0.88, 0.98), { align: "right", width: 260 });
  const period = `${result.filters.from ? formatDate(result.filters.from) : "Beginning"} to ${result.filters.to ? formatDate(result.filters.to) : "date"}`;
  T(page, `Period: ${period}  Â·  ${result.rows.length.toLocaleString("en-IN")} rows`, W - margin, H - 42, 7.5, f.regular, rgb(0.82, 0.88, 0.98), { align: "right", width: 320 });
  y = H - 84;

  // Summary boxes
  const sumItems = result.summary.slice(0, 8);
  if (sumItems.length) {
    const perRow = Math.min(4, sumItems.length);
    const bw = (contentW - (perRow - 1) * 8) / perRow;
    sumItems.forEach((s, i) => {
      const col = i % perRow;
      const row = Math.floor(i / perRow);
      if (row > 0 && col === 0) y -= 50;
      const bx = margin + col * (bw + 8);
      box(page, bx, y - 42, bw, 42, C.light);
      T(page, s.label.toUpperCase(), bx + 9, y - 15, 6.2, f.bold, C.slate, { maxWidth: bw - 18 });
      T(page, formatVal(s.value, s.format), bx + 9, y - 32, 11, f.bold, C.navy, { maxWidth: bw - 18 });
    });
    y -= 58;
  }
  if (result.rows.length > MAX_ROWS) {
    T(page, `PDF shows the first ${MAX_ROWS} of ${result.rows.length.toLocaleString("en-IN")} rows. Export Excel for the full data set.`, margin, y, 7.5, f.italic, C.amber);
    y -= 14;
  } else {
    y -= 4;
  }

  for (let ci = 0; ci < chunks.length; ci++) {
    const cols = chunks[ci];
    if (ci > 0) {
      page = newPage();
      y = H - 72;
    }
    // weights
    const weights = cols.map((c) => (c.format === "text" || !c.format ? 1.25 : c.format === "date" || c.format === "datetime" ? 1.0 : 0.95));
    const totalW = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / totalW) * contentW);
    const xs: number[] = [];
    let cx = margin;
    widths.forEach((w) => { xs.push(cx); cx += w; });

    if (ci > 0 || chunks.length > 1) {
      T(page, `Columns ${ci * 8 + 1}-${ci * 8 + cols.length} of ${result.columns.length}`, margin, y, 8, f.bold, C.blue);
      y -= 12;
    }
    const drawHeader = () => {
      page.drawRectangle({ x: margin, y: y - 22, width: contentW, height: 22, color: C.navy });
      cols.forEach((col, i) => {
        const label = wrapText(col.label, f.bold, 6.5, widths[i] - 8)[0] ?? col.label;
        T(page, label, xs[i] + (col.align === "right" ? widths[i] - 5 : 5), y - 14, 6.5, f.bold, C.white, { align: col.align === "right" ? "right" : "left" });
      });
      y -= 22;
    };
    drawHeader();

    for (let ri = 0; ri < rows.length; ri++) {
      const row = rows[ri];
      const cellLines = cols.map((col, i) => wrapText(formatVal(row[col.key], col.format), f.regular, 6.8, widths[i] - 9).slice(0, 2));
      const maxLines = Math.max(...cellLines.map((l) => l.length), 1);
      const rh = Math.max(17, maxLines * 8.5 + 7);
      if (y - rh < 40) {
        page = newPage();
        y = H - 50;
        T(page, `${result.title} (continued) Â· columns ${ci * 8 + 1}-${ci * 8 + cols.length}`, margin, y, 8.5, f.bold, C.navy);
        y -= 16;
        drawHeader();
      }
      if (ri % 2 === 1) page.drawRectangle({ x: margin, y: y - rh, width: contentW, height: rh, color: C.light });
      solid(page, y - rh, margin, W - margin, C.border, 0.4);
      cols.forEach((col, i) => {
        cellLines[i].forEach((line, li) => {
          T(page, line, xs[i] + (col.align === "right" ? widths[i] - 5 : 5), y - 11 - li * 8.5, 6.8, f.regular, C.ink, { align: col.align === "right" ? "right" : "left" });
        });
      });
      y -= rh;
    }
    if (rows.length === 0) {
      T(page, "No records match the selected filters.", margin + 4, y - 18, 8.5, f.italic, C.slate);
      y -= 28;
    }
  }

  // Footers on landscape pages
  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    solid(pg, 24, margin, W - margin, C.border, 0.5);
    T(pg, `${result.title} Â· Himalaya Cold Storage ERP`, margin, 14, 6.5, f.regular, C.slate);
    T(pg, `Page ${i + 1} of ${pages.length}`, W - margin, 14, 6.5, f.regular, C.slate, { align: "right", width: 100 });
  });

  return doc.save();
}

/* =========================== BOND CLAIM RECEIPT ========================= */
export async function buildClaimReceiptPdf(db: DB, claimId: number, format: "a4" | "thermal" = "a4"): Promise<Uint8Array> {
  const [row] = await db
    .select({
      claim: bondClaims,
      bondNumber: bonds.bondNumber,
      variety: bonds.variety,
      shedCode: sheds.code,
      shedName: sheds.name,
    })
    .from(bondClaims)
    .innerJoin(bonds, eq(bondClaims.bondId, bonds.id))
    .innerJoin(sheds, eq(bondClaims.shedId, sheds.id))
    .where(eq(bondClaims.id, claimId))
    .limit(1);
  if (!row) throw new AppError(404, "Bond claim not found");
  const { claim } = row;
  const [st] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const c = company(st);
  const due = Math.max(0, Number(claim.totalAmount) - Number(claim.paidAmount));
  const upiUri =
    due > 0 && st?.upiId
      ? `upi://pay?pa=${encodeURIComponent(st.upiId)}&pn=${encodeURIComponent(c.name.slice(0, 50))}&am=${due.toFixed(2)}&cu=INR&tn=${encodeURIComponent(claim.claimNumber)}`
      : null;

  if (format === "thermal") {
    const H = upiUri ? 600 : 510;
    const { doc, fonts: f } = await initDoc(`Claim Receipt ${claim.receiptNumber}`, "Bond claim receipt", [226, H]);
    const page = doc.addPage([226, H]);
    const W = 226;
    const cx = 14;
    const cw = W - 28;
    let y = H - 28;
    T(page, c.name, cx, y, 12, f.bold, C.navy, { align: "center", width: cw });
    y -= 13;
    T(page, "BOND CLAIM RECEIPT", cx, y, 9.5, f.bold, C.blue, { align: "center", width: cw });
    y -= 12;
    T(page, `${claim.receiptNumber} Â· ${claim.claimNumber}`, cx, y, 7.2, f.bold, C.slate, { align: "center", width: cw });
    y -= 10;
    dashed(page, y, cx, W - cx, C.slate);
    y -= 14;
    const addPair = (l: string, v: string) => {
      T(page, l.toUpperCase(), cx, y, 5.8, f.bold, C.slate);
      y -= 10;
      const end = paragraph(page, v, cx, y + 6, cw, 8.2, f.bold, C.navy, 10.5, 2);
      y = end - 6;
    };
    addPair("Bond ID", `${row.bondNumber} (${row.variety})`);
    addPair("Farmer Name", claim.farmerName);
    addPair("Shed Allocated", `Shed ${row.shedCode} Â· ${row.shedName}`);
    addPair("Claimed Packets", `${claim.claimedPackets} pkts @ Rs. ${Number(claim.storageRate).toFixed(2)}`);
    addPair("Total Charge", `Rs. ${Number(claim.totalAmount).toFixed(2)}`);
    addPair("Amount Paid", `Rs. ${Number(claim.paidAmount).toFixed(2)} (${claim.paymentMethod.toUpperCase()})`);
    addPair("Payment Status", `${claim.paymentStatus.toUpperCase()}${due > 0 ? ` Â· Due Rs. ${due.toFixed(2)}` : ""}`);
    addPair("Date", formatDateTime(claim.createdAt));
    if (upiUri) {
      const qr = await qrImage(doc, upiUri);
      page.drawImage(qr, { x: (W - 60) / 2, y: y - 62, width: 60, height: 60 });
      y -= 72;
      T(page, `SCAN UPI TO PAY Rs. ${due.toFixed(2)}`, cx, y, 6, f.bold, C.blue, { align: "center", width: cw });
    }
    return doc.save();
  }

  const { doc, fonts: f } = await initDoc(`Claim Receipt ${claim.receiptNumber}`, "Bond claim receipt");
  const page = doc.addPage(A4);
  const W = page.getWidth();
  let y = drawA4Header(page, f, st, "BOND CLAIM RECEIPT", `Receipt ${claim.receiptNumber}`);
  const bw = (W - 80 - 18) / 4;
  infoBox(page, f, 40, y, bw, "Claim ID", claim.claimNumber, { accent: true });
  infoBox(page, f, 40 + bw + 6, y, bw, "Bond ID", row.bondNumber, { accent: true });
  infoBox(page, f, 40 + (bw + 6) * 2, y, bw, "Shed Allocated", `Shed ${row.shedCode}`);
  infoBox(page, f, 40 + (bw + 6) * 3, y, bw, "Claim Date", formatDate(claim.createdAt));
  y -= 62;

  box(page, 40, y - 124, W - 80, 124, C.light);
  T(page, "CLAIM & STORAGE ALLOCATION DETAILS", 54, y - 18, 7, f.bold, C.blue);
  T(page, `Farmer: ${claim.farmerName}`, 54, y - 38, 12, f.bold, C.navy);
  T(page, `Variety: ${row.variety}   Â·   Shed: Shed ${row.shedCode} (${row.shedName})`, 54, y - 56, 9, f.regular, C.ink);
  T(page, `Claimed Packets: ${claim.claimedPackets} packets   Â·   Rate: Rs. ${Number(claim.storageRate).toFixed(2)} / packet`, 54, y - 73, 9, f.regular, C.ink);
  T(page, `Total Charge: Rs. ${Number(claim.totalAmount).toFixed(2)}   Â·   Amount Paid: Rs. ${Number(claim.paidAmount).toFixed(2)} (${claim.paymentMethod.toUpperCase()})`, 54, y - 90, 9.5, f.bold, C.navy);
  T(page, `Payment Status: ${claim.paymentStatus.toUpperCase()}${due > 0 ? `   Â·   Outstanding Due: Rs. ${due.toFixed(2)}` : ""}`, 54, y - 108, 9, f.bold, due > 0 ? C.amber : C.green);
  if (upiUri) {
    const qr = await qrImage(doc, upiUri);
    page.drawImage(qr, { x: W - 150, y: y - 110, width: 88, height: 88 });
    T(page, "SCAN TO PAY DUE", W - 154, y - 120, 6.2, f.bold, C.blue, { align: "center", width: 96 });
  }
  addFooters(doc, f, `Claim receipt ${claim.receiptNumber} Â· ${row.bondNumber}`);
  return doc.save();
}

/* ========================= MULTI-BOND GATEPASS SLIP ===================== */
export async function buildGatepassSlipPdf(
  db: DB,
  gatepassId: number,
  format: "a4" | "thermal" = "a4",
  qrPayloadOverride?: string | null,
): Promise<Uint8Array> {
  const [gp] = await db.select().from(gatepasses).where(eq(gatepasses.id, gatepassId)).limit(1);
  if (!gp) throw new AppError(404, "Gatepass not found");
  const [creator] = gp.createdBy ? await db.select({ name: users.name }).from(users).where(eq(users.id, gp.createdBy)).limit(1) : [null];
  const items = await db
    .select({
      packetQuantity: gatepassBonds.packetQuantity,
      bondNumber: bonds.bondNumber,
      farmerName: bonds.farmerName,
      variety: bonds.variety,
      shedCode: sheds.code,
    })
    .from(gatepassBonds)
    .innerJoin(bonds, eq(gatepassBonds.bondId, bonds.id))
    .innerJoin(shedAllocations, eq(gatepassBonds.shedAllocationId, shedAllocations.id))
    .innerJoin(sheds, eq(shedAllocations.shedId, sheds.id))
    .where(eq(gatepassBonds.gatepassId, gatepassId));

  const [st] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const c = company(st);
  const qrText = qrPayloadOverride || gp.gatepassNumber;
  const qr = await qrImage(db ? (await PDFDocument.create()) : (await PDFDocument.create()), qrText).catch(() => null);
  void qr;

  if (format === "thermal") {
    const H = 560 + items.length * 24;
    const { doc, fonts: f } = await initDoc(`Gatepass ${gp.gatepassNumber}`, "Gatepass receipt", [226, H]);
    const page = doc.addPage([226, H]);
    const W = 226;
    const cx = 14;
    const cw = W - 28;
    let y = H - 28;
    T(page, c.name, cx, y, 12, f.bold, C.navy, { align: "center", width: cw });
    y -= 13;
    T(page, "DISPATCH GATEPASS", cx, y, 10, f.bold, C.blue, { align: "center", width: cw });
    y -= 12;
    T(page, `${gp.gatepassNumber} Â· ${gp.receiptNumber}`, cx, y, 7, f.bold, C.slate, { align: "center", width: cw });
    y -= 10;
    dashed(page, y, cx, W - cx, C.slate);
    y -= 14;
    T(page, `TRUCK: ${gp.truckNumber}`, cx, y, 9.5, f.bold, C.navy);
    y -= 12;
    T(page, `Driver: ${gp.driverName || "-"} Â· ${gp.driverMobile || "-"}`, cx, y, 7.2, f.regular, C.ink);
    y -= 12;
    T(page, `Loading: ${gp.loadingDate} ${gp.loadingTime || ""}`, cx, y, 7.2, f.regular, C.ink);
    y -= 12;
    T(page, `Status: ${gp.status.replace(/_/g, " ").toUpperCase()}`, cx, y, 7.5, f.bold, C.blue);
    y -= 12;
    dashed(page, y, cx, W - cx, C.slate);
    y -= 12;
    T(page, "BONDS & PACKETS", cx, y, 6.5, f.bold, C.slate);
    y -= 11;
    for (const it of items) {
      T(page, `${it.bondNumber} (${it.farmerName || "-"})`, cx, y, 7.5, f.bold, C.navy);
      T(page, `${it.packetQuantity} pkts Â· Shed ${it.shedCode}`, cx, y - 9, 6.8, f.regular, C.slate);
      y -= 22;
    }
    dashed(page, y, cx, W - cx, C.slate);
    y -= 13;
    T(page, `TOTAL PACKETS: ${gp.totalPackets}`, cx, y, 9.5, f.bold, C.navy);
    y -= 12;
    T(page, `Payment: ${gp.paymentStatus.toUpperCase()} (Rs. ${Number(gp.totalCharges).toFixed(2)})`, cx, y, 7.5, f.regular, C.ink);
    y -= 16;
    const qrImg = await qrImage(doc, qrText);
    page.drawImage(qrImg, { x: (W - 76) / 2, y: y - 76, width: 76, height: 76 });
    y -= 86;
    T(page, "SCAN AT GATE FOR EXIT", cx, y, 6.5, f.bold, C.navy, { align: "center", width: cw });
    return doc.save();
  }

  const { doc, fonts: f } = await initDoc(`Gatepass ${gp.gatepassNumber}`, "Dispatch gatepass");
  const page = doc.addPage(A4);
  const W = page.getWidth();
  let y = drawA4Header(page, f, st, "DISPATCH GATEPASS", `${gp.gatepassNumber} Â· Receipt ${gp.receiptNumber}`);
  const bw = (W - 80 - 18) / 4;
  infoBox(page, f, 40, y, bw, "Gatepass No.", gp.gatepassNumber, { accent: true });
  infoBox(page, f, 40 + bw + 6, y, bw, "Truck Number", gp.truckNumber, { accent: true });
  infoBox(page, f, 40 + (bw + 6) * 2, y, bw, "Total Packets", String(gp.totalPackets));
  infoBox(page, f, 40 + (bw + 6) * 3, y, bw, "Status", gp.status.replace(/_/g, " ").toUpperCase());
  y -= 62;

  const qrImg = await qrImage(doc, qrText);
  const leftW = W - 80 - 124;
  box(page, 40, y - 108, leftW, 108, C.light);
  T(page, "TRUCK & DISPATCH DETAILS", 54, y - 18, 6.8, f.bold, C.blue);
  T(page, gp.truckNumber, 54, y - 38, 16, f.bold, C.navy);
  T(page, `Driver: ${gp.driverName || "-"}   Â·   Mobile: ${gp.driverMobile || "-"}`, 54, y - 56, 8.8, f.regular, C.ink);
  T(page, `Loading Date & Time: ${gp.loadingDate} ${gp.loadingTime || ""}`, 54, y - 72, 8.5, f.regular, C.ink);
  T(page, `Payment: ${gp.paymentStatus.toUpperCase()} (Rs. ${Number(gp.totalCharges).toFixed(2)})   Â·   Auth: ${creator?.name || "Admin"}`, 54, y - 88, 8.5, f.bold, C.navy);
  const qrX = 40 + leftW + 10;
  box(page, qrX, y - 108, 114, 108, C.white);
  page.drawImage(qrImg, { x: qrX + 15, y: y - 90, width: 84, height: 84 });
  T(page, "GATEKEEPER QR", qrX, y - 102, 6.4, f.bold, C.navy, { align: "center", width: 114 });
  y -= 126;

  T(page, "BOND-WISE PACKET BREAKDOWN", 40, y, 8, f.bold, C.blue);
  y -= 10;
  const cols = [
    { label: "Bond ID", x: 48, w: 120 },
    { label: "Farmer Name", x: 170, w: 170 },
    { label: "Variety", x: 345, w: 80 },
    { label: "Shed", x: 430, w: 50 },
    { label: "Packets", x: 485, w: 60 },
  ];
  page.drawRectangle({ x: 40, y: y - 20, width: W - 80, height: 20, color: C.navy });
  cols.forEach((col) => T(page, col.label, col.x, y - 14, 7.5, f.bold, C.white));
  y -= 20;
  items.forEach((it, idx) => {
    if (idx % 2 === 1) page.drawRectangle({ x: 40, y: y - 20, width: W - 80, height: 20, color: C.light });
    solid(page, y - 20, 40, W - 40, C.border, 0.4);
    T(page, it.bondNumber, 48, y - 14, 8, f.bold, C.navy);
    T(page, it.farmerName || "-", 170, y - 14, 8, f.regular, C.ink);
    T(page, it.variety, 345, y - 14, 8, f.regular, C.ink);
    T(page, `Shed ${it.shedCode}`, 430, y - 14, 8, f.regular, C.ink);
    T(page, String(it.packetQuantity), 485, y - 14, 8, f.bold, C.navy);
    y -= 20;
  });
  page.drawRectangle({ x: 40, y: y - 22, width: W - 80, height: 22, color: C.blueSoft });
  T(page, "TOTAL DISPATCH PACKETS", 48, y - 15, 8.5, f.bold, C.navy);
  T(page, String(gp.totalPackets), 485, y - 15, 9, f.bold, C.navy);

  addFooters(doc, f, `Gatepass ${gp.gatepassNumber} Â· ${gp.truckNumber}`);
  return doc.save();
}
