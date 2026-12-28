import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { cacheTags, SALES_DOMAINS, tagsFor, type Viewer } from "@/lib/cache";
import * as audit from "@/lib/data/audit";
import * as dashboard from "@/lib/data/dashboard";
import * as delivery from "@/lib/data/delivery";
import * as installments from "@/lib/data/installments";
import * as inventory from "@/lib/data/inventory";
import * as orders from "@/lib/data/orders";
import * as payments from "@/lib/data/payments";
import * as pos from "@/lib/data/pos";
import * as products from "@/lib/data/products";
import * as vehicleStock from "@/lib/data/vehicle-stock";
import { listNotifications, unreadCount } from "@/lib/notifications";
import type { ReportParams, ReportResult } from "@/lib/reports/types";

/**
 * Cache-first reads (see lib/cache.ts for tags, lifetimes and invalidation).
 *
 * Each function is the cached form of a read in lib/data: same result, but served from memory
 * while fresh, refreshed in the background once stale, and expired at once by any Server Action
 * that changes a domain it reads. Concurrent requests for the same key share one database query.
 *
 * Arguments are the cache key. User-specific reads take a `Viewer` (id, role, team link and the
 * role's permissions), so cached figures are only ever served to the same scope that produced
 * them. Authorization still happens before these are called — they are display data only, never
 * used to validate a change.
 */

/* ---------------- Menu badge (every page) ---------------- */

export async function lowStockCount() {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("catalog", "stock"));
  return inventory.lowStockCount();
}

/* ---------------- Notification bell (every page) ---------------- */

/**
 * The bell's first render. `asOf` is when this snapshot was read: the live stream starts from
 * there, so nothing created after a cached snapshot is ever missed.
 */
export async function notificationBell(viewer: Viewer) {
  "use cache";
  cacheLife("live");
  cacheTag(cacheTags.domain("notifications"), cacheTags.userNotifications(viewer.id));
  const asOf = new Date().toISOString();
  const [list, unread] = await Promise.all([listNotifications(viewer, { limit: 15 }), unreadCount(viewer)]);
  return { items: list.items, unread, asOf };
}

/* ---------------- Dashboard ---------------- */

export async function coreStats() {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("people"));
  return dashboard.coreStats();
}

export async function salesOverview(viewer: Viewer, today: string) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor(...SALES_DOMAINS));
  return dashboard.salesOverview(viewer, today);
}

export async function topProducts(viewer: Viewer, today: string, limit?: number) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor(...SALES_DOMAINS));
  return dashboard.topProducts(viewer, today, limit);
}

export async function teamPerformance(today: string) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor(...SALES_DOMAINS));
  return dashboard.teamPerformance(today);
}

export async function vehiclePerformance(today: string) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor(...SALES_DOMAINS));
  return dashboard.vehiclePerformance(today);
}

export async function ordersByStatus(today: string) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("orders", "deliveries"));
  return dashboard.ordersByStatus(today);
}

export async function pendingDeliveries(viewer: Viewer, today: string, limit?: number) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("deliveries", "orders", "customers", "fleet"));
  return dashboard.pendingDeliveries(viewer, today, limit);
}

export async function collectionsOverview(viewer: Viewer, today: string) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("money"));
  return dashboard.collectionsOverview(viewer, today);
}

export async function paymentDashboard(today: string, viewer: Viewer) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("money", "fleet"));
  return payments.paymentDashboard(today, viewer);
}

export async function receivablesTotal() {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("money", "deliveries"));
  return payments.receivablesTotal();
}

export async function overdueInstallments(today: string) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("money", "deliveries", "customers"));
  return installments.overdueInstallments(today);
}

export async function inventorySummary() {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("catalog", "stock"));
  return inventory.inventorySummary();
}

export async function lowStockProducts(limit?: number) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("catalog", "stock"));
  return inventory.lowStockProducts(limit);
}

export async function productStats() {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("catalog"));
  return products.productStats();
}

export async function vehicleStockSummary(viewer: Viewer) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("deliveries", "stock", "fleet"));
  return vehicleStock.vehicleStockSummary(viewer);
}

export async function unassignedOrderCount(today: string) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("orders", "deliveries"));
  return delivery.unassignedOrderCount(today);
}

export async function orderDashboardStats(today: string) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("orders", "deliveries"));
  return orders.orderDashboardStats(today);
}

/** Delivery counts (team-scoped for crews) and vehicle availability. */
export async function deliveryDashboardStats(today: string, viewer: Viewer) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("deliveries", "fleet"));
  return delivery.deliveryDashboardStats(today, viewer);
}

/** The team someone works with today — their day crew, else their regular crew. */
export async function teamOnDay(employeeId: string, today: string) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("fleet", "people"));
  return delivery.teamOnDay(employeeId, today);
}

/** POS sales today / this month, scoped like the Sales page. */
export async function salesSummary(today: string, viewer: Viewer) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("money"));
  return pos.salesSummary(today, viewer);
}

/* ---------------- Audit (dashboard) ---------------- */

/** Latest log entries: everyone's for auditors (`userId` null), otherwise the viewer's own. */
export async function recentAuditLogs(limit: number, userId: string | null) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("audit"));
  return audit.recentAuditLogs(limit, userId ? { userId } : {});
}

/** Failed / locked sign-ins in the 24 h before `asOf` (ms, rounded by the caller so it can be shared). */
export async function failedLoginsSince(asOf: number) {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor("audit"));
  return audit.failedLoginsSince(new Date(asOf - 24 * 60 * 60 * 1000));
}

/* ---------------- Reports ---------------- */

/** Team / category / area / vehicle choices for report filters. */
export async function reportFilterOptions() {
  "use cache";
  cacheLife("reference");
  cacheTag(...tagsFor("catalog", "customers", "fleet"));
  const { filterOptions } = await import("@/lib/reports");
  return filterOptions();
}

/**
 * One report's result. Who may run it was checked by the caller; what they may see is already in
 * the key: `params.scopedTeam` (team leaders see their team only) and `canSeeCost`.
 */
export async function reportResult(slug: string, params: ReportParams & { scopedTeam: string | null }, subtitle: string, canSeeCost: boolean): Promise<ReportResult | null> {
  "use cache";
  cacheLife("live");
  cacheTag(...tagsFor(...SALES_DOMAINS));
  const { getReport } = await import("@/lib/reports");
  const def = getReport(slug);
  return def ? def.run(params, { subtitle, canSeeCost }) : null;
}
