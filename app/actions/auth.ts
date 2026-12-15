"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth/dal";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { clearSessionCookie, deleteSession, deleteUserSessions } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { changePasswordSchema, validationError, type FormState } from "@/lib/validation";

export async function logout() {
  const user = await getCurrentUser();
  if (user) {
    await deleteSession(user.sessionId);
    await audit({
      actor: { id: user.id, fullName: user.fullName, role: user.role },
      action: "auth.logout",
      entityType: "user",
      entityId: user.id,
      summary: `${user.fullName} signed out`,
    });
  }
  await clearSessionCookie();
  redirect("/login");
}

/**
 * Change own password. Used by the forced first-login screen and by My Profile.
 * Signs out every other device so a leaked old password stops working everywhere.
 */
export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) return validationError(parsed.error);

  if (parsed.data.newPassword.toLowerCase().includes(user.username)) {
    return { status: "error", fieldErrors: { newPassword: ["Don't include your username in the password"] } };
  }

  const db = await getDb();
  const [record] = await db
    .select({ passwordHash: schema.users.passwordHash })
    .from(schema.users)
    .where(eq(schema.users.id, user.id));

  if (!record || !(await verifyPassword(parsed.data.currentPassword, record.passwordHash))) {
    return { status: "error", fieldErrors: { currentPassword: ["Current password is incorrect"] } };
  }

  const wasForced = user.mustChangePassword;
  const passwordHash = await hashPassword(parsed.data.newPassword);

  await db.transaction(async (tx) => {
    await tx
      .update(schema.users)
      .set({ passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), updatedAt: new Date() })
      .where(eq(schema.users.id, user.id));
    await audit(
      {
        actor: { id: user.id, fullName: user.fullName, role: user.role },
        action: "auth.password_change",
        entityType: "user",
        entityId: user.id,
        summary: wasForced
          ? `${user.fullName} set a new password (required change)`
          : `${user.fullName} changed their password`,
      },
      tx,
    );
  });
  await deleteUserSessions(user.id, user.sessionId);

  if (wasForced) redirect("/dashboard");
  invalidate("people");
  revalidatePath("/profile");
  return { status: "success", message: "Password changed. Your other devices have been signed out." };
}

/** Sign out one of my own devices. */
export async function revokeMySession(sessionId: string): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (sessionId === user.sessionId) {
    return { status: "error", message: "Use “Sign out” to end the session on this device." };
  }
  const db = await getDb();
  const deleted = await db
    .delete(schema.sessions)
    .where(and(eq(schema.sessions.id, sessionId), eq(schema.sessions.userId, user.id)))
    .returning({ userAgent: schema.sessions.userAgent });
  if (deleted.length === 0) return { status: "error", message: "That device was already signed out." };

  await audit({
    actor: { id: user.id, fullName: user.fullName, role: user.role },
    action: "auth.session_revoke",
    entityType: "user",
    entityId: user.id,
    summary: `${user.fullName} signed out a device`,
    metadata: { device: deleted[0].userAgent },
  });
  invalidate("people");
  revalidatePath("/profile");
  return { status: "success", message: "Device signed out." };
}

/** Sign out every device except this one. */
export async function revokeMyOtherSessions(): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const count = await deleteUserSessions(user.id, user.sessionId);
  await audit({
    actor: { id: user.id, fullName: user.fullName, role: user.role },
    action: "auth.sessions_revoke_others",
    entityType: "user",
    entityId: user.id,
    summary: `${user.fullName} signed out ${count} other device${count === 1 ? "" : "s"}`,
  });
  invalidate("people");
  revalidatePath("/profile");
  return {
    status: "success",
    message: count === 0 ? "No other devices were signed in." : `Signed out ${count} other device${count === 1 ? "" : "s"}.`,
  };
}
