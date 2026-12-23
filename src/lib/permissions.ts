export type PermissionDef = { code: string; module: string; action: string; description: string };

const raw: [string, string, string, string][] = [
  ["dashboard.view", "Dashboard", "view", "View operational dashboard"],
  ["farmers.view", "Farmers", "view", "View farmers and profiles"],
  ["farmers.create", "Farmers", "create", "Register new farmers"],
  ["farmers.edit", "Farmers", "edit", "Edit farmer details"],
  ["farmers.delete", "Farmers", "delete", "Deactivate farmers"],
  ["bonds.view", "Bonds", "view", "View potato bonds"],
  ["bonds.create", "Bonds", "create", "Create new bonds"],
  ["bonds.edit", "Bonds", "edit", "Edit bonds where permitted"],
  ["bonds.cancel", "Bonds", "cancel", "Cancel bonds"],
  ["loading.view", "Loading", "view", "View incoming loading"],
  ["loading.create", "Loading", "create", "Record incoming potato loading"],
  ["unloading.view", "Unloading", "view", "View potato releases"],
  ["unloading.create", "Unloading", "create", "Record potato releases"],
  ["gate.view", "Gate", "view", "View trucks and gate movements"],
  ["gate.manage", "Gate", "manage", "Create gate entries and record exits"],
  ["sheds.view", "Storage", "view", "View sheds and chambers"],
  ["sheds.manage", "Storage", "manage", "Create and manage sheds, chambers and locations"],
  ["packets.view", "Packets", "view", "View packet inventory and traceability"],
  ["packets.manage", "Packets", "manage", "Transfer, damage, miss and release packets"],
  ["billing.view", "Billing", "view", "View invoices and payments"],
  ["billing.manage", "Billing", "manage", "Generate invoices, record payments and charges"],
  ["loans.view", "Loans", "view", "View farmer loans"],
  ["loans.manage", "Loans", "manage", "Create loans and record repayments"],
  ["loans.adjust", "Loans", "approve", "Approve loan adjustments and waivers"],
  ["workforce.view", "Workforce", "view", "View employees, labour and attendance"],
  ["workforce.manage", "Workforce", "manage", "Manage employees, labour and payments"],
  ["finance.view", "Finance", "view", "View income, expenses and statements"],
  ["finance.manage", "Finance", "manage", "Record income and expenses"],
  ["seasons.view", "Seasons", "view", "View storage seasons"],
  ["seasons.manage", "Seasons", "manage", "Create and manage storage seasons"],
  ["reports.view", "Reports", "view", "View reports and analytics"],
  ["reports.export", "Reports", "export", "Export reports to PDF and Excel"],
  ["users.view", "Users", "view", "View users and roles"],
  ["users.manage", "Users", "manage", "Create, edit and deactivate users"],
  ["settings.manage", "Settings", "manage", "Manage company settings"],
  ["audit.view", "Audit", "view", "View audit logs"],
];

export const PERMISSIONS: PermissionDef[] = raw.map(([code, module, action, description]) => ({ code, module, action, description }));
export const ALL_PERMISSION_CODES = PERMISSIONS.map((p) => p.code);

export const ROLE_DEFS: { code: string; name: string; description: string; permissions: string[] }[] = [
  {
    code: "super_admin",
    name: "Super Admin",
    description: "Full access to every module, financial control and system settings.",
    permissions: ALL_PERMISSION_CODES,
  },
  {
    code: "administrator",
    name: "Administrator",
    description: "Full operational and financial access, including user management.",
    permissions: ALL_PERMISSION_CODES.filter((c) => c !== "audit.view" || true),
  },
  {
    code: "manager",
    name: "Manager",
    description: "Runs day-to-day operations, billing, loans, workforce and finance.",
    permissions: [
      "dashboard.view", "farmers.view", "farmers.create", "farmers.edit",
      "bonds.view", "bonds.create", "bonds.edit", "bonds.cancel",
      "loading.view", "loading.create", "unloading.view", "unloading.create",
      "gate.view", "gate.manage", "sheds.view", "sheds.manage", "packets.view", "packets.manage",
      "billing.view", "billing.manage", "loans.view", "loans.manage", "loans.adjust",
      "workforce.view", "workforce.manage", "finance.view", "finance.manage",
      "seasons.view", "reports.view", "reports.export", "audit.view",
    ],
  },
  {
    code: "accountant",
    name: "Accountant",
    description: "Handles billing, collections, loans, payroll, expenses and reports.",
    permissions: [
      "dashboard.view", "farmers.view", "farmers.create", "farmers.edit", "bonds.view",
      "loading.view", "unloading.view", "gate.view", "sheds.view", "packets.view",
      "billing.view", "billing.manage", "loans.view", "loans.manage",
      "workforce.view", "workforce.manage", "finance.view", "finance.manage",
      "seasons.view", "reports.view", "reports.export", "audit.view",
    ],
  },
  {
    code: "gate_operator",
    name: "Gate Operator",
    description: "Manages truck entry, exit and gate passes.",
    permissions: ["dashboard.view", "gate.view", "gate.manage", "farmers.view", "bonds.view", "loading.view", "unloading.view", "packets.view"],
  },
  {
    code: "warehouse_supervisor",
    name: "Warehouse Supervisor",
    description: "Manages storage space, packets, loading and unloading floor operations.",
    permissions: [
      "dashboard.view", "farmers.view", "bonds.view", "loading.view", "loading.create",
      "unloading.view", "unloading.create", "gate.view", "gate.manage", "sheds.view", "sheds.manage",
      "packets.view", "packets.manage", "seasons.view", "reports.view",
    ],
  },
  {
    code: "loading_operator",
    name: "Loading Operator",
    description: "Records incoming potato loading and assigns storage.",
    permissions: ["dashboard.view", "farmers.view", "bonds.view", "loading.view", "loading.create", "gate.view", "sheds.view", "packets.view", "seasons.view"],
  },
  {
    code: "unloading_operator",
    name: "Unloading Operator",
    description: "Records outgoing potato releases and dispatch.",
    permissions: ["dashboard.view", "farmers.view", "bonds.view", "unloading.view", "unloading.create", "gate.view", "sheds.view", "packets.view", "seasons.view"],
  },
];

export function hasPermission(permissions: string[] | undefined, code: string): boolean {
  return Boolean(permissions?.includes(code));
}
