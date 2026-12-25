import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

const optionalText = z.string().trim().optional().nullable();
const optionalId = z.coerce.number().int().nullable().optional();

export const farmerSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  fatherName: optionalText,
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
  altMobile: z.union([z.literal(""), z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number")]).optional().nullable(),
  village: optionalText,
  postOffice: optionalText,
  policeStation: optionalText,
  district: optionalText,
  state: optionalText,
  pinCode: z.union([z.literal(""), z.string().regex(/^\d{6}$/, "PIN code must be 6 digits")]).optional().nullable(),
  address: optionalText,
  photoUrl: optionalText,
  idDocumentUrl: optionalText,
  bankName: optionalText,
  accountNumber: optionalText,
  ifscCode: optionalText,
  branchName: optionalText,
  upiId: optionalText,
});

export const farmerUpdateSchema = farmerSchema.partial().extend({ isActive: z.boolean().optional() });

export const seasonSchema = z.object({
  name: z.string().trim().min(3, "Season name is required").max(60),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date is required"),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date is required"),
  status: z.enum(["upcoming", "active", "closed"]).default("upcoming"),
  bondPrefix: z.string().trim().min(2, "Bond prefix is required").max(8).regex(/^[A-Za-z0-9]+$/, "Use letters and numbers only"),
  storageRatePerPacket: z.coerce.number().min(0, "Rate cannot be negative"),
  loadingChargePerPacket: z.coerce.number().min(0).default(0),
  unloadingChargePerPacket: z.coerce.number().min(0).default(0),
  isCurrent: z.boolean().default(false),
  notes: optionalText,
});
export const seasonUpdateSchema = seasonSchema.partial();

export const shedSchema = z.object({
  code: z.string().trim().min(1, "Shed code is required").max(10),
  name: z.string().trim().min(2, "Shed name is required").max(80),
  description: optionalText,
  capacityPackets: z.coerce.number().int().positive("Capacity must be greater than zero"),
  capacityKg: z.coerce.number().positive("Capacity must be greater than zero"),
  isActive: z.boolean().optional(),
});
export const shedUpdateSchema = shedSchema.partial();

export const chamberSchema = z.object({
  shedId: z.coerce.number().int().positive("Select a shed"),
  code: z.string().trim().min(1, "Chamber code is required").max(10),
  name: z.string().trim().min(2, "Chamber name is required").max(80),
  capacityPackets: z.coerce.number().int().positive("Capacity must be greater than zero"),
  capacityKg: z.coerce.number().positive("Capacity must be greater than zero"),
});
export const chamberUpdateSchema = chamberSchema.partial();

export const locationSchema = z.object({
  chamberId: z.coerce.number().int().positive("Select a chamber"),
  floor: z.string().trim().min(1, "Floor is required").max(20),
  rowLabel: z.string().trim().min(1, "Row is required").max(20),
  capacityPackets: z.coerce.number().int().positive("Capacity must be greater than zero"),
  capacityKg: z.coerce.number().positive("Capacity must be greater than zero"),
});

export const bondSchema = z.object({
  farmerId: optionalId,
  farmerName: z.string().trim().min(2, "Farmer name is required").max(100).optional(),
  farmerMobile: optionalText,
  seasonId: z.coerce.number().int().positive("Select a season"),
  variety: z.string().trim().min(2, "Potato variety is required").max(60),
  depositDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Deposit date is required"),
  packetCount: z.coerce.number().int().positive("Packet quantity must be greater than zero"),
  packetWeightKg: z.coerce.number().positive("Packet weight must be greater than zero"),
  storageRate: z.coerce.number().min(0).optional(),
  discount: z.coerce.number().min(0).default(0),
  advanceAmount: z.coerce.number().min(0).default(0),
  advanceMethod: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]).default("cash"),
  shedId: optionalId,
  chamberId: optionalId,
  locationId: optionalId,
  shelfLabel: optionalText,
  vehicleNumber: optionalText,
  storageTerms: optionalText,
  remarks: optionalText,
});
export const bondUpdateSchema = z.object({
  variety: z.string().trim().min(2).optional(),
  packetCount: z.coerce.number().int().positive().optional(),
  packetWeightKg: z.coerce.number().positive().optional(),
  discount: z.coerce.number().min(0).optional(),
  remarks: optionalText,
  shedId: optionalId,
  chamberId: optionalId,
  locationId: optionalId,
  shelfLabel: optionalText,
  vehicleNumber: optionalText,
});

