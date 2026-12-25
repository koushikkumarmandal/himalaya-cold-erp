import {
  Boxes, CalendarRange, CircleDollarSign, FileBarChart2, HandCoins, LayoutDashboard, PackageMinus, PackagePlus, ReceiptText,
  ScanLine, Settings, ShieldCheck, Snowflake, Truck, Users, UsersRound, Warehouse, Wallet, ScrollText,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; permission: string; description?: string; badge?: string };
export type NavGroup = { label: string; items: NavItem[] };

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: "dashboard.view", description: "Live operations overview" },
    ],
  },
  {
    label: "Operations",
    items: [
      { href: "/bonds", label: "Potato Bonds", icon: ScrollText, permission: "bonds.view", description: "Create & manage potato bonds" },
      { href: "/loading", label: "Loading", icon: PackagePlus, permission: "loading.view", description: "Incoming potato trucks" },
      { href: "/unloading", label: "Unloading & Release", icon: PackageMinus, permission: "unloading.view", description: "Outgoing potato releases" },
      { href: "/sheds", label: "Sheds & Apply", icon: Warehouse, permission: "sheds.view", description: "Apply for shed & repacking" },
      { href: "/gate", label: "Gatepass & Trucks", icon: Truck, permission: "gate.view", description: "Gatepass slips and truck register" },
      { href: "/gate-verify", label: "Gatepass Verify", icon: ScanLine, permission: "gate.view", description: "Scan & verify gate pass QR" },
      { href: "/packets", label: "Packet Inventory", icon: Boxes, permission: "packets.view", description: "Packet-level traceability" },
      { href: "/receipts", label: "Receipts", icon: ReceiptText, permission: "billing.view", description: "All receipts and reprints" },
    ],
  },
  {
    label: "Finance",
    items: [
      { href: "/billing", label: "Billing & Payments", icon: CircleDollarSign, permission: "billing.view", description: "Invoices, dues and collections" },
      { href: "/loans", label: "Farmer Loans", icon: HandCoins, permission: "loans.view", description: "Loan accounts and repayments" },
      { href: "/finance", label: "Finance & Expenses", icon: Wallet, permission: "finance.view", description: "Income, expenses and P&L" },
      { href: "/reports", label: "Reports & Analytics", icon: FileBarChart2, permission: "reports.view", description: "PDF and Excel reports" },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/workforce", label: "Workforce", icon: UsersRound, permission: "workforce.view", description: "Employees, attendance and labour" },
      { href: "/seasons", label: "Seasons", icon: CalendarRange, permission: "seasons.view", description: "Season rates and numbering" },
      { href: "/users", label: "Users & Roles", icon: ShieldCheck, permission: "users.view", description: "Access control and audit logs" },
      { href: "/settings", label: "Settings", icon: Settings, permission: "settings.manage", description: "Company profile and billing defaults" },
    ],
  },
];

export function findNavItem(pathname: string): { item: NavItem; group: NavGroup } | null {
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (pathname === item.href || pathname.startsWith(item.href + "/")) return { item, group };
    }
  }
  return null;
}

export const NAV_ICON = Snowflake;
