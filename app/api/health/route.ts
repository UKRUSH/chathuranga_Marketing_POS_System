import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

/**
 * Health check for the hosting platform / uptime monitor: 200 when the app can reach the
 * database, 503 when it can't. Public, and reveals nothing beyond "ok" or "unavailable".
 */
export async function GET() {
  const started = Date.now();
  try {
    const db = await getDb();
    await Promise.race([db.execute(sql`select 1`), new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 5000))]);
    return Response.json({ status: "ok", database: "ok", ms: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "unavailable", database: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