export const loadingSchema = z.object({
  bondId: z.coerce.number().int().positive("Select a bond"),
  packetCount: z.coerce.number().int().positive("Packet quantity must be greater than zero"),
  packetWeightKg: z.coerce.number().positive("Packet weight must be greater than zero"),
  shedId: z.coerce.number().int().positive("Select a shed"),
  chamberId: z.coerce.number().int().positive("Select a chamber"),
  locationId: optionalId,
  vehicleNumber: z.string().trim().min(4, "Truck registration number is required").max(24),
  driverName: optionalText,
  driverMobile: optionalText,
  truckOwner: optionalText,
  loadingCharges: z.coerce.number().min(0).default(0),
  labourCharges: z.coerce.number().min(0).default(0),
  labourDetails: optionalText,
  supervisor: optionalText,
  photoUrl: optionalText,
  remarks: optionalText,
  securityStaff: optionalText,
});

export const unloadingSchema = z.object({
  bondId: z.coerce.number().int().positive("Select a bond"),
  packetCount: z.coerce.number().int().positive("Release quantity must be greater than zero"),
  vehicleNumber: z.string().trim().min(4, "Truck registration number is required").max(24),
  driverName: optionalText,
  driverMobile: optionalText,
  truckOwner: optionalText,
  labourCharges: z.coerce.number().min(0).default(0),
  transportCharges: z.coerce.number().min(0).default(0),
  labourDetails: optionalText,
  supervisor: optionalText,
  releaseAuthorizedBy: z.string().trim().min(2, "Release authorization is required").max(80),
  paymentVerified: z.boolean().default(false),
  remarks: optionalText,
  securityStaff: optionalText,
});

export const gateEntrySchema = z.object({
  vehicleNumber: z.string().trim().min(4, "Vehicle number is required").max(24),
  vehicleType: optionalText,
  ownerName: optionalText,
  driverName: optionalText,
  driverMobile: optionalText,
  purpose: z.enum(["loading", "unloading", "visit", "delivery", "other"]).default("visit"),
  farmerId: optionalId,
  vendorName: optionalText,
  bondId: optionalId,
  packetCount: z.coerce.number().int().min(0).default(0),
  billAmount: z.coerce.number().min(0).default(0),
  paymentStatus: z.enum(["pending", "paid"]).default("pending"),
  securityStaff: optionalText,
  remarks: optionalText,
});

export const transferSchema = z.object({
  packetIds: z.array(z.coerce.number().int().positive()).min(1, "Select at least one packet"),
  toShedId: z.coerce.number().int().positive("Select destination shed"),
  toChamberId: z.coerce.number().int().positive("Select destination chamber"),
  toLocationId: optionalId,
  notes: optionalText,
});

export const packetMarkSchema = z.object({
  packetIds: z.array(z.coerce.number().int().positive()).min(1, "Select at least one packet"),
  type: z.enum(["damaged", "missing"]),
  notes: optionalText,
});

export const paymentSchema = z.object({
  farmerId: optionalId,
  bondId: optionalId,
  invoiceId: optionalId,
  amount: z.coerce.number().positive("Payment amount must be greater than zero"),
  method: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]).default("cash"),
  reference: optionalText,
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Payment date is required"),
  notes: optionalText,
  receiptType: z.enum(["advance", "final_payment", "other_payment", "deposit", "loading", "unloading", "loan_disbursement", "loan_repayment"]).optional(),
});

export const invoiceChargeSchema = z.object({
  description: z.string().trim().min(2, "Description is required").max(160),
  category: z.enum(["storage", "loading", "unloading", "labour", "transport", "service", "other"]),
  quantity: z.coerce.number().positive().default(1),
  rate: z.coerce.number().min(0, "Rate cannot be negative"),
});

export const loanSchema = z.object({
  farmerId: z.coerce.number().int().positive("Select a farmer"),
  bondId: optionalId,
  principalAmount: z.coerce.number().positive("Loan amount must be greater than zero"),
  interestRate: z.coerce.number().min(0).max(100, "Interest rate cannot exceed 100%"),
  interestMethod: z.enum(["simple", "compound_monthly", "flat"]).default("simple"),
  disbursementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Disbursement date is required"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Repayment date is required"),
  paymentMethod: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]).default("cash"),
  reference: optionalText,
  notes: optionalText,
});

export const loanRepaySchema = z.object({
  amount: z.coerce.number().positive("Repayment amount must be greater than zero"),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Payment date is required"),
  paymentMethod: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]).default("cash"),
  reference: optionalText,
  notes: optionalText,
});

export const loanAdjustSchema = z.object({
  principalWaiver: z.coerce.number().min(0).default(0),
  interestWaiver: z.coerce.number().min(0).default(0),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date is required"),
  notes: z.string().trim().min(3, "Give a reason for this adjustment").max(200),
});

export const employeeSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(100),
  mobile: optionalText,
  address: optionalText,
  designation: z.string().trim().min(2, "Designation is required").max(80),
  department: optionalText,
  salary: z.coerce.number().min(0, "Salary cannot be negative"),
  joinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Joining date is required"),
});

