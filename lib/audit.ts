import "server-only";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import type { Role } from "@/lib/auth/permissions";
import { getRequestMeta } from "@/lib/request";
import { cacheTags, expireTags } from "@/lib/cache";

/**
 * Audit log writer. Every security event now, and every stock / financial transaction in later
 * parts, goes through `audit()`. Pass `tx` to write the log inside the same transaction as the
 * change, so a change can never exist without its log entry.
 */

export type AuditActor = { id: string; fullName: string; role: Role } | null;

export type AuditEntry = {
  actor: AuditActor;
  action: string;
  summary: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
};

export async function audit(entry: AuditEntry, tx?: Database | Transaction) {
  const db = tx ?? (await getDb());
  const meta = await getRequestMeta();
  await db.insert(schema.auditLogs).values({
    userId: entry.actor?.id ?? null,
    actorName: entry.actor?.fullName ?? null,
    actorRole: entry.actor?.role ?? null,
    action: entry.action,
    entityType: entry.entityType ?? null,
    entityId: entry.entityId ?? null,
    summary: entry.summary,
    metadata: entry.metadata ?? null,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  // The dashboard's activity and failed-sign-in figures are cached; every log entry expires them.
  expireTags(cacheTags.domain("audit"));
}

/** `{ field: { from, to } }` for the fields that actually changed. */
export function diff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after) as (keyof T & string)[]) {
    const from = before[key] ?? null;
    const to = after[key] ?? null;
    if (String(from) !== String(to)) changes[key] = { from, to };
  }
  return changes;
}

