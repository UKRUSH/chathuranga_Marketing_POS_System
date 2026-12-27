import "server-only";
import { cache } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE } from "./constants";
import { can, type Permission } from "./permissions";
import { syncRolePermissions } from "./role-permissions";
import { validateSessionToken, type SessionUser } from "./session";

/**
 * Data Access Layer: the real authentication and authorization check.
 * Every page section and every Server Action goes through these functions.
 * (proxy.ts only does a fast cookie-presence redirect.)
 *
 * The session is read per request (not cached across requests) so that deactivating a user
 * or changing a role takes effect on their very next click.
 */

export type CurrentUser = SessionUser;

/** What scoped queries need to know about a user (a cache `Viewer` satisfies it too). */
export type UserScope = Pick<CurrentUser, "id" | "role" | "employeeId">;

/** Deduplicated per request with React `cache`. Returns null when signed out. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  // Session validation reads the clock and the database. With Partial Prefetching, cookies()
  // can resolve during a runtime prefetch, so fence the rest to real request time.
  await io();
  const user = await validateSessionToken(token);
  // Load any administrator changes to role permissions before anything checks them.
  if (user) await syncRolePermissions();
  return user;
});

/**
 * Use in pages/layouts: redirects to /login when signed out and to /change-password while a
 * password change is pending.
 */
export async function requireUser(options?: { allowPendingPasswordChange?: boolean; outlet?: boolean }): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword && !options?.allowPendingPasswordChange) redirect("/change-password");
  if (user.outletOnly && !options?.outlet && !options?.allowPendingPasswordChange) redirect("/outlat");
  return user;
}

/** Use in pages: returns the user and whether they hold the permission (render "Access denied" if not). */
export async function authorize(permission: Permission, ...orAny: Permission[]) {
  const user = await requireUser();
  return { user, allowed: can(user.role, permission) || orAny.some((p) => can(user.role, p)) };
}

export type ActionAuth =
  | { ok: true; user: CurrentUser }
  | { ok: false; error: string };

/** Use in Server Actions: never redirects, returns an error message instead. */
export async function authorizeAction(permission?: Permission): Promise<ActionAuth> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has ended. Please sign in again." };
  if (user.mustChangePassword) return { ok: false, error: "Please change your password first." };
  if (user.outletOnly) return { ok: false, error: "This login is restricted to Outlat." };
  if (permission && !can(user.role, permission)) {
    return { ok: false, error: "You don't have permission to do this." };
  }
  return { ok: true, user };
}
