import "server-only";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { count, eq, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { hashPassword } from "@/lib/auth/password";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;
/** The transaction handle passed to `db.transaction(async (tx) => …)`. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

/**
 * One database handle per server process. Stored on globalThis so dev hot-reloads reuse it
 * (PGlite can only be opened by one instance at a time).
 */
const globalForDb = globalThis as unknown as { __cmsDb?: Promise<Database> };

export function getDb(): Promise<Database> {
  globalForDb.__cmsDb ??= connect().catch((error) => {
    globalForDb.__cmsDb = undefined;
    throw error;
  });
  return globalForDb.__cmsDb;
}

async function connect(): Promise<Database> {
  const url = process.env.DATABASE_URL?.trim();

  if (url) {
    // Shared PostgreSQL (Neon). Missing migrations are applied on first connect, so the database
    // can't fall behind the code (set AUTO_MIGRATE=false to only use `npm run db:migrate`).
    const { tuneNetworkForRemoteDb } = await import("./network");
    tuneNetworkForRemoteDb();
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const pool = new Pool({ connectionString: url, max: 10 });
    const db = drizzle(pool, { schema });
    if (process.env.AUTO_MIGRATE !== "false") await migrateOnConnect(db);
    await bootstrap(db);
    return db;
  }

  // Local development: embedded PostgreSQL (PGlite) stored on disk. Migrations run automatically.
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  // Runtime data, not source: keep it out of output file tracing.
  const dataDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.PGLITE_DATA_DIR || ".data/pglite");
  await mkdir(dataDir, { recursive: true });
  const client = await PGlite.create(dataDir);
  const pgliteDb = drizzle(client, { schema });
  // Same query-builder API; the cast lets the rest of the app use one type.
  const db = pgliteDb as unknown as Database;
  await migrateOnConnect(db);
  await bootstrap(db);
  return db;
}

async function migrateOnConnect(db: Database) {
  const { applyPendingMigrations } = await import("./migrate");
  const applied = await applyPendingMigrations(db as never, MIGRATIONS_FOLDER);
  if (applied.length) console.log(`[db] Applied migrations: ${applied.join(", ")}`);
}

/**
 * First-run setup: when there are no users at all, create the first Admin (with an employee
 * record) so somebody can sign in. Safe to run on every start.
 */
async function bootstrap(db: Database) {
  const [{ total }] = await db.select({ total: count() }).from(schema.users);
  if (total > 0) return;

  const isProd = process.env.NODE_ENV === "production";
  const username = (process.env.INITIAL_ADMIN_USERNAME || "admin").trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD || (isProd ? "" : "Admin@12345");

  if (!password) {
    console.error(
      "[setup] No users exist and INITIAL_ADMIN_PASSWORD is not set. Set it to create the first admin account.",
    );
    return;
  }

  const passwordHash = await hashPassword(password);

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.username, username));
    if (existing) return;

    const [employee] = await tx
      .insert(schema.employees)
      .values({
        code: await nextEmployeeCode(tx),
        fullName: "System Administrator",
        phone: "-",
        designation: "Administrator",
      })
      .returning({ id: schema.employees.id });

    const [user] = await tx
      .insert(schema.users)
      .values({
        employeeId: employee.id,
        username,
        passwordHash,
        role: "admin",
        mustChangePassword: true,
      })
      .returning({ id: schema.users.id });

    await tx.insert(schema.auditLogs).values({
      userId: user.id,
      actorName: "System",
      action: "system.bootstrap",
      entityType: "user",
      entityId: user.id,
      summary: `Created the first administrator account "${username}"`,
    });
  });

  console.info(`[setup] Created the first admin account "${username}". Change the password at first login.`);
}

/** EMP-0001, EMP-0002… backed by a Postgres sequence so concurrent inserts never clash. */
export async function nextEmployeeCode(db: Database | Transaction): Promise<string> {
  const result = await db.execute<{ n: string }>(sql`select nextval('employee_code_seq')::text as n`);
  return `EMP-${result.rows[0].n.padStart(4, "0")}`;
}

// During a rolling deployment, older databases still need to accept existing logins.
let outletsInstalled = false;
export async function hasOutletTables(db: Database) {
  if (!outletsInstalled) {
    const result = await db.execute<{ ready: boolean }>(sql`select to_regclass('public.outlet_assignments') is not null as ready`);
    outletsInstalled = result.rows[0].ready;
  }
  return outletsInstalled;
}

export { schema };