/** Human labels for audit action keys (used by the audit log screen). */
export const AUDIT_ACTION_GROUPS: Record<string, { label: string; actions: Record<string, string> }> = {
  auth: {
    label: "Sign-in & sessions",
    actions: {
      "auth.login": "Signed in",
      "auth.login_failed": "Failed sign-in",
      "auth.locked": "Account locked",
      "auth.logout": "Signed out",
      "auth.password_change": "Changed password",
      "auth.session_revoke": "Signed out a device",
      "auth.sessions_revoke_others": "Signed out other devices",
    },
  },
  employee: {
    label: "Employees",
    actions: {
      "employee.create": "Employee created",
      "employee.import": "Employees imported",
      "employee.update": "Employee updated",
      "employee.status": "Employee status changed",
    },
  },
  user: {
    label: "User accounts",
    actions: {
      "user.create": "Login created",
      "user.role_change": "Role changed",
      "user.status": "Account activated / deactivated",
      "user.password_reset": "Password reset",
      "user.unlock": "Account unlocked",
      "user.sessions_revoke": "All devices signed out",
    },
  },
  role: {
    label: "Role permissions",
    actions: {
      "role.permissions.update": "Role permissions changed",
      "role.permissions.reset": "Role permissions reset",
    },
  },
  product: {
    label: "Products",
    actions: {
      "product.create": "Product created",
      "product.update": "Product updated",
      "product.price_change": "Price changed",
      "product.status": "Product activated / deactivated",
      "product.image_add": "Photo added",
      "product.image_remove": "Photo removed",
      "product.import": "Products imported",
    },
  },
  category: {
    label: "Categories",
    actions: {
      "category.create": "Category created",
      "category.update": "Category updated",
      "category.status": "Category activated / deactivated",
    },
  },
  inventory: {
    label: "Inventory",
    actions: {
      "inventory.receipt_save": "Goods received note saved",
      "inventory.receipt_post": "Goods received (stock added)",
      "inventory.receipt_cancel": "Goods received note cancelled",
      "inventory.adjustment_request": "Adjustment requested",
      "inventory.adjustment_approve": "Adjustment approved",
      "inventory.adjustment_reject": "Adjustment rejected",
      "inventory.damage_record": "Damage recorded",
      "inventory.damage_dispose": "Damaged stock written off",
      "inventory.damage_restore": "Damaged stock restored",
      "inventory.unit_barcodes": "Unit barcodes made for stock on hand",
    },
  },
  customer: {
    label: "Customers",
    actions: {
      "customer.create": "Customer added",
      "customer.import": "Customers imported",
      "customer.update": "Customer updated",
      "customer.status": "Customer activated / deactivated",
    },
  },
  area: {
    label: "Areas",
    actions: { "area.create": "Area created", "area.update": "Area updated", "area.status": "Area activated / deactivated" },
  },
  trip: {
    label: "Trip expenses",
    actions: { "trip.expense": "Trip expense added", "trip.expense_delete": "Trip expense removed" },
  },
  route: {
    label: "Routes",
    actions: {
      "route.create": "Route created",
      "route.update": "Route updated",
      "route.delete": "Route deleted",
      "route.assign": "Customers added to route",
      "route.remove": "Customer removed from route",
    },
  },
  order: {
    label: "Orders",
    actions: {
      "order.create": "Order taken",
      "order.update": "Order edited",
      "order.confirm": "Order confirmed",
      "order.cancel": "Order cancelled",
    },
  },
  team: {
    label: "Delivery teams",
    actions: { "team.create": "Team created", "team.update": "Team updated", "team.status": "Team activated / deactivated" },
  },
  vehicle: {
    label: "Vehicles",
    actions: {
      "vehicle.create": "Vehicle added",
      "vehicle.update": "Vehicle updated",
      "vehicle.status": "Vehicle status changed",
      "vehicle.active": "Vehicle activated / deactivated",
    },
  },
  delivery: {
    label: "Deliveries",
    actions: {
      "delivery.assign": "Order assigned to a team",
      "delivery.unassign": "Order taken back from a team",
      "delivery.dispatch": "Delivery run started",
      "delivery.complete": "Delivery completed",
      "delivery.fail": "Delivery failed",
      "delivery.trip_end": "Trip ended",
    },
  },
  transfer: {
    label: "Vehicle loading",
    actions: {
      "transfer.request": "Loading requested",
      "transfer.approve": "Loading approved (stock moved)",
      "transfer.reject": "Loading rejected",
      "transfer.cancel": "Loading request cancelled",
    },
  },
  return: {
    label: "Vehicle returns",
    actions: { "return.declare": "Return declared", "return.post": "Return checked (stock back)", "return.cancel": "Return cancelled" },
  },
  discrepancy: {
    label: "Stock discrepancies",
    actions: { "discrepancy.resolve": "Discrepancy resolved" },
  },
  sale: {
    label: "Sales (POS)",
    actions: { "sale.create": "Sale made", "sale.void": "Sale voided" },
  },
  pos: {
    label: "POS approvals",
    actions: { "pos.approval_failed": "Wrong team leader password" },
  },
  payment: {
    label: "Payments",
    actions: {
      "payment.create": "Payment recorded",
      "payment.verify": "Payment verified",
      "payment.reject": "Payment rejected",
      "payment.allocate": "Advance allocated",
      "payment.void": "Payment voided",
    },
  },
  installment: {
    label: "Installment plans",
    actions: { "installment.create": "Installment plan set up", "installment.cancel": "Installment plan cancelled" },
  },
  handover: {
    label: "Cash hand-overs",
    actions: { "handover.create": "Cash handed over", "handover.confirm": "Hand-over received", "handover.cancel": "Hand-over cancelled" },
  },
  refund: {
    label: "Returns & refunds",
    actions: { "refund.create": "Return / refund recorded" },
  },
  report: {
    label: "Reports",
    actions: { "report.export": "Report downloaded" },
  },
  settings: {
    label: "Settings",
    actions: { "settings.update": "Setting changed" },
  },
  system: {
    label: "System",
    actions: { "system.bootstrap": "First-run setup" },
  },
};

export function auditActionLabel(action: string): string {
  const group = AUDIT_ACTION_GROUPS[action.split(".")[0]];
  return group?.actions[action] ?? action;
}
