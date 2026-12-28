/**
 * Seed for Chathuranga ERP — the first administrator account only (no demo data).
 *
 *   npm run db:seed              → the LOCAL database (.data/pglite, or PGLITE_DATA_DIR)
 *   npm run db:seed -- --remote  → the database in DATABASE_URL (e.g. Neon)
 *
 * Connecting applies any pending migrations, and when the database has no users yet it creates the
 * first admin (the app's own first-run setup in lib/db): username INITIAL_ADMIN_USERNAME (default
 * "admin"), password INITIAL_ADMIN_PASSWORD (locally "Admin@12345" when not set). The password must
 * be changed at first sign-in. Running it again changes nothing.
 *
 * Stop `npm run dev` first if it uses the same local database (PGlite allows one process).
 */
import fs from "node:fs";
import { eq } from "drizzle-orm";

for (const file of [".env.local", ".env"]) {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
const remote = process.argv.includes("--remote");
if (!remote) delete process.env.DATABASE_URL;
else if (!process.env.DATABASE_URL?.trim()) {
  console.error("--remote was given but DATABASE_URL is empty.");
  process.exit(1);
} else if (!process.env.INITIAL_ADMIN_PASSWORD) {
  // Never create an admin with the well-known local default password on a shared database.
  console.error("--remote needs INITIAL_ADMIN_PASSWORD set (the first admin's password).");
  process.exit(1);
}

async function main() {
  // Imported after the environment is settled (getDb reads DATABASE_URL on first use).
  const { getDb, schema } = await import("@/lib/db");

  const target = remote ? "the DATABASE_URL database (remote)" : `the local database (${process.env.PGLITE_DATA_DIR || ".data/pglite"})`;
  console.log(`Seeding ${target}…`);
  const db = await getDb(); // migrates, then creates the first admin if there are no users

  const admins = await db
    .select({ username: schema.users.username, fullName: schema.employees.fullName, mustChange: schema.users.mustChangePassword, active: schema.users.isActive })
    .from(schema.users)
    .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))
    .where(eq(schema.users.role, "admin"));

  if (!admins.length) {
    console.error("No admin account exists, and other users do, so none was created. Sign in as a user who can manage logins, or start from an empty database.");
    process.exit(1);
  }
  console.log("\nAdmin accounts:");
  for (const a of admins) {
    console.log(`  ${a.username.padEnd(12)} ${a.fullName}${a.active ? "" : " (inactive)"}${a.mustChange ? " — must change the password at first sign-in" : ""}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Seeding failed.");
    console.error(error);
    process.exit(1);
  });
