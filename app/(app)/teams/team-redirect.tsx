import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb, schema } from "@/lib/db";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Old team links open the crew on the team's vehicle page. */
export async function TeamRedirect({ params }: { params: Promise<{ id: string }> }): Promise<never> {
  const { id } = await params;
  let vehicleId: string | null = null;
  if (UUID_RE.test(id)) {
    const db = await getDb();
    const [team] = await db.select({ vehicleId: schema.teams.vehicleId }).from(schema.teams).where(eq(schema.teams.id, id));
    vehicleId = team?.vehicleId ?? null;
  }
  redirect(vehicleId ? `/vehicles/${vehicleId}#crew` : "/vehicles");
}
