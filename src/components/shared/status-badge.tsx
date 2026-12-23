import { Badge, type BadgeProps } from "@/components/ui/badge";

const BOND: Record<string, { label: string; variant: BadgeProps["variant"] }> = {
  draft: { label: "Draft", variant: "secondary" },
  pending: { label: "Pending loading", variant: "warning" },
  active: { label: "Active", variant: "success" },
  partially_released: { label: "Partially released", variant: "info" },
  fully_released: { label: "Fully released", variant: "violet" },
  cancelled: { label: "Cancelled", variant: "danger" },
};
const PACKET: Record<string, { label: string; variant: BadgeProps["variant"] }> = {
  stored: { label: "Stored", variant: "success" },
  transferred: { label: "Transferred", variant: "info" },
  released: { label: "Released", variant: "violet" },
  damaged: { label: "Damaged", variant: "danger" },
  missing: { label: "Missing", variant: "warning" },
};
const INVOICE: Record<string, { label: string; variant: BadgeProps["variant"] }> = {
  unpaid: { label: "Unpaid", variant: "danger" },
  partial: { label: "Partially paid", variant: "warning" },
  paid: { label: "Paid", variant: "success" },
  cancelled: { label: "Cancelled", variant: "secondary" },
};
const LOAN: Record<string, { label: string; variant: BadgeProps["variant"] }> = {
  active: { label: "Active", variant: "info" },
  overdue: { label: "Overdue", variant: "danger" },
  closed: { label: "Closed", variant: "success" },
};
const GATE: Record<string, { label: string; variant: BadgeProps["variant"] }> = {
  inside: { label: "Inside", variant: "warning" },
  exited: { label: "Exited", variant: "success" },
};
const SEASON: Record<string, { label: string; variant: BadgeProps["variant"] }> = {
  upcoming: { label: "Upcoming", variant: "secondary" },
  active: { label: "Active", variant: "success" },
  closed: { label: "Closed", variant: "violet" },
};
const USER: Record<string, { label: string; variant: BadgeProps["variant"] }> = {
  true: { label: "Active", variant: "success" },
  false: { label: "Inactive", variant: "secondary" },
};

const ALL = { bond: BOND, packet: PACKET, invoice: INVOICE, loan: LOAN, gate: GATE, season: SEASON, user: USER } as const;

export function StatusBadge({ kind, status, className, dot = true }: { kind?: keyof typeof ALL; status: string | boolean; className?: string; dot?: boolean }) {
  const key = kind ? String(status) : String(status);
  const map = kind ? ALL[kind] : BOND;
  const found = (map as Record<string, { label: string; variant: BadgeProps["variant"] }>)[key];
  const label = found?.label ?? String(status).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <Badge variant={found?.variant ?? "secondary"} className={className}>
      {dot && <span className="size-1.5 rounded-full bg-current opacity-80" />}
      {label}
    </Badge>
  );
}
