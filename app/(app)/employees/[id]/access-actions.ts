"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { generateTemporaryPassword, hashPassword } from "@/lib/auth/password";
import { ROLE_INFO, type Role } from "@/lib/auth/permissions";
import { deleteUserSessions } from "@/lib/auth/session";
import { countActiveAdmins } from "@/lib/data/employees";
import { getDb, schema, hasOutletTables } from "@/lib/db";
import { createAccountSchema, formValues, roleSchema, validationError, type FormState } from "@/lib/validation";

/**
 * Login account management for one employee. All actions require `users.manage`.
 * Safeguards: nobody can lock themselves out through this panel, and the system always keeps
 * at least one active administrator.
 */

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

async function loadAccount(userId: string) {
  const db = await getDb();
  const [row] = await db
    .select({
      id: schema.users.id,
      username: schema.users.username,
      role: schema.users.role,
      isActive: schema.users.isActive,
      employeeId: schema.employees.id,
      fullName: schema.employees.fullName,
      employeeStatus: schema.employees.status,
    })
    .from(schema.users)
    .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))
    .where(eq(schema.users.id, userId));
  return row ?? null;
}

function refresh(employeeId: string) {
  invalidate("people");
  revalidatePath(`/employees/${employeeId}`);
  revalidatePath("/employees");
  revalidatePath("/roles");
}

export async function createAccount(employeeId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const parsed = createAccountSchema.safeParse({ username: formData.get("username"), role: formData.get("role") });
  if (!parsed.success) return validationError(parsed.error, values);
  const { username, role } = parsed.data;

  const db = await getDb();
  const [employee] = await db.select().from(schema.employees).where(eq(schema.employees.id, employeeId));
  if (!employee) return { status: "error", message: "This employee no longer exists." };
  if (employee.status !== "active") return { status: "error", message: "Reactivate the employee before creating a login." };

  const [existing] = await db
    .select({ employeeId: schema.users.employeeId })
    .from(schema.users)
    .where(eq(schema.users.username, username));
  if (existing) {
    return { status: "error", fieldErrors: { username: ["This username is already taken"] }, values };
  }
  const [hasAccount] = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.employeeId, employeeId));
  if (hasAccount) return { status: "error", message: "This employee already has a login." };

  const tempPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(tempPassword);

  await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(schema.users)
      .values({ employeeId, username, passwordHash, role, mustChangePassword: true })
      .returning({ id: schema.users.id });
    await audit(
      {
        actor: actorOf(auth.user),
        action: "user.create",
        entityType: "user",
        entityId: created.id,
        summary: `Created login "${username}" for ${employee.fullName} as ${ROLE_INFO[role].label}`,
        metadata: { employeeId, username, role },
      },
      tx,
    );
  });

  refresh(employeeId);
  return {
    status: "success",
    message: `Login created for ${employee.fullName}.`,
    data: { tempPassword, username },
  };
}

export async function changeRole(userId: string, role: string): Promise<FormState> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const parsed = roleSchema.safeParse(role);
  if (!parsed.success) return { status: "error", message: "Choose a valid role." };
  const newRole: Role = parsed.data;

  const account = await loadAccount(userId);
  if (!account) return { status: "error", message: "This account no longer exists." };
  if (newRole === "admin") {
    const db = await getDb();
    if (await hasOutletTables(db)) {
      const [assigned] = await db.select().from(schema.outletAssignments).where(eq(schema.outletAssignments.employeeId, account.employeeId));
      if (assigned) return { status: "error", message: "Remove the outlet assignment before promoting this employee." };
    }
  }
  if (account.role === newRole) return { status: "success", message: "No change needed." };
  if (account.id === auth.user.id) return { status: "error", message: "You can't change your own role." };
  if (account.role === "admin" && account.isActive && (await countActiveAdmins(account.id)) === 0) {
    return { status: "error", message: "This is the last active administrator. Make someone else an admin first." };
  }

  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.update(schema.users).set({ role: newRole, updatedAt: new Date() }).where(eq(schema.users.id, userId));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "user.role_change",
        entityType: "user",
        entityId: userId,
        summary: `Changed ${account.fullName}'s role from ${ROLE_INFO[account.role].label} to ${ROLE_INFO[newRole].label}`,
        metadata: { changes: { role: { from: account.role, to: newRole } } },
      },
      tx,
    );
  });

  refresh(account.employeeId);
  return { status: "success", message: `${account.fullName} is now ${ROLE_INFO[newRole].label}. The change applies on their next click.` };
}