export const attendanceSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date is required"),
  status: z.enum(["present", "absent", "half_day", "leave"]),
  notes: optionalText,
});

export const salarySchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Month is required"),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Payment date is required"),
  method: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]).default("cash"),
  notes: optionalText,
});

export const labourSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(100),
  mobile: optionalText,
  address: optionalText,
  labourType: z.enum(["loading", "unloading", "general"]).default("general"),
  dailyWage: z.coerce.number().min(0, "Daily wage cannot be negative"),
  joinDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Joining date is required"),
});

export const labourRecordSchema = z.object({
  labourId: z.coerce.number().int().positive("Select a labourer"),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Work date is required"),
  workType: z.enum(["loading", "unloading", "general", "maintenance"]).default("loading"),
  wageAmount: z.coerce.number().positive("Wage amount must be greater than zero"),
  remarks: optionalText,
});

export const expenseSchema = z.object({
  category: z.enum(["electricity", "maintenance", "labour", "transportation", "equipment", "repairs", "administrative", "other"]),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date is required"),
  paymentMethod: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]).default("cash"),
  payee: optionalText,
  description: optionalText,
});

export const incomeSchema = z.object({
  category: z.enum(["potato_storage", "loading_charges", "unloading_charges", "additional_services", "other_income"]),
  amount: z.coerce.number().positive("Amount must be greater than zero"),
  incomeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date is required"),
  paymentMethod: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]).default("cash"),
  source: optionalText,
  description: optionalText,
});

export const userCreateSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(100),
  email: z.string().trim().email("Enter a valid email").transform((v) => v.toLowerCase()),
  phone: optionalText,
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
  roleId: z.coerce.number().int().positive("Select a role"),
});

export const userUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: optionalText,
  roleId: z.coerce.number().int().positive().optional(),
  isActive: z.boolean().optional(),
  password: z.union([z.literal(""), z.string().min(8, "Password must be at least 8 characters").max(72)]).optional(),
});

export const settingsSchema = z.object({
  companyName: z.string().trim().min(2, "Company name is required").max(120),
  tagline: optionalText,
  logoUrl: optionalText,
  address: z.string().trim().min(5, "Address is required").max(300),
  phone: optionalText,
  email: optionalText,
  gstin: optionalText,
  pan: optionalText,
  upiId: optionalText,
  defaultTaxRate: z.coerce.number().min(0).max(100),
  bondTerms: optionalText,
});

export const shedAllocationSchema = z.object({
  bondId: z.coerce.number().int().positive("Select a bond"),
  shedId: z.coerce.number().int().positive("Select a shed"),
  chamberId: optionalId,
  packetCount: z.coerce.number().int().positive("Packet quantity must be greater than zero"),
  chargePerPacket: z.coerce.number().min(0).default(0),
  vendorName: optionalText,
  vehicleNumber: optionalText,
  paymentMethod: z.enum(["upi", "cash", "bank_transfer", "cheque", "other"]).default("upi"),
  markPaid: z.boolean().default(false),
  upiTxnRef: optionalText,
  notes: optionalText,
});

export const bondClaimSchema = z.object({
  bondId: z.coerce.number().int().positive("Select a bond"),
  shedId: z.coerce.number().int().positive("Select a shed"),
  claimedPackets: z.coerce.number().int().positive("Claimed packets must be greater than zero"),
  storageRate: z.coerce.number().min(0, "Storage rate cannot be negative"),
  paidAmount: z.coerce.number().min(0, "Paid amount cannot be negative").default(0),
  paymentMethod: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]).default("cash"),
  transactionReference: optionalText,
  notes: optionalText,
});

export const claimPaymentSchema = z.object({
  amount: z.coerce.number().positive("Payment amount must be greater than zero"),
  paymentMethod: z.enum(["cash", "upi", "bank_transfer", "cheque", "other"]).default("cash"),
  transactionReference: optionalText,
  notes: optionalText,
});

export const gatepassCreateSchema = z.object({
  truckNumber: z.string().trim().min(4, "Truck registration number is required").max(24),
  driverName: optionalText,
  driverMobile: optionalText,
  loadingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Loading date is required"),
  loadingTime: optionalText,
  totalCharges: z.coerce.number().min(0).default(0),
  paymentStatus: z.enum(["paid", "partial", "unpaid"]).default("paid"),
  remarks: optionalText,
  items: z
    .array(
      z.object({
        bondId: z.coerce.number().int().positive(),
        shedAllocationId: z.coerce.number().int().positive(),
        packetQuantity: z.coerce.number().int().positive("Packet quantity must be greater than zero"),
      }),
    )
    .min(1, "Select at least one bond allocation to dispatch"),
});

export const gatepassRejectSchema = z.object({
  reason: z.string().trim().min(3, "Rejection reason is required").max(300),
});
