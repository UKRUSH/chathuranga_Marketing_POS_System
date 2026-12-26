import "server-only";
import { aliasedTable, and, count, desc, eq, gt, ilike, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { col } from "@/lib/db/sql";
import { isRole, type Role } from "@/lib/auth/permissions";
import { likePattern } from "./search";

export const EMPLOYEE_PAGE_SIZE = 15;

export type EmployeeListFilters = {
  q?: string;
  status?: string;
  access?: string; // "with" | "without" | role value
  page: number;
};

export async function listEmployees(filters: EmployeeListFilters) {
  const db = await getDb();
  const { employees: e, users: u } = schema;
  const where: SQL[] = [];

  if (filters.q) {
    const p = likePattern(filters.q);
    where.push(
      or(ilike(e.fullName, p), ilike(e.code, p), ilike(e.phone, p), ilike(e.nic, p), ilike(u.username, p), ilike(e.designation, p))!,
    );
  }
  if (filters.status === "active" || filters.status === "inactive") where.push(eq(e.status, filters.status));
  if (filters.access === "with") where.push(isNotNull(u.id));
  else if (filters.access === "without") where.push(sql`${u.id} is null`);
  else if (isRole(filters.access)) where.push(eq(u.role, filters.access));

  const condition = where.length ? and(...where) : undefined;

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: e.id,
        code: e.code,
        fullName: e.fullName,
        phone: e.phone,
        designation: e.designation,
        status: e.status,
        joinedOn: e.joinedOn,
        userId: u.id,
        username: u.username,
        role: u.role,
        isActive: u.isActive,
        lockedUntil: u.lockedUntil,
        lastLoginAt: u.lastLoginAt,
        /** Delivery team (an employee is in at most one) and their role in it. */
        teamId: sql<string | null>`(select ${col(schema.teamMembers.teamId)} from ${schema.teamMembers} where ${col(schema.teamMembers.employeeId)} = ${col(e.id)} limit 1)`,
        teamName: sql<string | null>`(select ${col(schema.teams.name)} from ${schema.teamMembers} join ${schema.teams} on ${col(schema.teams.id)} = ${col(schema.teamMembers.teamId)} where ${col(schema.teamMembers.employeeId)} = ${col(e.id)} limit 1)`,
        teamRole: sql<string | null>`(select ${col(schema.teamMembers.role)}::text from ${schema.teamMembers} where ${col(schema.teamMembers.employeeId)} = ${col(e.id)} limit 1)`,
      })
      .from(e)
      .leftJoin(u, eq(u.employeeId, e.id))
      .where(condition)
      .orderBy(e.status, e.fullName)
      .limit(EMPLOYEE_PAGE_SIZE)
      .offset((filters.page - 1) * EMPLOYEE_PAGE_SIZE),
    db.select({ total: count() }).from(e).leftJoin(u, eq(u.employeeId, e.id)).where(condition),
  ]);

  return { rows, total };
}

export async function getEmployee(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const db = await getDb();
  const { employees: e, users: u } = schema;

  const [employee] = await db.select().from(e).where(eq(e.id, id));
  if (!employee) return null;

  const creator = aliasedTable(e, "creator");
  const [[account], createdBy] = await Promise.all([
    db
      .select({
        id: u.id,
        username: u.username,
        role: u.role,
        isActive: u.isActive,
        mustChangePassword: u.mustChangePassword,
        failedLoginAttempts: u.failedLoginAttempts,
        lockedUntil: u.lockedUntil,
        lastLoginAt: u.lastLoginAt,
        passwordChangedAt: u.passwordChangedAt,
        createdAt: u.createdAt,
      })
      .from(u)
      .where(eq(u.employeeId, id)),
    employee.createdById
      ? db
          .select({ name: creator.fullName })
          .from(u)
          .innerJoin(creator, eq(creator.id, u.employeeId))
          .where(eq(u.id, employee.createdById))
      : Promise.resolve([]),
  ]);

  let activeSessions = 0;
  if (account) {
    const [{ n }] = await db
      .select({ n: count() })
      .from(schema.sessions)
      .where(and(eq(schema.sessions.userId, account.id), gt(schema.sessions.expiresAt, new Date())));
    activeSessions = n;
  }

  return { employee, account: account ?? null, createdByName: createdBy[0]?.name ?? null, activeSessions };
}

export async function countActiveAdmins(excludeUserId?: string): Promise<number> {
  const db = await getDb();
  const { users: u, employees: e } = schema;
  const [{ n }] = await db
    .select({ n: count() })
    .from(u)
    .innerJoin(e, eq(e.id, u.employeeId))
    .where(
      and(
        eq(u.role, "admin"),
        eq(u.isActive, true),
        eq(e.status, "active"),
        excludeUserId ? ne(u.id, excludeUserId) : undefined,
      ),
    );
  return n;
}

export async function roleCounts(): Promise<Record<Role, number>> {
  const db = await getDb();
  const rows = await db
    .select({ role: schema.users.role, n: count() })
    .from(schema.users)
    .where(eq(schema.users.isActive, true))
    .groupBy(schema.users.role);
  const result = { admin: 0, office: 0, inventory: 0, team_leader: 0, sales_rep: 0, outlet_employee: 0 } as Record<Role, number>;
  for (const r of rows) result[r.role] = r.n;
  return result;
}

/** Employees-page summary: headcount, logins and their health, and team coverage. */
export async function employeeOverview() {
  const db = await getDb();
  const { employees: e, users: u, teamMembers: tm } = schema;
  const active = sql`${e.status} = 'active'`;
  const [row] = await db
    .select({
      active: sql<number>`count(*) filter (where ${active})`.mapWith(Number),
      inactive: sql<number>`count(*) filter (where not (${active}))`.mapWith(Number),
      joined30: sql<number>`count(*) filter (where ${e.createdAt} >= now() - interval '30 days')`.mapWith(Number),
      withLogin: sql<number>`count(*) filter (where ${active} and ${u.id} is not null and ${u.isActive})`.mapWith(Number),
      neverSignedIn: sql<number>`count(*) filter (where ${active} and ${u.id} is not null and ${u.isActive} and ${u.lastLoginAt} is null)`.mapWith(Number),
      locked: sql<number>`count(*) filter (where ${u.lockedUntil} > now())`.mapWith(Number),
      disabled: sql<number>`count(*) filter (where ${u.id} is not null and not ${u.isActive})`.mapWith(Number),
      inTeam: sql<number>`count(*) filter (where ${active} and exists (select 1 from ${tm} where ${col(tm.employeeId)} = ${col(e.id)}))`.mapWith(Number),
    })
    .from(e)
    .leftJoin(u, eq(u.employeeId, e.id));
  return row;
}

export async function recentEmployees(limit = 5) {
  const db = await getDb();
  return db
    .select({
      id: schema.employees.id,
      fullName: schema.employees.fullName,
      designation: schema.employees.designation,
      createdAt: schema.employees.createdAt,
    })
    .from(schema.employees)
    .orderBy(desc(schema.employees.createdAt))
    .limit(limit);
}
