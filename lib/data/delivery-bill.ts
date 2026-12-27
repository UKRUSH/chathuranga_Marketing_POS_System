import "server-only";
import { and, eq, inArray, like } from "drizzle-orm";
import type { CurrentUser } from "@/lib/auth/dal";
import { getDb, schema } from "@/lib/db";
import { customerBalance } from "@/lib/payments";
import { round2 } from "@/lib/pos-pricing";
import { getDelivery } from "./delivery";

/**
 * The bill a crew leader prints for the customer when goods are handed over: what was delivered,
 * at what price, the total, what the customer paid now, what remains on this bill and their whole
 * account balance.
 */
export async function getDeliveryBill(deliveryId: string, user: CurrentUser) {
  const data = await getDelivery(deliveryId, user);
  if (!data) return null;
  const { delivery: d, order: o, customer: c, team, vehicle, items } = data;
  if (d.status !== "delivered" && d.status !== "partially_delivered") return { ready: false as const, number: d.number };

  const lines = items
    .filter((x) => x.item.deliveredQuantity > 0)
    .map(({ item, sku }) => ({
      id: item.id,
      productName: item.productName,
      sku,
      unit: item.unit,
      quantity: item.deliveredQuantity,
    }));
  const total = d.status === "partially_delivered" ? d.deliveredValue : data.pricing.orderTotal;
  const paid = d.collectedAmount;

  const db = await getDb();
  const [payments, account] = await Promise.all([
    db
      .select({ number: schema.payments.number, method: schema.payments.method, amount: schema.payments.amount })
      .from(schema.payments)
      .where(and(eq(schema.payments.source, "delivery"), like(schema.payments.notes, `Collected on delivery ${d.number}%`), inArray(schema.payments.status, ["pending", "confirmed"]))),
    customerBalance(c.id),
  ]);

  return {
    ready: true as const,
    number: d.number,
    orderNumber: data.plan?.number ?? o.number,
    ...data.pricing,
    monthly: data.pricing.months > 1,
    status: d.status,
    date: d.completedAt ?? d.updatedAt,
    customer: { name: c.businessName ?? c.name, contact: c.businessName ? c.name : null, phone: o.contactPhone, code: c.code, address: o.deliveryAddress },
    receivedBy: d.receiverName,
    deliveredBy: d.completedByName,
    team: team.name,
    vehicle: vehicle?.registrationNo ?? null,
    lines,
    total,
    paid,
    remaining: d.planRemaining ?? round2(Math.max(0, total - paid)),
    payments,
    /** Everything the customer owes now, this bill included. */
    accountBalance: account.balance,
  };
}

export type DeliveryBill = Extract<NonNullable<Awaited<ReturnType<typeof getDeliveryBill>>>, { ready: true }>;
