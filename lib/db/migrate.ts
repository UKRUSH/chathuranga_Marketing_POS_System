import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";

/**
 * Applies every migration in ./drizzle that the database has not recorded yet.
 *
 * Why not drizzle's own `migrate()`: it only runs migrations newer than the newest one recorded.
 * This database is also migrated by another project, whose newer migrations made drizzle skip ours
 * without a word ("Migrations applied", yet columns missing). Here each migration is checked by its
 * own timestamp, so nothing is skipped. Uses drizzle's table (drizzle.__drizzle_migrations) and
 * record format, so the two stay compatible.
 *
 * Runs in one transaction under an advisory lock, so two app instances starting together can't
 * apply the same migration twice. Shared by the app (on first connect) and `npm run db:migrate`.
 */

type Executor = {
  execute: (query: ReturnType<typeof sql.raw>) => Promise<unknown>;
  transaction: <T>(fn: (tx: { execute: (query: ReturnType<typeof sql.raw>) => Promise<unknown> }) => Promise<T>) => Promise<T>;
};

/** Any number that identifies "this app's migrations" for pg_advisory_xact_lock. */
const LOCK_KEY = 74_312_026;

function rowsOf(result: unknown): Record<string, unknown>[] {
  const r = result as { rows?: Record<string, unknown>[] } | Record<string, unknown>[];
  return Array.isArray(r) ? r : (r.rows ?? []);
}

export async function applyPendingMigrations(db: Executor, migrationsFolder: string): Promise<string[]> {
  const migrations = readMigrationFiles({ migrationsFolder });
  const journal = (await import("node:fs")).readFileSync(`${migrationsFolder}/meta/_journal.json`, "utf8");
  const tags = new Map<number, string>((JSON.parse(journal).entries as { when: number; tag: string }[]).map((e) => [e.when, e.tag]));

  await db.execute(sql.raw(`create schema if not exists "drizzle"`));
  await db.execute(sql.raw(`create table if not exists "drizzle"."__drizzle_migrations" (id serial primary key, hash text not null, created_at bigint)`));

  return db.transaction(async (tx) => {
    await tx.execute(sql.raw(`select pg_advisory_xact_lock(${LOCK_KEY})`));
    const recorded = new Set(rowsOf(await tx.execute(sql.raw(`select created_at from "drizzle"."__drizzle_migrations"`))).map((r) => Number(r.created_at)));
    const applied: string[] = [];
    for (const m of migrations) {
      if (recorded.has(m.folderMillis)) continue;
      for (const statement of m.sql) if (statement.trim()) await tx.execute(sql.raw(statement));
      await tx.execute(sql.raw(`insert into "drizzle"."__drizzle_migrations" ("hash", "created_at") values ('${m.hash}', ${m.folderMillis})`));
      applied.push(tags.get(m.folderMillis) ?? String(m.folderMillis));
    }
    return applied;
  });
}
