import "server-only";
import { and, eq } from "drizzle-orm";
import { audit } from "@/lib/audit";
import { getDb, schema } from "@/lib/db";
import { LOCKOUT_MS, MAX_FAILED_LOGINS } from "./constants";
import { getDummyHash, verifyPassword } from "./password";
import { can } from "./permissions";

/**
 * On-the-spot approval by a supervisor: the team leader (or an admin) types their own username
 * and password on the seller's phone. Wrong passwords count towards the normal sign-in lockout,
 * so this can't be used to guess passwords. With no team (office counter sales) only an admin
 * can approve.
 */
export async function verifySupervisor(
  input: { username: string; password: string },
  teamId: string | null,
  purpose: string,
): Promise<{ ok: true; user: { id: string; fullName: string } } | { ok: false; error: string }> {
  const username = String(input.username ?? "").trim().toLowerCase();
  const password = String(input.password ?? "");
  if (!username || !password) return { ok: false, error: "The team leader must enter their username and password." };
  const db = await getDb();
  const [user] = await db
    .select({
      id: schema.users.id,
      employeeId: schema.users.employeeId,
      passwordHash: schema.users.passwordHash,
      role: schema.users.role,
      isActive: schema.users.isActive,
      failedLoginAttempts: schema.users.failedLoginAttempts,
      lockedUntil: schema.users.lockedUntil,
      fullName: schema.employees.fullName,
      employeeStatus: schema.employees.status,
    })
    .from(schema.users)
    .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))
    .where(eq(schema.users.username, username));

  const refused = "Approval refused: wrong username or password.";
  if (!user) {
    await verifyPassword(password, await getDummyHash());
    return { ok: false, error: refused };
  }
  const now = Date.now();
  if (user.lockedUntil && user.lockedUntil.getTime() > now) return { ok: false, error: "That account is locked after too many wrong passwords." };
  if (!(await verifyPassword(password, user.passwordHash))) {
    const attempts = user.failedLoginAttempts + 1;
    const lock = attempts >= MAX_FAILED_LOGINS;
    await db
      .update(schema.users)
      .set({ failedLoginAttempts: lock ? 0 : attempts, lockedUntil: lock ? new Date(now + LOCKOUT_MS) : null })
      .where(eq(schema.users.id, user.id));
    await audit({
      actor: { id: user.id, fullName: user.fullName, role: user.role },
      action: lock ? "auth.locked" : "pos.approval_failed",
      entityType: "user",
      entityId: user.id,
      summary: `Wrong password when approving ${purpose} for ${user.fullName}${lock ? " — account locked" : ""}`,
    });
    return { ok: false, error: refused };
  }
  if (!user.isActive || user.employeeStatus !== "active") return { ok: false, error: "That account is deactivated." };
  if (user.failedLoginAttempts > 0) await db.update(schema.users).set({ failedLoginAttempts: 0 }).where(eq(schema.users.id, user.id));
  if (!can(user.role, "discounts.authorize")) return { ok: false, error: `${user.fullName} can't approve this.` };
  // Admins can approve for any team; a team leader only for their own team.
  if (!can(user.role, "users.manage")) {
    if (!teamId) return { ok: false, error: `${user.fullName} can't approve this — an admin must.` };
    const [member] = await db
      .select({ role: schema.teamMembers.role })
      .from(schema.teamMembers)
      .where(and(eq(schema.teamMembers.employeeId, user.employeeId), eq(schema.teamMembers.teamId, teamId)));
    if (member?.role !== "leader") return { ok: false, error: `${user.fullName} isn't this team's leader.` };
  }
  return { ok: true, user: { id: user.id, fullName: user.fullName } };
}
