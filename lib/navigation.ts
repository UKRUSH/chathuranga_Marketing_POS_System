import {
  Bell,
  ClipboardList,
  CreditCard,
  FileBarChart2,
  FolderTree,
  LayoutDashboard,
  MessagesSquare,
  Package,
  PackageCheck,
  Gift,
  Route,
  ScrollText,
  ShieldCheck,
  ShoppingCart,
  Store,
  Truck,
  UserRound,
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/auth/permissions";

export type NavItem = {
  label: string;
  /** Label for crew members (team leaders, sales reps) when it differs. */
  teamLabel?: string;
  href: string;
  icon: LucideIcon;
  /** Any one of these grants access. */
  permissions: Permission[];
  /** Build part from docs/PROJECT_PLAN.md. Items from later parts show as "coming soon". */
  part: number;
  /** Other path prefixes that highlight this item (e.g. /vehicles under Teams & Vehicles). */
  match?: string[];
};

export type NavSection = { title: string; items: NavItem[] };

/** Highest part that is built and live. Bump when a part is delivered. */
export const LIVE_PART = 10;

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, permissions: ["dashboard.view"], part: 1 },
      { label: "Notifications", href: "/notifications", icon: Bell, permissions: ["dashboard.view"], part: 10 },
    ],
  },
  {
    title: "Operations",
    items: [
      { label: "Products", href: "/products", icon: Package, permissions: ["products.view"], part: 2 },
      { label: "Categories", href: "/categories", icon: FolderTree, permissions: ["products.view"], part: 2 },
      { label: "Outlat", href: "/outlat", icon: Store, permissions: [], part: 10 },
      { label: "Inventory", href: "/inventory", icon: Warehouse, permissions: ["inventory.view"], part: 3 },
      { label: "Customers", href: "/customers", icon: Users, permissions: ["customers.view"], part: 4 },
      { label: "Sample", href: "/samples", icon: Gift, permissions: ["samples.manage"], part: 4 },
      { label: "Inquiries", href: "/inquiries", icon: MessagesSquare, permissions: ["customers.view"], part: 4 },
      { label: "Routes", href: "/routes", icon: Route, permissions: ["routes.view", "customers.view"], part: 4 },
      { label: "Orders", teamLabel: "Orders and samples", href: "/orders", icon: ClipboardList, permissions: ["orders.view"], part: 4 },
      { label: "Deliveries", href: "/deliveries", icon: PackageCheck, permissions: ["delivery.view", "delivery.update"], part: 5 },
      { label: "Vehicles", href: "/vehicles", icon: Truck, permissions: ["delivery.view"], part: 5, match: ["/teams"] },
    ],
  },
  {
    title: "Sales & Money",
    items: [
      { label: "Counter Sale", href: "/counter-sale", icon: ShoppingCart, permissions: ["counter.sell"], part: 7 },
      { label: "Payments", href: "/payments", icon: CreditCard, permissions: ["payments.view", "payments.collect"], part: 8, match: ["/cash-handovers", "/refunds"] },
      // The delivery team (delivery.update) sees the reports about their own vehicle.
      { label: "Reports", href: "/reports", icon: FileBarChart2, permissions: ["reports.view", "reports.financial", "delivery.update"], part: 9 },
    ],
  },
  {
    title: "Administration",
    items: [
      { label: "Employees", href: "/employees", icon: UserRound, permissions: ["employees.view"], part: 1 },
      { label: "Roles & Access", href: "/roles", icon: ShieldCheck, permissions: ["roles.view"], part: 1 },
      { label: "Audit Log", href: "/audit-logs", icon: ScrollText, permissions: ["audit.view"], part: 1 },
    ],
  },
];

/**
 * Sections filtered to the given permissions (empty sections dropped). Pass the user's effective
 * permissions from the server — they can differ from the built-in defaults.
 */
export function navFor(permissions: readonly Permission[], admin = false): NavSection[] {
  const has = new Set(permissions);
  // Crew members (team leaders, sales reps) see some items under their own name.
  const crew = has.has("delivery.update") && !has.has("delivery.manage");
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items
      .filter((item) => item.href === "/outlat" ? admin : item.permissions.some((p) => has.has(p)))
      .map((item) => (crew && item.teamLabel ? { ...item, label: item.teamLabel } : item)),
  })).filter((section) => section.items.length > 0);
}
