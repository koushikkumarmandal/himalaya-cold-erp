import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Shared column helpers                                              */
/* ------------------------------------------------------------------ */
const money = (name: string) => numeric(name, { precision: 14, scale: 2, mode: "number" });
const rate = (name: string) => numeric(name, { precision: 12, scale: 2, mode: "number" });
const weight = (name: string) => numeric(name, { precision: 14, scale: 2, mode: "number" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();

export type BondStatus = "draft" | "pending" | "active" | "partially_released" | "fully_released" | "cancelled";
export type PacketStatus = "stored" | "transferred" | "released" | "damaged" | "missing";
export type InvoiceStatus = "unpaid" | "partial" | "paid" | "cancelled";
export type LoanStatus = "active" | "closed" | "overdue";
export type SeasonStatus = "upcoming" | "active" | "closed";
export type ReceiptType =
  | "deposit"
  | "loading"
  | "unloading"
  | "advance"
  | "final_payment"
  | "loan_disbursement"
  | "loan_repayment"
  | "other_payment";

/* ------------------------------------------------------------------ */
/* Identity & access                                                  */
/* ------------------------------------------------------------------ */
export const roles = pgTable("roles", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  isSystem: boolean("is_system").default(false).notNull(),
  createdAt: createdAt(),
});

export const permissions = pgTable("permissions", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  module: text("module").notNull(),
  action: text("action").notNull(),
  description: text("description"),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: integer("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
    permissionId: integer("permission_id").notNull().references(() => permissions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    phone: text("phone"),
    avatarUrl: text("avatar_url"),
    isActive: boolean("is_active").default(true).notNull(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("users_active_idx").on(t.isActive)],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    roleId: integer("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })],
);

/* ------------------------------------------------------------------ */
/* Configuration                                                      */
/* ------------------------------------------------------------------ */
export const numberSequences = pgTable("number_sequences", {
  key: text("key").primaryKey(),
  value: integer("value").default(0).notNull(),
  updatedAt: updatedAt(),
});

export const companySettings = pgTable("company_settings", {
  id: integer("id").primaryKey().default(1),
  companyName: text("company_name").notNull().default("Himalaya Cold Storage"),
  tagline: text("tagline").default("Potato Cold Storage & Warehousing"),
  logoUrl: text("logo_url"),
  address: text("address").notNull().default("NH-28, Bareilly Road, Uttar Pradesh 243001"),
  phone: text("phone").default("+91 98765 43210"),
  email: text("email").default("accounts@himalayacold.in"),
  gstin: text("gstin").default("09ABCDE1234F1Z5"),
  pan: text("pan").default("ABCDE1234F"),
  upiId: text("upi_id").default("himalayacold@upi"),
  defaultTaxRate: numeric("default_tax_rate", { precision: 5, scale: 2, mode: "number" }).default(0).notNull(),
  currency: text("currency").default("INR").notNull(),
  bondTerms: text("bond_terms").default(
    "Storage charges are payable at the time of release. Goods are stored at the owner's risk. The cold storage is not liable for loss due to force majeure, natural calamity or inherent decay of produce.",
  ),
  updatedAt: updatedAt(),
});

/* ------------------------------------------------------------------ */
/* Farmers & seasons                                                  */
/* ------------------------------------------------------------------ */
export const farmers = pgTable(
  "farmers",
  {
    id: serial("id").primaryKey(),
    farmerCode: text("farmer_code").notNull().unique(),
    fullName: text("full_name").notNull(),
    fatherName: text("father_name"),
    mobile: text("mobile").notNull(),
    altMobile: text("alt_mobile"),
    village: text("village"),
    postOffice: text("post_office"),
    policeStation: text("police_station"),
    district: text("district"),
    state: text("state"),
    pinCode: text("pin_code"),
    address: text("address"),
    photoUrl: text("photo_url"),
    idDocumentUrl: text("id_document_url"),
    bankName: text("bank_name"),
    accountNumber: text("account_number"),
    ifscCode: text("ifsc_code"),
    branchName: text("branch_name"),
    upiId: text("upi_id"),
    registrationDate: date("registration_date").default(sql`CURRENT_DATE`).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("farmers_name_idx").on(t.fullName),
    index("farmers_mobile_idx").on(t.mobile),
    index("farmers_village_idx").on(t.village),
  ],
);

export const seasons = pgTable(
  "seasons",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull().unique(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    status: text("status").$type<SeasonStatus>().default("upcoming").notNull(),
    bondPrefix: text("bond_prefix").notNull(),
    storageRatePerPacket: money("storage_rate_per_packet").notNull(),
    loadingChargePerPacket: money("loading_charge_per_packet").default(0).notNull(),
    unloadingChargePerPacket: money("unloading_charge_per_packet").default(0).notNull(),
    isCurrent: boolean("is_current").default(false).notNull(),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("seasons_dates_check", sql`${t.endDate} >= ${t.startDate}`),
    check("seasons_rates_check", sql`${t.storageRatePerPacket} >= 0`),
    uniqueIndex("seasons_current_unique").on(t.isCurrent).where(sql`${t.isCurrent} = true`),
  ],
);

/* ------------------------------------------------------------------ */
/* Storage infrastructure                                             */
/* ------------------------------------------------------------------ */
export const sheds = pgTable(
  "sheds",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    description: text("description"),
    capacityPackets: integer("capacity_packets").notNull(),
    capacityKg: weight("capacity_kg").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check("sheds_capacity_check", sql`${t.capacityPackets} > 0 and ${t.capacityKg} > 0`)],
);

export const chambers = pgTable(
  "chambers",
  {
    id: serial("id").primaryKey(),
    shedId: integer("shed_id").notNull().references(() => sheds.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    capacityPackets: integer("capacity_packets").notNull(),
    capacityKg: weight("capacity_kg").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("chambers_shed_code_unique").on(t.shedId, t.code),
    index("chambers_shed_idx").on(t.shedId),
    check("chambers_capacity_check", sql`${t.capacityPackets} > 0 and ${t.capacityKg} > 0`),
  ],
);

export const storageLocations = pgTable(
  "storage_locations",
  {
    id: serial("id").primaryKey(),
    chamberId: integer("chamber_id").notNull().references(() => chambers.id, { onDelete: "cascade" }),
    floor: text("floor").notNull(),
    rowLabel: text("row_label").notNull(),
    capacityPackets: integer("capacity_packets").notNull(),
    capacityKg: weight("capacity_kg").notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("locations_chamber_floor_row_unique").on(t.chamberId, t.floor, t.rowLabel),
    index("locations_chamber_idx").on(t.chamberId),
  ],
);

/* ------------------------------------------------------------------ */
/* Bonds & billing                                                    */
/* ------------------------------------------------------------------ */
export const bonds = pgTable(
  "bonds",
  {
    id: serial("id").primaryKey(),
    bondNumber: text("bond_number").notNull().unique(),
    seasonId: integer("season_id").notNull().references(() => seasons.id),
    farmerId: integer("farmer_id").notNull().references(() => farmers.id),
    farmerName: text("farmer_name"),
    variety: text("variety").notNull(),
    depositDate: date("deposit_date").notNull(),
    packetCount: integer("packet_count").notNull(),
    packetWeightKg: weight("packet_weight_kg").notNull(),
    totalWeightKg: weight("total_weight_kg").notNull(),
    storageRate: money("storage_rate").notNull(),
    storageCharges: money("storage_charges").notNull(),
    storageTerms: text("storage_terms"),
    discount: money("discount").default(0).notNull(),
    advanceAmount: money("advance_amount").default(0).notNull(),
    claimedPackets: integer("claimed_packets").default(0).notNull(),
    dispatchedPackets: integer("dispatched_packets").default(0).notNull(),
    receivedPackets: integer("received_packets").default(0).notNull(),
    releasedPackets: integer("released_packets").default(0).notNull(),
    damagedPackets: integer("damaged_packets").default(0).notNull(),
    missingPackets: integer("missing_packets").default(0).notNull(),
    remainingPackets: integer("remaining_packets").default(0).notNull(),
    shedId: integer("shed_id").references(() => sheds.id),
    chamberId: integer("chamber_id").references(() => chambers.id),
    locationId: integer("location_id").references(() => storageLocations.id),
    shelfLabel: text("shelf_label"),
    vehicleNumber: text("vehicle_number"),
    status: text("status").$type<BondStatus>().default("pending").notNull(),
    qrCode: text("qr_code"),
    remarks: text("remarks"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("bonds_farmer_idx").on(t.farmerId),
    index("bonds_season_idx").on(t.seasonId),
    index("bonds_status_idx").on(t.status),
    index("bonds_deposit_date_idx").on(t.depositDate),
    check("bonds_packet_count_check", sql`${t.packetCount} > 0 and ${t.packetWeightKg} > 0`),
    check("bonds_amounts_check", sql`${t.storageCharges} >= 0 and ${t.discount} >= 0 and ${t.advanceAmount} >= 0`),
    check(
      "bonds_status_check",
      sql`${t.status} in ('draft','pending','active','partially_released','fully_released','cancelled')`,
    ),
  ],
);

export const invoices = pgTable(
  "invoices",
  {
    id: serial("id").primaryKey(),
    invoiceNumber: text("invoice_number").notNull().unique(),
    bondId: integer("bond_id").references(() => bonds.id),
    farmerId: integer("farmer_id").notNull().references(() => farmers.id),
    seasonId: integer("season_id").references(() => seasons.id),
    invoiceDate: date("invoice_date").default(sql`CURRENT_DATE`).notNull(),
    dueDate: date("due_date"),
    subtotal: money("subtotal").default(0).notNull(),
    discount: money("discount").default(0).notNull(),
    taxableAmount: money("taxable_amount").default(0).notNull(),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2, mode: "number" }).default(0).notNull(),
    taxAmount: money("tax_amount").default(0).notNull(),
    totalAmount: money("total_amount").default(0).notNull(),
    paidAmount: money("paid_amount").default(0).notNull(),
    balanceAmount: money("balance_amount").default(0).notNull(),
    status: text("status").$type<InvoiceStatus>().default("unpaid").notNull(),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("invoices_farmer_idx").on(t.farmerId),
    index("invoices_bond_idx").on(t.bondId),
    index("invoices_status_idx").on(t.status),
    check("invoices_status_check", sql`${t.status} in ('unpaid','partial','paid','cancelled')`),
    check("invoices_amounts_check", sql`${t.totalAmount} >= 0 and ${t.paidAmount} >= 0`),
  ],
);

export const invoiceItems = pgTable(
  "invoice_items",
  {
    id: serial("id").primaryKey(),
    invoiceId: integer("invoice_id").notNull().references(() => invoices.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    category: text("category").notNull(),
    quantity: rate("quantity").default(1).notNull(),
    rate: money("rate").default(0).notNull(),
    amount: money("amount").notNull(),
    sourceType: text("source_type"),
    sourceId: integer("source_id"),
    createdAt: createdAt(),
  },
  (t) => [index("invoice_items_invoice_idx").on(t.invoiceId)],
);

export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    paymentNumber: text("payment_number").notNull().unique(),
    farmerId: integer("farmer_id").notNull().references(() => farmers.id),
    bondId: integer("bond_id").references(() => bonds.id),
    claimId: integer("claim_id"),
    invoiceId: integer("invoice_id").references(() => invoices.id),
    amount: money("amount").notNull(),
    method: text("method").default("cash").notNull(),
    paymentStatus: text("payment_status").default("paid").notNull(),
    reference: text("reference"),
    paymentDate: date("payment_date").default(sql`CURRENT_DATE`).notNull(),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("payments_farmer_idx").on(t.farmerId),
    index("payments_invoice_idx").on(t.invoiceId),
    index("payments_date_idx").on(t.paymentDate),
    check("payments_amount_check", sql`${t.amount} > 0`),
  ],
);

export const receipts = pgTable(
  "receipts",
  {
    id: serial("id").primaryKey(),
    receiptNumber: text("receipt_number").notNull().unique(),
    type: text("type").$type<ReceiptType>().notNull(),
    farmerId: integer("farmer_id").references(() => farmers.id),
    bondId: integer("bond_id").references(() => bonds.id),
    paymentId: integer("payment_id").references(() => payments.id),
    amount: money("amount").default(0).notNull(),
    paymentMethod: text("payment_method"),
    transactionDate: timestamp("transaction_date", { withTimezone: true }).defaultNow().notNull(),
    description: text("description"),
    createdBy: integer("created_by").references(() => users.id),
    printCount: integer("print_count").default(0).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("receipts_farmer_idx").on(t.farmerId),
    index("receipts_type_idx").on(t.type),
    index("receipts_date_idx").on(t.transactionDate),
  ],
);

export const farmerLedgers = pgTable(
  "farmer_ledgers",
  {
    id: serial("id").primaryKey(),
    farmerId: integer("farmer_id").notNull().references(() => farmers.id),
    bondId: integer("bond_id").references(() => bonds.id),
    transactionDate: timestamp("transaction_date", { withTimezone: true }).defaultNow().notNull(),
    type: text("type").notNull(),
    referenceType: text("reference_type"),
    referenceId: integer("reference_id"),
    description: text("description").notNull(),
    debit: money("debit").default(0).notNull(),
    credit: money("credit").default(0).notNull(),
    balanceAfter: money("balance_after").default(0).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("farmer_ledgers_farmer_idx").on(t.farmerId), index("farmer_ledgers_date_idx").on(t.transactionDate)],
);

/* ------------------------------------------------------------------ */
/* Loans                                                              */
/* ------------------------------------------------------------------ */
export const loans = pgTable(
  "loans",
  {
    id: serial("id").primaryKey(),
    loanNumber: text("loan_number").notNull().unique(),
    farmerId: integer("farmer_id").notNull().references(() => farmers.id),
    bondId: integer("bond_id").references(() => bonds.id),
    principalAmount: money("principal_amount").notNull(),
    interestRate: numeric("interest_rate", { precision: 6, scale: 3, mode: "number" }).notNull(),
    interestMethod: text("interest_method").default("simple").notNull(),
    disbursementDate: date("disbursement_date").notNull(),
    dueDate: date("due_date").notNull(),
    status: text("status").$type<LoanStatus>().default("active").notNull(),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id),
    approvedBy: integer("approved_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("loans_farmer_idx").on(t.farmerId),
    index("loans_status_idx").on(t.status),
    check("loans_principal_check", sql`${t.principalAmount} > 0`),
    check("loans_interest_check", sql`${t.interestRate} >= 0`),
    check("loans_method_check", sql`${t.interestMethod} in ('simple','compound_monthly','flat')`),
    check("loans_status_check", sql`${t.status} in ('active','closed','overdue')`),
  ],
);

export const loanTransactions = pgTable(
  "loan_transactions",
  {
    id: serial("id").primaryKey(),
    loanId: integer("loan_id").notNull().references(() => loans.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    amount: money("amount").notNull(),
    principalComponent: money("principal_component").default(0).notNull(),
    interestComponent: money("interest_component").default(0).notNull(),
    transactionDate: date("transaction_date").default(sql`CURRENT_DATE`).notNull(),
    paymentMethod: text("payment_method"),
    reference: text("reference"),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("loan_transactions_loan_idx").on(t.loanId)],
);

/* ------------------------------------------------------------------ */
/* Trucks, gate & movements                                           */
/* ------------------------------------------------------------------ */
export const trucks = pgTable(
  "trucks",
  {
    id: serial("id").primaryKey(),
    registrationNumber: text("registration_number").notNull().unique(),
    vehicleType: text("vehicle_type").default("Truck").notNull(),
    ownerName: text("owner_name"),
    ownerMobile: text("owner_mobile"),
    capacityKg: weight("capacity_kg"),
    capacityPackets: integer("capacity_packets"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
);

export const drivers = pgTable(
  "drivers",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    mobile: text("mobile"),
    licenseNumber: text("license_number"),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("drivers_mobile_idx").on(t.mobile)],
);

export const gateEntries = pgTable(
  "gate_entries",
  {
    id: serial("id").primaryKey(),
    gateNumber: text("gate_number").notNull().unique(),
    truckId: integer("truck_id").references(() => trucks.id),
    vehicleNumber: text("vehicle_number").notNull(),
    driverName: text("driver_name"),
    driverMobile: text("driver_mobile"),
    purpose: text("purpose").default("loading").notNull(),
    farmerId: integer("farmer_id").references(() => farmers.id),
    vendorName: text("vendor_name"),
    bondId: integer("bond_id").references(() => bonds.id),
    packetCount: integer("packet_count").default(0).notNull(),
    billAmount: money("bill_amount").default(0).notNull(),
    paymentStatus: text("payment_status").default("pending").notNull(),
    securityStaff: text("security_staff"),
    entryAt: timestamp("entry_at", { withTimezone: true }).defaultNow().notNull(),
    exitAt: timestamp("exit_at", { withTimezone: true }),
    status: text("status").default("inside").notNull(),
    verificationStatus: text("verification_status").default("pending").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: integer("verified_by").references(() => users.id),
    remarks: text("remarks"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("gate_entries_status_idx").on(t.status),
    index("gate_entries_entry_idx").on(t.entryAt),
    index("gate_entries_vehicle_idx").on(t.vehicleNumber),
    check("gate_entries_status_check", sql`${t.status} in ('inside','exited')`),
  ],
);

export const loadingRecords = pgTable(
  "loading_records",
  {
    id: serial("id").primaryKey(),
    loadingNumber: text("loading_number").notNull().unique(),
    bondId: integer("bond_id").notNull().references(() => bonds.id),
    farmerId: integer("farmer_id").notNull().references(() => farmers.id),
    seasonId: integer("season_id").notNull().references(() => seasons.id),
    gateEntryId: integer("gate_entry_id").references(() => gateEntries.id),
    truckId: integer("truck_id").references(() => trucks.id),
    vehicleNumber: text("vehicle_number"),
    driverName: text("driver_name"),
    driverMobile: text("driver_mobile"),
    truckOwner: text("truck_owner"),
    variety: text("variety").notNull(),
    packetCount: integer("packet_count").notNull(),
    packetWeightKg: weight("packet_weight_kg").notNull(),
    totalWeightKg: weight("total_weight_kg").notNull(),
    shedId: integer("shed_id").notNull().references(() => sheds.id),
    chamberId: integer("chamber_id").notNull().references(() => chambers.id),
    locationId: integer("location_id").references(() => storageLocations.id),
    loadingCharges: money("loading_charges").default(0).notNull(),
    labourCharges: money("labour_charges").default(0).notNull(),
    labourDetails: text("labour_details"),
    supervisor: text("supervisor"),
    photoUrl: text("photo_url"),
    remarks: text("remarks"),
    loadedAt: timestamp("loaded_at", { withTimezone: true }).defaultNow().notNull(),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("loading_bond_idx").on(t.bondId),
    index("loading_date_idx").on(t.loadedAt),
    check("loading_packet_check", sql`${t.packetCount} > 0 and ${t.packetWeightKg} > 0`),
  ],
);

export const unloadingRecords = pgTable(
  "unloading_records",
  {
    id: serial("id").primaryKey(),
    unloadingNumber: text("unloading_number").notNull().unique(),
    bondId: integer("bond_id").notNull().references(() => bonds.id),
    farmerId: integer("farmer_id").notNull().references(() => farmers.id),
    seasonId: integer("season_id").notNull().references(() => seasons.id),
    gateEntryId: integer("gate_entry_id").references(() => gateEntries.id),
    truckId: integer("truck_id").references(() => trucks.id),
    vehicleNumber: text("vehicle_number"),
    driverName: text("driver_name"),
    driverMobile: text("driver_mobile"),
    releaseType: text("release_type").default("partial").notNull(),
    packetCount: integer("packet_count").notNull(),
    totalWeightKg: weight("total_weight_kg").notNull(),
    labourCharges: money("labour_charges").default(0).notNull(),
    transportCharges: money("transport_charges").default(0).notNull(),
    totalCharges: money("total_charges").default(0).notNull(),
    labourDetails: text("labour_details"),
    supervisor: text("supervisor"),
    releaseAuthorizedBy: text("release_authorized_by"),
    paymentVerified: boolean("payment_verified").default(false).notNull(),
    remarks: text("remarks"),
    releasedAt: timestamp("released_at", { withTimezone: true }).defaultNow().notNull(),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("unloading_bond_idx").on(t.bondId),
    index("unloading_date_idx").on(t.releasedAt),
    check("unloading_packet_check", sql`${t.packetCount} > 0`),
  ],
);

/* ------------------------------------------------------------------ */
/* Packet inventory & movement ledger                                 */
/* ------------------------------------------------------------------ */
export const packets = pgTable(
  "packets",
  {
    id: serial("id").primaryKey(),
    packetCode: text("packet_code").notNull().unique(),
    qrCode: text("qr_code").notNull(),
    farmerId: integer("farmer_id").notNull().references(() => farmers.id),
    bondId: integer("bond_id").notNull().references(() => bonds.id),
    seasonId: integer("season_id").notNull().references(() => seasons.id),
    variety: text("variety").notNull(),
    weightKg: weight("weight_kg").notNull(),
    shedId: integer("shed_id").references(() => sheds.id),
    chamberId: integer("chamber_id").references(() => chambers.id),
    locationId: integer("location_id").references(() => storageLocations.id),
    floor: text("floor"),
    rowLabel: text("row_label"),
    storageDate: date("storage_date").default(sql`CURRENT_DATE`).notNull(),
    status: text("status").$type<PacketStatus>().default("stored").notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("packets_bond_idx").on(t.bondId),
    index("packets_farmer_idx").on(t.farmerId),
    index("packets_status_idx").on(t.status),
    index("packets_shed_idx").on(t.shedId),
    index("packets_chamber_idx").on(t.chamberId),
    check("packets_status_check", sql`${t.status} in ('stored','transferred','released','damaged','missing')`),
    check("packets_weight_check", sql`${t.weightKg} > 0`),
  ],
);

export const inventoryMovements = pgTable(
  "inventory_movements",
  {
    id: serial("id").primaryKey(),
    packetId: integer("packet_id").notNull().references(() => packets.id, { onDelete: "cascade" }),
    bondId: integer("bond_id").notNull().references(() => bonds.id),
    movementType: text("movement_type").notNull(),
    fromShedId: integer("from_shed_id").references(() => sheds.id),
    fromChamberId: integer("from_chamber_id").references(() => chambers.id),
    fromLocationId: integer("from_location_id").references(() => storageLocations.id),
    toShedId: integer("to_shed_id").references(() => sheds.id),
    toChamberId: integer("to_chamber_id").references(() => chambers.id),
    toLocationId: integer("to_location_id").references(() => storageLocations.id),
    quantity: integer("quantity").default(1).notNull(),
    weightKg: weight("weight_kg").notNull(),
    referenceType: text("reference_type"),
    referenceId: integer("reference_id"),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("inventory_movements_packet_idx").on(t.packetId),
    index("inventory_movements_bond_idx").on(t.bondId),
    index("inventory_movements_type_idx").on(t.movementType),
    index("inventory_movements_date_idx").on(t.createdAt),
    check(
      "inventory_movements_type_check",
      sql`${t.movementType} in ('inbound','transfer','release','damage','missing','adjustment')`,
    ),
  ],
);

/* ------------------------------------------------------------------ */
/* Workforce                                                          */
/* ------------------------------------------------------------------ */
export const employees = pgTable(
  "employees",
  {
    id: serial("id").primaryKey(),
    employeeCode: text("employee_code").notNull().unique(),
    fullName: text("full_name").notNull(),
    mobile: text("mobile"),
    address: text("address"),
    designation: text("designation").notNull(),
    department: text("department"),
    salary: money("salary").default(0).notNull(),
    joinDate: date("join_date").default(sql`CURRENT_DATE`).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("employees_active_idx").on(t.isActive)],
);

export const attendance = pgTable(
  "attendance",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    status: text("status").default("present").notNull(),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("attendance_employee_date_unique").on(t.employeeId, t.date),
    index("attendance_date_idx").on(t.date),
    check("attendance_status_check", sql`${t.status} in ('present','absent','half_day','leave')`),
  ],
);

export const salaryPayments = pgTable(
  "salary_payments",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id").notNull().references(() => employees.id),
    month: text("month").notNull(),
    amount: money("amount").notNull(),
    paidOn: date("paid_on").default(sql`CURRENT_DATE`).notNull(),
    paymentMethod: text("payment_method").default("cash").notNull(),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("salary_payments_employee_idx").on(t.employeeId), index("salary_payments_month_idx").on(t.month)],
);

export const labour = pgTable(
  "labour",
  {
    id: serial("id").primaryKey(),
    labourCode: text("labour_code").notNull().unique(),
    fullName: text("full_name").notNull(),
    mobile: text("mobile"),
    address: text("address"),
    labourType: text("labour_type").default("general").notNull(),
    dailyWage: money("daily_wage").default(0).notNull(),
    joinDate: date("join_date").default(sql`CURRENT_DATE`).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
);

export const labourRecords = pgTable(
  "labour_records",
  {
    id: serial("id").primaryKey(),
    labourId: integer("labour_id").notNull().references(() => labour.id),
    workDate: date("work_date").default(sql`CURRENT_DATE`).notNull(),
    workType: text("work_type").default("loading").notNull(),
    referenceType: text("reference_type"),
    referenceId: integer("reference_id"),
    wageAmount: money("wage_amount").notNull(),
    amountPaid: money("amount_paid").default(0).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paymentMethod: text("payment_method"),
    remarks: text("remarks"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("labour_records_labour_idx").on(t.labourId),
    index("labour_records_date_idx").on(t.workDate),
    check("labour_records_wage_check", sql`${t.wageAmount} > 0`),
  ],
);

/* ------------------------------------------------------------------ */
/* Finance                                                            */
/* ------------------------------------------------------------------ */
export const expenses = pgTable(
  "expenses",
  {
    id: serial("id").primaryKey(),
    expenseNumber: text("expense_number").notNull().unique(),
    category: text("category").notNull(),
    amount: money("amount").notNull(),
    expenseDate: date("expense_date").default(sql`CURRENT_DATE`).notNull(),
    paymentMethod: text("payment_method").default("cash").notNull(),
    payee: text("payee"),
    description: text("description"),
    referenceType: text("reference_type"),
    referenceId: integer("reference_id"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("expenses_date_idx").on(t.expenseDate),
    index("expenses_category_idx").on(t.category),
    check("expenses_amount_check", sql`${t.amount} > 0`),
  ],
);

export const income = pgTable(
  "income",
  {
    id: serial("id").primaryKey(),
    incomeNumber: text("income_number").notNull().unique(),
    category: text("category").notNull(),
    amount: money("amount").notNull(),
    incomeDate: date("income_date").default(sql`CURRENT_DATE`).notNull(),
    paymentMethod: text("payment_method").default("cash").notNull(),
    source: text("source"),
    description: text("description"),
    referenceType: text("reference_type"),
    referenceId: integer("reference_id"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("income_date_idx").on(t.incomeDate),
    index("income_category_idx").on(t.category),
    check("income_amount_check", sql`${t.amount} > 0`),
  ],
);

/* ------------------------------------------------------------------ */
/* Notifications & audit                                              */
/* ------------------------------------------------------------------ */
export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    message: text("message").notNull(),
    type: text("type").default("info").notNull(),
    link: text("link"),
    isRead: boolean("is_read").default(false).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.isRead)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").references(() => users.id),
    userEmail: text("user_email"),
    action: text("action").notNull(),
    module: text("module").notNull(),
    entityId: integer("entity_id"),
    description: text("description"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    ipAddress: text("ip_address"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_module_idx").on(t.module), index("audit_logs_date_idx").on(t.createdAt)],
);

export const shedAllocations = pgTable(
  "shed_allocations",
  {
    id: serial("id").primaryKey(),
    allocationNumber: text("allocation_number").notNull().unique(),
    bondId: integer("bond_id").notNull().references(() => bonds.id),
    claimId: integer("claim_id").references(() => bondClaims.id),
    farmerId: integer("farmer_id").notNull().references(() => farmers.id),
    shedId: integer("shed_id").notNull().references(() => sheds.id),
    chamberId: integer("chamber_id").references(() => chambers.id),
    packetCount: integer("packet_count").notNull(),
    allocatedPackets: integer("allocated_packets").default(0).notNull(),
    remainingPackets: integer("remaining_packets").default(0).notNull(),
    chargePerPacket: money("charge_per_packet").default(0).notNull(),
    totalCharges: money("total_charges").default(0).notNull(),
    paymentMethod: text("payment_method").default("upi").notNull(),
    paymentStatus: text("payment_status").default("pending").notNull(),
    upiTxnRef: text("upi_txn_ref"),
    status: text("status").default("reserved").notNull(),
    vendorName: text("vendor_name"),
    vehicleNumber: text("vehicle_number"),
    gateEntryId: integer("gate_entry_id").references(() => gateEntries.id),
    notes: text("notes"),
    allocatedBy: integer("allocated_by").references(() => users.id),
    allocatedAt: timestamp("allocated_at", { withTimezone: true }).defaultNow().notNull(),
    repackedAt: timestamp("repacked_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("shed_alloc_bond_idx").on(t.bondId),
    index("shed_alloc_shed_idx").on(t.shedId),
    index("shed_alloc_status_idx").on(t.status),
    check("shed_alloc_packet_check", sql`${t.packetCount} > 0`),
    check("shed_alloc_status_check", sql`${t.status} in ('active','depleted','reserved','repacking','completed','cancelled')`),
  ],
);

export const bondClaims = pgTable(
  "bond_claims",
  {
    id: serial("id").primaryKey(),
    claimNumber: text("claim_number").notNull().unique(),
    receiptNumber: text("receipt_number").notNull().unique(),
    bondId: integer("bond_id").notNull().references(() => bonds.id),
    shedId: integer("shed_id").notNull().references(() => sheds.id),
    farmerName: text("farmer_name").notNull(),
    claimedPackets: integer("claimed_packets").notNull(),
    storageRate: money("storage_rate").notNull(),
    totalAmount: money("total_amount").notNull(),
    paidAmount: money("paid_amount").default(0).notNull(),
    paymentMethod: text("payment_method").default("cash").notNull(),
    paymentStatus: text("payment_status").default("unpaid").notNull(),
    transactionReference: text("transaction_reference"),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("bond_claims_bond_idx").on(t.bondId),
    index("bond_claims_shed_idx").on(t.shedId),
    index("bond_claims_status_idx").on(t.paymentStatus),
    check("bond_claims_pkt_check", sql`${t.claimedPackets} > 0`),
    check("bond_claims_pay_check", sql`${t.paymentStatus} in ('paid','partial','unpaid','cancelled')`),
  ],
);

export const gatepasses = pgTable(
  "gatepasses",
  {
    id: serial("id").primaryKey(),
    gatepassNumber: text("gatepass_number").notNull().unique(),
    receiptNumber: text("receipt_number").notNull().unique(),
    truckNumber: text("truck_number").notNull(),
    driverName: text("driver_name"),
    driverMobile: text("driver_mobile"),
    loadingDate: date("loading_date").notNull(),
    loadingTime: text("loading_time"),
    totalPackets: integer("total_packets").notNull(),
    totalCharges: money("total_charges").default(0).notNull(),
    paymentStatus: text("payment_status").default("paid").notNull(),
    remarks: text("remarks"),
    status: text("status").default("pending_verification").notNull(),
    qrTokenHash: text("qr_token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdBy: integer("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("gatepasses_status_idx").on(t.status),
    index("gatepasses_truck_idx").on(t.truckNumber),
    index("gatepasses_date_idx").on(t.loadingDate),
    check("gatepasses_pkt_check", sql`${t.totalPackets} > 0`),
    check("gatepasses_status_check", sql`${t.status} in ('draft','pending_verification','exit_approved','rejected','cancelled','expired')`),
  ],
);

export const gatepassBonds = pgTable(
  "gatepass_bonds",
  {
    id: serial("id").primaryKey(),
    gatepassId: integer("gatepass_id").notNull().references(() => gatepasses.id, { onDelete: "cascade" }),
    bondId: integer("bond_id").notNull().references(() => bonds.id),
    shedAllocationId: integer("shed_allocation_id").notNull().references(() => shedAllocations.id),
    packetQuantity: integer("packet_quantity").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("gp_bonds_gp_idx").on(t.gatepassId),
    index("gp_bonds_bond_idx").on(t.bondId),
    index("gp_bonds_alloc_idx").on(t.shedAllocationId),
    check("gp_bonds_pkt_check", sql`${t.packetQuantity} > 0`),
  ],
);

export const gatepassVerifications = pgTable(
  "gatepass_verifications",
  {
    id: serial("id").primaryKey(),
    gatepassId: integer("gatepass_id").notNull().references(() => gatepasses.id, { onDelete: "cascade" }),
    gatekeeperId: integer("gatekeeper_id").references(() => users.id),
    verificationStatus: text("verification_status").notNull(),
    rejectionReason: text("rejection_reason"),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).defaultNow().notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("gp_verify_gp_idx").on(t.gatepassId),
    check("gp_verify_status_check", sql`${t.verificationStatus} in ('scanned','approved','rejected')`),
  ],
);

export type BondClaim = typeof bondClaims.$inferSelect;
export type Gatepass = typeof gatepasses.$inferSelect;
export type GatepassBond = typeof gatepassBonds.$inferSelect;
export type GatepassVerification = typeof gatepassVerifications.$inferSelect;
export type ShedAllocation = typeof shedAllocations.$inferSelect;
export type Role = typeof roles.$inferSelect;
export type User = typeof users.$inferSelect;
export type Farmer = typeof farmers.$inferSelect;
export type Season = typeof seasons.$inferSelect;
export type Shed = typeof sheds.$inferSelect;
export type Chamber = typeof chambers.$inferSelect;
export type StorageLocation = typeof storageLocations.$inferSelect;
export type Bond = typeof bonds.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
export type InvoiceItem = typeof invoiceItems.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Receipt = typeof receipts.$inferSelect;
export type Loan = typeof loans.$inferSelect;
export type LoanTransaction = typeof loanTransactions.$inferSelect;
export type Packet = typeof packets.$inferSelect;
export type Employee = typeof employees.$inferSelect;
export type Labour = typeof labour.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type Income = typeof income.$inferSelect;
export type GateEntry = typeof gateEntries.$inferSelect;
export type LoadingRecord = typeof loadingRecords.$inferSelect;
export type UnloadingRecord = typeof unloadingRecords.$inferSelect;
export type CompanySettings = typeof companySettings.$inferSelect;
