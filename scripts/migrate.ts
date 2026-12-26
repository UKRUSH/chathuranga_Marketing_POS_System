/**
 * Applies SQL migrations from ./drizzle.
 * - With DATABASE_URL: migrates that PostgreSQL database.
 * - Without it: migrates the local PGlite database (stop `npm run dev` first).
 * Loads .env.local / .env automatically.
 */
import path from "node:path";
import fs from "node:fs";

for (const file of [".env.local", ".env"]) {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}

const migrationsFolder = path.join(process.cwd(), "drizzle");

async function main() {
  const url = process.env.DATABASE_URL?.trim();
  if (url) {
    const { tuneNetworkForRemoteDb } = await import("../lib/db/network");
    tuneNetworkForRemoteDb();
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { applyPendingMigrations } = await import("../lib/db/migrate");
    const pool = new Pool({ connectionString: url, max: 1 });
    const applied = await applyPendingMigrations(drizzle(pool) as never, migrationsFolder);
    await pool.end();
    console.log(applied.length ? `Applied to DATABASE_URL: ${applied.join(", ")}` : "DATABASE_URL is up to date — nothing to apply.");
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { applyPendingMigrations } = await import("../lib/db/migrate");
    const dataDir = path.resolve(process.env.PGLITE_DATA_DIR || ".data/pglite");
    fs.mkdirSync(dataDir, { recursive: true });
    const client = await PGlite.create(dataDir);
    const applied = await applyPendingMigrations(drizzle(client) as never, migrationsFolder);
    await client.close();
    console.log(applied.length ? `Applied to the local database at ${dataDir}: ${applied.join(", ")}` : `The local database at ${dataDir} is up to date.`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
