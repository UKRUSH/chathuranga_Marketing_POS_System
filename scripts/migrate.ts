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
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const pool = new Pool({ connectionString: url, max: 1 });
    await migrate(drizzle(pool), { migrationsFolder });
    await pool.end();
    console.log("Migrations applied to DATABASE_URL.");
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const dataDir = path.resolve(process.env.PGLITE_DATA_DIR || ".data/pglite");
    fs.mkdirSync(dataDir, { recursive: true });
    const client = await PGlite.create(dataDir);
    await migrate(drizzle(client), { migrationsFolder });
    await client.close();
    console.log(`Migrations applied to local database at ${dataDir}.`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
