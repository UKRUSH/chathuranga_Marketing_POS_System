import "server-only";
import { sql } from "drizzle-orm";
import type { Database, Transaction } from "@/lib/db";
import { todayIso } from "@/lib/format";

export async function nextOrderNumber(tx: Database | Transaction) {
  const result = await tx.execute<{ n: string }>(sql.raw(`select nextval('order_seq')::text as n`));
  return `ORD-${todayIso().slice(0, 4)}-${result.rows[0].n.padStart(6, "0")}`;
}
