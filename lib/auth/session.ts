import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, ne, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb, schema, hasOutletTables } from "@/lib/db";
import { isRole, type Role } from "./permissions";
import {
  SESSION_COOKIE,
  SESSION_REFRESH_THRESHOLD_MS,
  SESSION_TOUCH_INTERVAL_MS,
  SESSION_TTL_MS,
} from "./constants";

/**
 * Database-backed sessions.
 * The cookie holds a random 256-bit token; the database stores only its SHA-256 hash, so a
 * leaked database cannot be used to log in. Deleting rows signs devices out immediately.
 */

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type SessionUser = {
  sessionId: string;
  id: string;
  username: string;
  role: Role;
  mustChangePassword: boolean;
  employeeId: string;
  outletOnly: boolean;
  outletId: string | null;
  employeeCode: string;
  fullName: string;
  designation: string;
};

export async function createSession(
  userId: string,
  meta: { ipAddress: string | null; userAgent: string | null },
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const sessionId = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const db = await getDb();
  await db.insert(schema.sessions).values({
    id: sessionId,
    userId,
    expiresAt,
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });
  return { token, sessionId, expiresAt };
}

/** Looks the token up, enforces expiry and account status, and slides the expiry forward. */
export async function validateSessionToken(token: string): Promise<SessionUser | null> {
  const sessionId = hashToken(token);
  const db = await getDb();
  const installed = await hasOutletTables(db);
  const [row] = await db
    .select({
      sessionId: schema.sessions.id,
      expiresAt: schema.sessions.expiresAt,
      lastSeenAt: schema.sessions.lastSeenAt,
      id: schema.users.id,
      username: schema.users.username,
      role: schema.users.role,
      isActive: schema.users.isActive,
      mustChangePassword: schema.users.mustChangePassword,
      employeeId: schema.employees.id,
      outletId: installed
          ? sql<string | null>`(select outlet_id from outlet_assignments where employee_id = ${schema.employees.id})`
          : sql<null>`null`,
      employeeCode: schema.employees.code,
      employeeStatus: schema.employees.status,
      fullName: schema.employees.fullName,
      designation: schema.employees.designation,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))

    .where(eq(schema.sessions.id, sessionId));

  if (!row) return null;

  const now = Date.now();
  if (row.expiresAt.getTime() <= now || !isRole(row.role) || !row.isActive || row.employeeStatus !== "active") {
    await db.delete(schema.sessions).where(eq(schema.sessions.id, sessionId));
    return null;
  }

  const needsRefresh = row.expiresAt.getTime() - now < SESSION_REFRESH_THRESHOLD_MS;
  const needsTouch = now - row.lastSeenAt.getTime() > SESSION_TOUCH_INTERVAL_MS;
  if (needsRefresh || needsTouch) {
    await db
      .update(schema.sessions)
      .set({
        lastSeenAt: new Date(now),
        ...(needsRefresh ? { expiresAt: new Date(now + SESSION_TTL_MS) } : {}),
      })
      .where(eq(schema.sessions.id, sessionId));
  }

  return {
    sessionId: row.sessionId,
    id: row.id,
    username: row.username,
    role: row.role,
    mustChangePassword: row.mustChangePassword,
    employeeId: row.employeeId,
    outletOnly: row.role === "outlet_employee" || !!row.outletId,
    outletId: row.outletId,
    employeeCode: row.employeeCode,
    fullName: row.fullName,
    designation: row.designation,
  };
}

export async function deleteSession(sessionId: string) {
  const db = await getDb();
  await db.delete(schema.sessions).where(eq(schema.sessions.id, sessionId));
}

/** Signs a user out everywhere, optionally keeping one session (the current device). */
export async function deleteUserSessions(userId: string, exceptSessionId?: string): Promise<number> {
  const db = await getDb();
  const deleted = await db
    .delete(schema.sessions)
    .where(
      exceptSessionId
        ? and(eq(schema.sessions.userId, userId), ne(schema.sessions.id, exceptSessionId))
        : eq(schema.sessions.userId, userId),
    )
    .returning({ id: schema.sessions.id });
  return deleted.length;
}

/* Cookie helpers — only callable from Server Actions / Route Handlers. */

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
