"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { defaultPermissionsFor, EDITABLE_ROLES, normalizePermissions, PERMISSION_LABELS, ROLE_INFO, type Permission, type Role, type RolePermissionOverrides } from "@/lib/auth/permissions";
import { afterRolePermissionsSaved, getRolePermissionOverrides, storeRolePermissionOverrides, syncRolePermissions } from "@/lib/auth/role-permissions";
import { getDb } from "@/lib/db";
import type { FormState } from "@/lib/validation";

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Change what a role may do. Only the Admin role can do this (not merely someone holding a
 * permission an admin granted), and Admin's own permissions can't be changed.
 * `permissions = null` resets the role to its defaults.
 */
export async function saveRolePermissions(role: string, permissions: string[] | null): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  if (auth.user.role !== "admin") return { status: "error", message: "Only an administrator can change role permissions." };
  if (!(EDITABLE_ROLES as string[]).includes(role)) return { status: "error", message: "Admin always has every permission — it can't be changed." };
  const r = role as Role;

  // Start from the latest stored overrides (another admin may have just changed a different role).
  await syncRolePermissions(true);
  const { overrides } = await getRolePermissionOverrides();
  const defaults = [...defaultPermissionsFor(r)];
  const before = overrides[r] ?? normalizePermissions(defaults);
  const next: RolePermissionOverrides = { ...overrides };
  let after: Permission[];
  if (permissions === null) {
    delete next[r];
    after = normalizePermissions(defaults);
  } else {
    after = normalizePermissions(Array.isArray(permissions) ? permissions : []);
    // Matching the defaults exactly is stored as "no override", so future default changes apply.
    if (sameSet(after, normalizePermissions(defaults))) delete next[r];
    else next[r] = after;
  }

  const added = after.filter((p) => !before.includes(p));
  const removed = before.filter((p) => !after.includes(p));
  if (!added.length && !removed.length) return { status: "success", message: `No changes to ${ROLE_INFO[r].label}.` };

  const db = await getDb();
  await db.transaction(async (tx) => {
    await storeRolePermissionOverrides(tx, next, auth.user);
    const parts = [added.length ? `added ${added.map((p) => PERMISSION_LABELS[p]).join(", ")}` : "", removed.length ? `removed ${removed.map((p) => PERMISSION_LABELS[p]).join(", ")}` : ""].filter(Boolean);
    await audit(
      {
        actor: { id: auth.user.id, fullName: auth.user.fullName, role: auth.user.role },
        action: permissions === null ? "role.permissions.reset" : "role.permissions.update",
        entityType: "role",
        entityId: r,
        summary: `${permissions === null ? "Reset" : "Changed"} ${ROLE_INFO[r].label} permissions: ${parts.join("; ")}`,
        metadata: { role: r, added, removed },
      },
      tx,
    );
  });
  afterRolePermissionsSaved(next);
  // Menus and pages everywhere depend on permissions.
  revalidatePath("/", "layout");
  return {
    status: "success",
    message: permissions === null ? `${ROLE_INFO[r].label} is back to its default permissions.` : `${ROLE_INFO[r].label} permissions saved (${added.length} added, ${removed.length} removed).`,
  };
}
