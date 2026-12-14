/**
 * Notification types and how they look. Shared by server and client — no server imports.
 * `tone` picks the icon colour; the icon itself is chosen in the client components.
 */

export const NOTIFICATION_TYPES = {
  "order.new": { label: "New order", group: "orders", tone: "primary" },
  "delivery.assigned": { label: "Order assigned", group: "delivery", tone: "primary" },
  "delivery.completed": { label: "Delivered", group: "delivery", tone: "success" },
  "delivery.failed": { label: "Not delivered", group: "delivery", tone: "danger" },
  "stock.low": { label: "Low stock", group: "stock", tone: "warning" },
  "stock.out": { label: "Out of stock", group: "stock", tone: "danger" },
  "adjustment.pending": { label: "Adjustment to approve", group: "stock", tone: "primary" },
  "loading.requested": { label: "Loading request", group: "vehicle", tone: "primary" },
  "loading.approved": { label: "Loading approved", group: "vehicle", tone: "success" },
  "loading.rejected": { label: "Loading rejected", group: "vehicle", tone: "danger" },
  "return.declared": { label: "Return to check", group: "vehicle", tone: "primary" },
  "discrepancy.recorded": { label: "Stock discrepancy", group: "vehicle", tone: "danger" },
  "payment.received": { label: "Payment received", group: "payments", tone: "success" },
  "payment.pending": { label: "Payment to verify", group: "payments", tone: "warning" },
  "payment.verified": { label: "Payment verified", group: "payments", tone: "success" },
  "payment.rejected": { label: "Payment rejected", group: "payments", tone: "danger" },
  "handover.submitted": { label: "Cash hand-over", group: "payments", tone: "primary" },
  "handover.confirmed": { label: "Hand-over received", group: "payments", tone: "success" },
} as const;

export type NotificationType = keyof typeof NOTIFICATION_TYPES;
export type NotificationGroup = (typeof NOTIFICATION_TYPES)[NotificationType]["group"];

export const NOTIFICATION_GROUPS: Record<NotificationGroup, string> = {
  orders: "Orders",
  delivery: "Deliveries",
  stock: "Stock",
  vehicle: "Vehicle stock",
  payments: "Payments",
};

/** What the bell and the notification centre receive (dates as ISO strings). */
export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  actorName: string | null;
  createdAt: string;
  read: boolean;
};

export function notificationMeta(type: string) {
  return NOTIFICATION_TYPES[type as NotificationType] ?? { label: "Notice", group: "orders" as NotificationGroup, tone: "primary" as const };
}
