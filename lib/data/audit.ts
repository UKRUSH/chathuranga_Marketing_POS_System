import "server-only";
import { and, count, desc, eq, gte, ilike, like, lt, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { AUDIT_ACTION_GROUPS } from "@/lib/audit";
import { likePattern } from "./search";

export const AUDIT_PAGE_SIZE = 25;

export type AuditFilters = {
  group?: string;
  userId?: string;
  from?: string; // YYYY-MM-DD (Colombo)
  to?: string; // YYYY-MM-DD (Colombo), inclusive
  q?: string;
  entityType?: string;
  entityId?: string;
  page: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Midnight in Asia/Colombo (UTC+05:30, no DST) for a YYYY-MM-DD string. */
function colomboMidnight(day: string): Date {
  return new Date(`${day}T00:00:00+05:30`);
}

function buildWhere(f: AuditFilters): SQL | undefined {
  const a = schema.auditLogs;
  const where: SQL[] = [];
  if (f.group && f.group in AUDIT_ACTION_GROUPS) where.push(like(a.action, `${f.group}.%`));
  if (f.userId && UUID_RE.test(f.userId)) where.push(eq(a.userId, f.userId));
  if (f.from && DATE_RE.test(f.from)) where.push(gte(a.createdAt, colomboMidnight(f.from)));
  if (f.to && DATE_RE.test(f.to)) {
    const end = colomboMidnight(f.to);
    end.setUTCDate(end.getUTCDate() + 1);
    where.push(lt(a.createdAt, end));
  }
  if (f.entityType) where.push(eq(a.entityType, f.entityType));
  if (f.entityId) where.push(eq(a.entityId, f.entityId));
  if (f.q) {
    const p = likePattern(f.q);
    where.push(or(ilike(a.summary, p), ilike(a.actorName, p), ilike(a.ipAddress, p))!);
  }
  return where.length ? and(...where) : undefined;
}

export async function listAuditLogs(filters: AuditFilters) {
  const db = await getDb();
  const where = buildWhere(filters);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(schema.auditLogs)
      .where(where)
      .orderBy(desc(schema.auditLogs.createdAt), desc(schema.auditLogs.id))
      .limit(AUDIT_PAGE_SIZE)
      .offset((filters.page - 1) * AUDIT_PAGE_SIZE),
    db.select({ total: count() }).from(schema.auditLogs).where(where),
  ]);
  return { rows, total };
}

export async function recentAuditLogs(limit: number, filters: Omit<AuditFilters, "page"> = {}) {
  const db = await getDb();
  return db
    .select()
    .from(schema.auditLogs)
    .where(buildWhere({ ...filters, page: 1 }))
    .orderBy(desc(schema.auditLogs.createdAt), desc(schema.auditLogs.id))
    .limit(limit);
}

/** People who appear in the log, for the "User" filter. */
export async function auditActors() {
  const db = await getDb();
  return db
    .select({ id: schema.users.id, name: schema.employees.fullName, username: schema.users.username })
    .from(schema.users)
    .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))
    .orderBy(schema.employees.fullName);
}

export async function failedLoginsSince(since: Date): Promise<number> {
  const db = await getDb();
  const [{ n }] = await db
    .select({ n: count() })
    .from(schema.auditLogs)
    .where(
      and(
        or(eq(schema.auditLogs.action, "auth.login_failed"), eq(schema.auditLogs.action, "auth.locked")),
        gte(schema.auditLogs.createdAt, since),
      ),
    );
  return n;
}

/**
 * Audit-log page summary (Colombo days): today's activity, security alerts in the last 7 days,
 * events per day for the last 14 days and the busiest event types in the last 30 days.
 */
export async function auditSummary(today: string) {
  const db = await getDb();
  const a = schema.auditLogs;
  const day = sql`(${a.createdAt} at time zone 'Asia/Colombo')::date`;
  const isToday = sql`${day} = ${today}::date`;
  const alert = sql`${a.action} in ('auth.login_failed', 'auth.locked')`;
  const start14 = colomboMidnight(today);
  start14.setUTCDate(start14.getUTCDate() - 13);
  const start30 = colomboMidnight(today);
  start30.setUTCDate(start30.getUTCDate() - 29);
  const start7 = colomboMidnight(today);
  start7.setUTCDate(start7.getUTCDate() - 6);

  const [[row], days, groups, lastAlert] = await Promise.all([
    db
      .select({
        eventsToday: sql<number>`count(*) filter (where ${isToday})`.mapWith(Number),
        signInsToday: sql<number>`count(*) filter (where ${isToday} and ${a.action} = 'auth.login')`.mapWith(Number),
        failedToday: sql<number>`count(*) filter (where ${isToday} and ${a.action} = 'auth.login_failed')`.mapWith(Number),
        changesToday: sql<number>`count(*) filter (where ${isToday} and ${a.action} not like 'auth.%')`.mapWith(Number),
        peopleToday: sql<number>`count(distinct ${a.userId}) filter (where ${isToday})`.mapWith(Number),
        alerts7: sql<number>`count(*) filter (where ${alert} and ${a.createdAt} >= ${start7})`.mapWith(Number),
        locked7: sql<number>`count(*) filter (where ${a.action} = 'auth.locked' and ${a.createdAt} >= ${start7})`.mapWith(Number),
        total: count(),
      })
      .from(a),
    db
      .select({
        day: sql<string>`to_char(${day}, 'YYYY-MM-DD')`,
        total: count(),
        alerts: sql<number>`count(*) filter (where ${alert})`.mapWith(Number),
      })
      .from(a)
      .where(gte(a.createdAt, start14))
      .groupBy(sql`1`)
      .orderBy(sql`1`),
    db
      .select({ group: sql<string>`split_part(${a.action}, '.', 1)`, n: count() })
      .from(a)
      .where(gte(a.createdAt, start30))
      .groupBy(sql`1`)
      .orderBy(desc(count()))
      .limit(8),
    db.select({ at: a.createdAt, summary: a.summary }).from(a).where(alert).orderBy(desc(a.createdAt)).limit(1),
  ]);
  return { ...row, days, groups: groups.filter((g) => g.group in AUDIT_ACTION_GROUPS), lastAlert: lastAlert[0] ?? null };
}
