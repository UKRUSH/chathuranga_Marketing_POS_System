/**
 * Role-based access control: the single place that decides who can do what.
 * Code always checks a permission (`can(role, "employees.manage")`), never a role name.
 *
 * Each role has DEFAULT permissions below. An administrator can change what the other roles may
 * do on the Roles & Access page; those overrides are stored in the database and applied on the
 * server by `syncRolePermissions()` (lib/auth/role-permissions.ts) before permissions are
 * checked. Admin always keeps every permission. Browser code must not decide access with
 * `can()` — the server passes the user's effective permissions down instead.
 *
 * The matrix already covers every module in docs/PROJECT_PLAN.md (Parts 1–10).
 * Shared by server and client code — keep it free of server-only imports.
 */

export const ROLES = ["admin", "office", "inventory", "team_leader", "outlet_employee"] as const;
// Keep retired roles readable on existing accounts and audit records.
export type Role = (typeof ROLES)[number] | "sales_rep";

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
  outlet_employee: {
    label: "Outlet Employee",
    description: "Access only the assigned outlet dashboard. Assign a location under Outlat access.",
  },
  sales_rep: {
    label: "Sales Rep (retired)",
    description: "Sign-in is disabled. Choose another role to restore access.",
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
      "routes.view": "See routes, their day sheets and load sheets (with the stops' addresses)",
      "routes.manage": "Create, edit and delete routes, and put customers on them",
      "orders.view": "View orders",
      "samples.manage": "Issue and return sample packages, release eligible gifts and export sample reports",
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
      "counter.sell": "Sell from warehouse stock at the office counter",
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

const DEFAULT_ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: ALL_PERMISSIONS,
  office: [
    "dashboard.view",
    "employees.view",
    "roles.view",
    "products.view",
    "inventory.view",
    "customers.view",
    "customers.manage",
    "routes.view",
    "orders.view",
    "orders.create",
    "samples.manage",
    "orders.manage",
    "delivery.view",
    "delivery.manage",
    "counter.sell",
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
    "routes.view",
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
  outlet_employee: [],
  sales_rep: [],
};

/** Roles whose permissions an administrator may change (Admin always has everything). */
export const EDITABLE_ROLES = ROLES.filter((r) => r !== "admin" && r !== "outlet_employee");

/**
 * Never granted to these roles, whatever the roles page says: team leaders don't see the customer
 * list (they get route stops through "routes.view" instead).
 */
export const BLOCKED_PERMISSIONS: Partial<Record<Role, readonly Permission[]>> = {
  team_leader: ["customers.view", "customers.manage"],
};

export function isBlocked(role: Role, permission: Permission): boolean {
  return BLOCKED_PERMISSIONS[role]?.includes(permission) ?? false;
}

/** Every role keeps these: everyone lands on the dashboard after signing in. */
export const REQUIRED_PERMISSIONS: readonly Permission[] = ["dashboard.view"];

/** Powerful permissions: granting them to another role asks for confirmation. */
export const SENSITIVE_PERMISSIONS: readonly Permission[] = ["users.manage", "audit.view", "refunds.manage", "reports.financial", "inventory.approve", "payments.manage"];

export type RolePermissionOverrides = Partial<Record<Role, Permission[]>>;

const PERMISSION_ORDER = new Map(ALL_PERMISSIONS.map((p, i) => [p, i]));

function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && PERMISSION_ORDER.has(value as Permission);
}

/** Valid, de-duplicated, in matrix order, with the required permissions always included. */
export function normalizePermissions(list: readonly unknown[]): Permission[] {
  const set = new Set<Permission>(REQUIRED_PERMISSIONS);
  for (const p of list) if (isPermission(p)) set.add(p);
  return [...set].sort((a, b) => PERMISSION_ORDER.get(a)! - PERMISSION_ORDER.get(b)!);
}

function buildSets(overrides: RolePermissionOverrides) {
  return Object.fromEntries(
    ([...ROLES, "sales_rep"] as const).map((role) => {
      if (role === "outlet_employee" || role === "sales_rep") return [role, new Set<Permission>()];
      const list = role === "admin" ? ALL_PERMISSIONS : (overrides[role] ?? DEFAULT_ROLE_PERMISSIONS[role]);
      const set = new Set<Permission>(role === "admin" ? list : normalizePermissions(list));
      for (const p of BLOCKED_PERMISSIONS[role] ?? []) set.delete(p);
      return [role, set];
    }),
  ) as Record<Role, Set<Permission>>;
}

let ROLE_PERMISSION_SETS = buildSets({});

/**
 * Replace the effective permissions with the defaults plus these overrides (non-admin roles only).
 * Called by the server loader; anything invalid is ignored.
 */
export function applyRolePermissionOverrides(overrides: RolePermissionOverrides | null | undefined) {
  const clean: RolePermissionOverrides = {};
  for (const role of EDITABLE_ROLES) {
    const list = overrides?.[role];
    if (Array.isArray(list)) clean[role] = normalizePermissions(list);
  }
  ROLE_PERMISSION_SETS = buildSets(clean);
}

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSION_SETS[role].has(permission);
}

/** The role's effective permissions, in matrix order. */
export function permissionsFor(role: Role): Permission[] {
  return ALL_PERMISSIONS.filter((p) => ROLE_PERMISSION_SETS[role].has(p));
}

/** What the role may do out of the box (before any administrator changes). */
export function defaultPermissionsFor(role: Role): readonly Permission[] {
  return DEFAULT_ROLE_PERMISSIONS[role];
}

export function isRole(value: unknown): value is (typeof ROLES)[number] {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Cost prices and margins are only for people who manage products or see financial reports. */
export function canSeeCost(role: Role): boolean {
  return can(role, "products.manage") || can(role, "reports.financial");
}
