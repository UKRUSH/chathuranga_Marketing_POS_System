"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { LOCKOUT_MS, MAX_FAILED_LOGINS } from "@/lib/auth/constants";
import { getDummyHash, verifyPassword } from "@/lib/auth/password";
import { isRole } from "@/lib/auth/permissions";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { getRequestMeta } from "@/lib/request";
import { formValues, loginSchema, validationError, type FormState } from "@/lib/validation";

const GENERIC_ERROR = "Incorrect username or password.";

/** Only allow redirects back into this app (blocks open-redirects like `//evil.com`). */
function safeRedirectPath(value: FormDataEntryValue | null): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return "/dashboard";
  }
  return value;
}

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = formValues(formData, ["password"]);
  const parsed = loginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
  });
  if (!parsed.success) return validationError(parsed.error, values);

  const { username, password } = parsed.data;
  const db = await getDb();
  const [user] = await db
    .select({
      id: schema.users.id,
      passwordHash: schema.users.passwordHash,
      role: schema.users.role,
      isActive: schema.users.isActive,
      mustChangePassword: schema.users.mustChangePassword,
      failedLoginAttempts: schema.users.failedLoginAttempts,
      lockedUntil: schema.users.lockedUntil,
      fullName: schema.employees.fullName,
      employeeStatus: schema.employees.status,
    })
    .from(schema.users)
    .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))
    .where(eq(schema.users.username, username));

  // Unknown username: spend the same time as a real check so timing doesn't reveal accounts.
  if (!user) {
    await verifyPassword(password, await getDummyHash());
    await audit({
      actor: null,
      action: "auth.login_failed",
      summary: `Failed sign-in for unknown username "${username}"`,
      metadata: { username, reason: "unknown_username" },
    });
    return { status: "error", message: GENERIC_ERROR, values };
  }

  const actor = { id: user.id, fullName: user.fullName, role: user.role };
  const now = Date.now();

  if (user.lockedUntil && user.lockedUntil.getTime() > now) {
    const minutes = Math.ceil((user.lockedUntil.getTime() - now) / 60000);
    await audit({
      actor,
      action: "auth.login_failed",
      entityType: "user",
      entityId: user.id,
      summary: `Sign-in blocked for ${user.fullName}: account is locked`,
      metadata: { username, reason: "locked" },
    });
    return {
      status: "error",
      message: `Too many failed attempts. This account is locked for ${minutes} more minute${minutes === 1 ? "" : "s"}, or ask an administrator to unlock it.`,
      values,
    };
  }

  const valid = await verifyPassword(password, user.passwordHash);

  if (!valid) {
    const attempts = user.failedLoginAttempts + 1;
    const lock = attempts >= MAX_FAILED_LOGINS;
    await db
      .update(schema.users)
      .set({
        failedLoginAttempts: lock ? 0 : attempts,
        lockedUntil: lock ? new Date(now + LOCKOUT_MS) : null,
      })
      .where(eq(schema.users.id, user.id));
    await audit({
      actor,
      action: lock ? "auth.locked" : "auth.login_failed",
      entityType: "user",
      entityId: user.id,
      summary: lock
        ? `${user.fullName}'s account was locked after ${MAX_FAILED_LOGINS} failed sign-in attempts`
        : `Failed sign-in for ${user.fullName} (attempt ${attempts} of ${MAX_FAILED_LOGINS})`,
      metadata: { username, reason: "wrong_password", attempts },
    });
    if (lock) {
      return {
        status: "error",
        message: `Too many failed attempts. This account is locked for ${LOCKOUT_MS / 60000} minutes.`,
        values,
      };
    }
    return { status: "error", message: GENERIC_ERROR, values };
  }

  // Correct password from here on, so it's safe to say why access is refused.
  if (!isRole(user.role) || !user.isActive || user.employeeStatus !== "active") {
    await audit({
      actor,
      action: "auth.login_failed",
      entityType: "user",
      entityId: user.id,
      summary: `Sign-in refused for ${user.fullName}: account is deactivated`,
      metadata: { username, reason: "inactive" },
    });
    return { status: "error", message: "This account is deactivated. Please contact your administrator.", values };
  }

  await db
    .update(schema.users)
    .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date(now) })
    .where(eq(schema.users.id, user.id));

  const { token, sessionId, expiresAt } = await createSession(user.id, await getRequestMeta());
  await setSessionCookie(token, expiresAt);
  await audit({
    actor,
    action: "auth.login",
    entityType: "user",
    entityId: user.id,
    summary: `${user.fullName} signed in`,
    metadata: { sessionId: sessionId.slice(0, 12) },
  });

  redirect(user.mustChangePassword ? "/change-password" : safeRedirectPath(formData.get("from")));
}
