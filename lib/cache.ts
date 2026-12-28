import "server-only";
import { revalidateTag, updateTag } from "next/cache";
import { permissionsFor, type Permission, type Role } from "@/lib/auth/permissions";
import { emitDataChange } from "@/lib/live-changes";

/**
 * Cache-first reads — the one place that names cache tags.
 *
 * The app uses Next.js `"use cache"` (in-memory, per server process; no extra service to run).
 * Cached reads live in lib/data/cached.ts and are:
 *   - tagged with the data domains they read (`erp:stock`, `erp:orders`, …),
 *   - given a lifetime profile from next.config.ts (`live` or `reference`),
 *   - keyed by their arguments — user-specific reads take a `Viewer`, so one person's figures are
 *     never served to another, and a change to a role's permissions gives a new key.
 *
 * Every Server Action that changes data calls `invalidate(...)` with the domains it touched,
 * after its transaction has committed (the actions' `refresh()` helpers). The next read waits
 * for fresh data, so the person who made the change always sees it.
 *
 * Never cached here: sessions and sign-in, anything a Server Action reads to validate a change,
 * and editable forms. Those always read the database.
 */

export const CACHE_DOMAINS = [
  "catalog", // products, categories, prices
  "stock", // warehouse and vehicle stock, receipts, adjustments, damage
  "customers", // customers, areas
  "orders",
  "deliveries", // deliveries, loadings, returns, discrepancies
  "fleet", // teams, vehicles, members
  "money", // POS sales, payments, hand-overs, refunds
  "people", // employees, logins
  "notifications",
  "audit", // audit log (expired by every audit() write)
] as const;
export type CacheDomain = (typeof CACHE_DOMAINS)[number];

export const cacheTags = {
  domain: (d: CacheDomain) => `erp:${d}`,
  /** One user's notification bell (read state). */
  userNotifications: (userId: string) => `erp:notifications:user:${userId}`,
};

/** The tags for a set of domains, for `cacheTag(...)`. */
export function tagsFor(...domains: CacheDomain[]): string[] {
  return domains.map(cacheTags.domain);
}

/** Domains that business reports and dashboard sales figures read. */
export const SALES_DOMAINS: CacheDomain[] = ["catalog", "stock", "customers", "orders", "deliveries", "fleet", "money"];

/**
 * Expire cached reads after a change. Call it once the transaction has committed.
 * In a Server Action this is `updateTag` (read-your-own-writes: the next request waits for fresh
 * data); elsewhere (route handlers, scripts) it falls back to an immediate `revalidateTag`.
 */
export function invalidate(...domains: CacheDomain[]) {
  // Stock coming in fills orders waiting for it (backorders), so a stock change can change orders.
  const all = domains.includes("stock") ? [...domains, "orders" as const] : domains;
  expireTags(...new Set(all.map(cacheTags.domain)));
  // Tell open tabs (their pages refresh on this instead of polling).
  emitDataChange([...new Set(all)]);
}

export function expireTags(...tags: string[]) {
  for (const tag of tags) {
    try {
      updateTag(tag);
    } catch {
      try {
        revalidateTag(tag, { expire: 0 });
      } catch {
        // Outside a request (e.g. a script): nothing is cached there.
      }
    }
  }
}

/**
 * Who is looking, reduced to what scoped queries need — the cache key for user-specific reads.
 * `permissions` makes an administrator's change to a role's permissions produce new keys at once.
 */
export type Viewer = { id: string; role: Role; employeeId: string; permissions: Permission[] };

export function viewerOf(user: { id: string; role: Role; employeeId: string }): Viewer {
  return { id: user.id, role: user.role, employeeId: user.employeeId, permissions: permissionsFor(user.role) };
}
