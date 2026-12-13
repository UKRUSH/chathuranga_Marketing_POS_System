import "server-only";
import { and, count, countDistinct, eq, gt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

export async function coreStats() {
  const db = await getDb();
  const now = new Date();
  const [[employees], [activeEmployees], [accounts], [online]] = await Promise.all([
    db.select({ n: count() }).from(schema.employees),
    db.select({ n: count() }).from(schema.employees).where(eq(schema.employees.status, "active")),
    db.select({ n: count() }).from(schema.users).where(eq(schema.users.isActive, true)),
    db
      .select({ n: countDistinct(schema.sessions.userId) })
      .from(schema.sessions)
      .where(
        and(
          gt(schema.sessions.expiresAt, now),
          gt(schema.sessions.lastSeenAt, new Date(now.getTime() - 30 * 60 * 1000)),
        ),
      ),
  ]);
  return {
    employees: employees.n,
    activeEmployees: activeEmployees.n,
    activeAccounts: accounts.n,
    onlineUsers: online.n,
  };
}