export async function setAccountActive(userId: string, active: boolean): Promise<FormState> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return { status: "error", message: auth.error };

  const account = await loadAccount(userId);
  if (!account) return { status: "error", message: "This account no longer exists." };
  if (account.isActive === active) return { status: "success", message: "No change needed." };
  if (!active) {
    if (account.id === auth.user.id) return { status: "error", message: "You can't deactivate your own login." };
    if (account.role === "admin" && (await countActiveAdmins(account.id)) === 0) {
      return { status: "error", message: "This is the last active administrator. Make someone else an admin first." };
    }
  }
  if (active && account.employeeStatus !== "active") {
    return { status: "error", message: "Reactivate the employee first." };
  }

  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.update(schema.users).set({ isActive: active, updatedAt: new Date() }).where(eq(schema.users.id, userId));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "user.status",
        entityType: "user",
        entityId: userId,
        summary: `${active ? "Activated" : "Deactivated"} the login of ${account.fullName}`,
        metadata: { changes: { isActive: { from: !active, to: active } } },
      },
      tx,
    );
  });
  if (!active) await deleteUserSessions(userId);

  refresh(account.employeeId);
  return {
    status: "success",
    message: active ? `${account.fullName} can sign in again.` : `${account.fullName} can no longer sign in and was signed out everywhere.`,
  };
}

export async function resetPassword(userId: string): Promise<FormState> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return { status: "error", message: auth.error };

  const account = await loadAccount(userId);
  if (!account) return { status: "error", message: "This account no longer exists." };
  if (account.id === auth.user.id) {
    return { status: "error", message: "Change your own password from My profile." };
  }

  const tempPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(tempPassword);
  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx
      .update(schema.users)
      .set({
        passwordHash,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        updatedAt: new Date(),
      })
      .where(eq(schema.users.id, userId));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "user.password_reset",
        entityType: "user",
        entityId: userId,
        summary: `Reset the password of ${account.fullName}`,
      },
      tx,
    );
  });
  await deleteUserSessions(userId);

  refresh(account.employeeId);
  return {
    status: "success",
    message: `Password reset. ${account.fullName} was signed out and must choose a new password at next sign-in.`,
    data: { tempPassword, username: account.username },
  };
}

export async function unlockAccount(userId: string): Promise<FormState> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return { status: "error", message: auth.error };

  const account = await loadAccount(userId);
  if (!account) return { status: "error", message: "This account no longer exists." };

  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx
      .update(schema.users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, updatedAt: new Date() })
      .where(eq(schema.users.id, userId));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "user.unlock",
        entityType: "user",
        entityId: userId,
        summary: `Unlocked the account of ${account.fullName}`,
      },
      tx,
    );
  });

  refresh(account.employeeId);
  return { status: "success", message: `${account.fullName} can try signing in again.` };
}

export async function revokeAllSessions(userId: string): Promise<FormState> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return { status: "error", message: auth.error };

  const account = await loadAccount(userId);
  if (!account) return { status: "error", message: "This account no longer exists." };

  // Never sign out the admin's own current device from here.
  const isSelf = account.id === auth.user.id;
  const count = await deleteUserSessions(userId, isSelf ? auth.user.sessionId : undefined);
  await audit({
    actor: actorOf(auth.user),
    action: "user.sessions_revoke",
    entityType: "user",
    entityId: userId,
    summary: `Signed ${account.fullName} out of ${count} device${count === 1 ? "" : "s"}`,
  });

  refresh(account.employeeId);
  return {
    status: "success",
    message: count === 0 ? "No devices were signed in." : `Signed out of ${count} device${count === 1 ? "" : "s"}.`,
  };
}
