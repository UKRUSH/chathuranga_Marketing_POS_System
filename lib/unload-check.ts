import "server-only";
import { and, eq } from "drizzle-orm";
import { schema, type Transaction } from "@/lib/db";
import { StockError } from "@/lib/inventory";
import { roundQty } from "@/lib/products";
import { resolveSample } from "@/lib/samples";
import type { RouteDay, routeDayReturns } from "@/lib/data/route-day";

const u = schema.routeUnloadChecks;
type Actor = { id: string; fullName: string };
type Back = ReturnType<typeof routeDayReturns>;

/**
 * Records what the store counted of the delivery products that came back. Only products that
 * should come back on this route day can be counted; a second check replaces the first.
 */
export async function saveProductCounts(
  tx: Transaction,
  day: Pick<RouteDay, "route" | "date">,
  back: Back,
  counts: { productId: string; unit: string; counted: number }[],
  actor: Actor,
) {
  if (!counts.length) throw new StockError("Enter the counted quantity of each product.");
  const rows = counts.map((c) => {
    const line = back.toReturn.find((x) => x.productId === c.productId && x.unit === c.unit);
    if (!line) throw new StockError("A product is not on this trip's unload list. Refresh the page.");
    if (!Number.isFinite(c.counted) || c.counted < 0) throw new StockError(`${line.name}: enter the counted quantity (0 if none).`);
    return { line, counted: roundQty(c.counted) };
  });
  for (const { line, counted } of rows) {
    await tx.delete(u).where(and(eq(u.routeId, day.route.id), eq(u.visitDate, day.date), eq(u.kind, "product"), eq(u.productId, line.productId), eq(u.unit, line.unit)));
    await tx.insert(u).values({
      routeId: day.route.id, visitDate: day.date, kind: "product", productId: line.productId, unit: line.unit,
      expected: line.back, counted, checkedById: actor.id, checkedByName: actor.fullName,
    });
  }
  return rows.map(({ line, counted }) => ({ name: line.name, unit: line.unit, expected: line.back, counted, missing: roundQty(Math.max(0, line.back - counted)) }));
}

/**
 * A sample that was not delivered: back in the store → returned to inventory (its products go
 * back into stock and the Samples page shows it as returned), or not found → missing.
 */
export async function checkSample(tx: Transaction, day: Pick<RouteDay, "route" | "date">, back: Back, sampleId: string, result: "returned" | "missing", actor: Actor) {
  const sample = back.samples.find((s) => s.id === sampleId);
  if (!sample) throw new StockError("This sample is not on this trip's unload list. Refresh the page.");
  if (sample.status === "returned") throw new StockError(`SMP-${sample.number} is already back in inventory.`);
  const row = result === "returned" ? await resolveSample(tx, sampleId, "returned", actor) : sample;
  await tx.delete(u).where(and(eq(u.routeId, day.route.id), eq(u.visitDate, day.date), eq(u.kind, "sample"), eq(u.sampleId, sampleId)));
  await tx.insert(u).values({ routeId: day.route.id, visitDate: day.date, kind: "sample", sampleId, sampleResult: result, checkedById: actor.id, checkedByName: actor.fullName });
  return { number: row.number, customerId: sample.customer.id };
}
