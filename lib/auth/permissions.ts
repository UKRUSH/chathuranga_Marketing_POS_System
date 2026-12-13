/**
 * Role-based access control: the single place that decides who can do what.
 * Code always checks a permission (`can(role, "employees.manage")`), never a role name,
 * so changing what a role may do is a one-line edit here.
 *
 * The matrix already covers every module in docs/PROJECT_PLAN.md (Parts 1–10).
 * Shared by server and client code — keep it free of server-only imports.
 */

export const ROLES = ["admin", "office", "inventory", "team_leader", "sales_rep"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  admin: {
    label: "Admin",
    description: "Full control of the system, users, security settings, refunds and financial reports.",
  },
  office: {
    label: "Office",
    description: "Call-center orders, customers, delivery assignment, payments and operational reports.",
  },
  inventory: {
    label: "Inventory",
    description: "Products, warehouse stock, receipts, adjustments, vehicle loading approval and returns.",
  },
  team_leader: {
    label: "Team Leader",
    description: "Runs a delivery team: requests vehicle stock, delivers orders, sells via POS, approves discounts.",
  },
  sales_rep: {
    label: "Sales Rep",
    description: "Field sales from the assigned vehicle using the mobile POS and collects payments.",
  },
};

export const PERMISSION_GROUPS = [
  {
    group: "Core & Security",
    part: 1,
    permissions: {
      "dashboard.view": "View dashboard",
      "employees.view": "View employees",
      "employees.manage": "Create and edit employees",
      "users.manage": "Manage user accounts, roles and sessions",
      "roles.view": "View roles and permissions",
      "audit.view": "View audit log",
    },
  },
  {
    group: "Products",
    part: 2,
    permissions: {
      "products.view": "View products and categories",
      "products.manage": "Create and edit products, prices and categories",
    },
  },
  {
    group: "Inventory",
    part: 3,
    permissions: {
      "inventory.view": "View warehouse stock and movements",
      "inventory.manage": "Record receipts, adjustments and damaged stock",
      "inventory.approve": "Approve stock adjustments",
    },
  },
  {
    group: "Customers & Orders",
    part: 4,
    permissions: {
      "customers.view": "View customers",
      "customers.manage": "Create and edit customers",
      "orders.view": "View orders",
      "orders.create": "Enter phone orders",
      "orders.manage": "Confirm, edit and cancel orders",
    },
  },
  {
    group: "Delivery",
    part: 5,
    permissions: {
      "delivery.view": "View teams, vehicles and deliveries",
      "delivery.manage": "Manage teams and vehicles, assign orders",
      "delivery.update": "Update delivery status for own team",
    },
  },
  {
    group: "Vehicle Stock",
    part: 6,
    permissions: {
      "transfers.request": "Request vehicle loading",
      "transfers.approve": "Approve vehicle loading",
      "returns.manage": "Check end-of-day returns and discrepancies",
    },
  },
  {
    group: "Field Sales",
    part: 7,
    permissions: {
      "pos.use": "Sell with the POS",
      "discounts.authorize": "Authorize discounts above the rep limit",
      "sales.view": "View sales and invoices",
    },
  },
  {
    group: "Payments",
    part: 8,
    permissions: {
      "payments.view": "View payments",
      "payments.collect": "Collect payments in the field",
      "payments.manage": "Record and verify payments",
      "refunds.manage": "Issue refunds",
    },
  },
  {
    group: "Reports",
    part: 9,
    permissions: {
      "reports.view": "View operational reports",
      "reports.financial": "View financial reports and profit",
    },
  },
] as const;

type PermissionsOf<G> = G extends { permissions: infer P } ? keyof P & string : never;
export type Permission = PermissionsOf<(typeof PERMISSION_GROUPS)[number]>;

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => Object.keys(g.permissions)) as Permission[];

export const PERMISSION_LABELS = Object.fromEntries(
  PERMISSION_GROUPS.flatMap((g) => Object.entries(g.permissions)),
) as Record<Permission, string>;

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: ALL_PERMISSIONS,
  office: [
    "dashboard.view",
    "employees.view",
    "roles.view",
    "products.view",
    "inventory.view",
    "customers.view",
    "customers.manage",
    "orders.view",
    "orders.create",
    "orders.manage",
    "delivery.view",
    "delivery.manage",
    "sales.view",
    "payments.view",
    "payments.manage",
    "reports.view",
  ],
  inventory: [
    "dashboard.view",
    "products.view",
    "products.manage",
    "inventory.view",
    "inventory.manage",
    "inventory.approve",
    "orders.view",
    "delivery.view",
    "transfers.approve",
    "returns.manage",
    "reports.view",
  ],
  team_leader: [
    "dashboard.view",
    "products.view",
    "customers.view",
    "orders.view",
    "delivery.view",
    "delivery.update",
    "transfers.request",
    "pos.use",
    "discounts.authorize",
    "sales.view",
    "payments.collect",
    "reports.view",
  ],
  sales_rep: [
    "dashboard.view",
    "products.view",
    "customers.view",
    "orders.view",
    "delivery.update",
    "pos.use",
    "sales.view",
    "payments.collect",
  ],
};

const ROLE_PERMISSION_SETS = Object.fromEntries(
  ROLES.map((role) => [role, new Set<Permission>(ROLE_PERMISSIONS[role])]),
) as Record<Role, Set<Permission>>;

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSION_SETS[role].has(permission);
}

export function permissionsFor(role: Role): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Cost prices and margins are only for people who manage products or see financial reports. */
export function canSeeCost(role: Role): boolean {
  return can(role, "products.manage") || can(role, "reports.financial");
}
