import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { setSetting } from "@/lib/settings";
import { applyRolePermissionOverrides, EDITABLE_ROLES, normalizePermissions, type Permission, type RolePermissionOverrides } from "./permissions";

/**
 * Administrator-edited role permissions, stored as one app setting:
 *   { office: [...], inventory: [...], ... }  — a role that isn't listed uses its defaults.
 *
 * `can()` is synchronous and used everywhere, so the overrides live in memory and are refreshed
 * from the database at most every few seconds (and immediately after a change in this process).
 * Every signed-in request syncs first (see getCurrentUser), so other server instances pick up a
 * change within REFRESH_MS.
 */

const KEY = "auth.rolePermissions";
const REFRESH_MS = 10_000;

let loadedAt = 0;
let inflight: Promise<void> | null = null;

function parse(value: unknown): RolePermissionOverrides {
  const out: RolePermissionOverrides = {};
  if (!value || typeof value !== "object") return out;
  for (const role of EDITABLE_ROLES) {
    const list = (value as Record<string, unknown>)[role];
    if (Array.isArray(list)) out[role] = normalizePermissions(list);
  }
  return out;
}

/** Make sure the in-memory permissions match the database (cheap when recently loaded). */
export async function syncRolePermissions(force = false): Promise<void> {
  if (!force && Date.now() - loadedAt < REFRESH_MS) return;
  inflight ??= (async () => {
    try {
      const db = await getDb();
      const [row] = await db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, KEY));
      applyRolePermissionOverrides(parse(row?.value));
      loadedAt = Date.now();
    } catch (error) {
      // Keep the last known permissions (or the defaults) rather than failing the request.
      console.error("[permissions] could not load role permissions", error);
    } finally {
      inflight = null;
    }
  })();
  await inflight;
}

/** The stored overrides plus who changed them last (for the Roles page). */
export async function getRolePermissionOverrides() {
  const db = await getDb();
  const [row] = await db
    .select({ value: schema.appSettings.value, updatedAt: schema.appSettings.updatedAt, updatedByName: schema.appSettings.updatedByName })
    .from(schema.appSettings)
    .where(eq(schema.appSettings.key, KEY));
  return { overrides: parse(row?.value), updatedAt: row?.updatedAt ?? null, updatedByName: row?.updatedByName ?? null };
}

/** Store the overrides (inside the caller's transaction) — call `afterRolePermissionsSaved` once it commits. */
export async function storeRolePermissionOverrides(tx: Database | Transaction, overrides: RolePermissionOverrides, by: { id: string; fullName: string }) {
  await setSetting(tx, KEY, overrides, by);
}

/** Apply a saved change in this process straight away. */
export function afterRolePermissionsSaved(overrides: RolePermissionOverrides) {
  applyRolePermissionOverrides(overrides);
  loadedAt = Date.now();
}

export type { Permission };
