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
    label: "Storage & Dispatch",
    items: [
      { href: "/bonds", label: "Bond Management", icon: ScrollText, permission: "bonds.view", description: "Create & track potato bonds" },
      { href: "/claims", label: "Bond Claiming", icon: HandCoins, permission: "bonds.view", description: "Claim bonds & allocate sheds" },
      { href: "/sheds", label: "Shed Management", icon: Warehouse, permission: "sheds.view", description: "Shed capacity & bond inventory" },
      { href: "/billing", label: "Payments & Billing", icon: CircleDollarSign, permission: "billing.view", description: "Storage charges & collections" },
      { href: "/gate", label: "Gatepass Management", icon: Truck, permission: "gate.view", description: "Multi-bond dispatch gatepasses" },
      { href: "/gate-verify", label: "Gatekeeper Verification", icon: ScanLine, permission: "gate.view", description: "QR scanner & exit approval" },
      { href: "/reports", label: "Reports", icon: FileBarChart2, permission: "reports.view", description: "Printable & Excel reports" },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/users", label: "User Management", icon: ShieldCheck, permission: "users.view", description: "Roles, gatekeepers & audit logs" },
      { href: "/settings", label: "Settings", icon: Settings, permission: "settings.manage", description: "Company profile & UPI defaults" },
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
