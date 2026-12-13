import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { DEFAULT_REP_DISCOUNT_LIMIT } from "@/lib/pos-pricing";

/** Business settings an administrator can change without a code release. */
export type PosSettings = { repDiscountLimitPercent: number };

export async function getPosSettings(conn?: Database | Transaction): Promise<PosSettings> {
  const db = conn ?? (await getDb());
  const [row] = await db.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, "pos.repDiscountLimitPercent"));
  const n = Number(row?.value);
  return { repDiscountLimitPercent: Number.isFinite(n) && n >= 0 && n <= 100 ? n : DEFAULT_REP_DISCOUNT_LIMIT };
}

export async function setSetting(tx: Database | Transaction, key: string, value: unknown, by: { id: string; fullName: string }) {
  await tx
    .insert(schema.appSettings)
    .values({ key, value, updatedById: by.id, updatedByName: by.fullName })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedById: by.id, updatedByName: by.fullName, updatedAt: new Date() } });
}
