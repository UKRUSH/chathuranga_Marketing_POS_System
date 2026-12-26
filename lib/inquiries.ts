import "server-only";
import { and, eq, isNull, isNotNull } from "drizzle-orm";
import { z } from "zod";
import type { Transaction } from "@/lib/db";
import { customers, inquiries } from "@/lib/db/schema";

const input = z.object({
  customerId: z.string().uuid(),
  subject: z.string().trim().min(1).max(120),
  details: z.string().trim().min(1).max(3000),
});

export async function recordInquiry(tx: Transaction, values: unknown, createdBy: string) {
  const parsed = input.safeParse(values);
  if (!parsed.success) return null;
  const [customer] = await tx.select({ id: customers.id }).from(customers)
    .where(and(eq(customers.id, parsed.data.customerId), eq(customers.isActive, true))).for("share");
  if (!customer) return null;
  const [row] = await tx.insert(inquiries).values({ ...parsed.data, createdBy }).returning();
  return row;
}

export async function setResolved(tx: Transaction, id: string, resolved: boolean) {
  if (!z.string().uuid().safeParse(id).success || typeof resolved !== "boolean") return null;
  const [row] = await tx.update(inquiries).set({ resolvedAt: resolved ? new Date() : null })
    .where(and(eq(inquiries.id, id), resolved ? isNull(inquiries.resolvedAt) : isNotNull(inquiries.resolvedAt)))
    .returning({ id: inquiries.id });
  return row;
}
