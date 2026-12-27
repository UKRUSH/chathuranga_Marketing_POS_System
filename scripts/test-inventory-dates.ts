import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";
import { listStock, inventorySummary, backorderProducts, backorderTotals, backorderLines } from "../lib/data/inventory";

async function main() {
  const client = new PGlite();
  try {
    const db = drizzle(client, { schema: s });
    await migrate(db, { migrationsFolder: "drizzle" });
    Object.assign(globalThis, { __cmsDb: Promise.resolve(db as unknown as Database) });
    const [category] = await db.insert(s.categories).values({ name: "Goods" }).returning();
    const products = await db.insert(s.products).values(["A","B","C","D","E"].map(sku => ({
      sku, name: sku, categoryId: category.id, sellingPrice: 100,
    }))).returning();
    const times = ["2026-12-27T18:29:59Z","2026-12-27T18:30:00Z","2026-12-28T18:29:59Z","2026-12-28T18:30:00Z"];
    await db.insert(s.warehouseStock).values(times.map((time, i) => ({
      productId: products[i].id, lastMovementAt: new Date(time), onHand: i, avgCost: 10,
    })));
    const [customer] = await db.insert(s.customers).values({ name: "A", code: "A", phone: "0770000000" }).returning();
    for (const [i, time] of times.slice(0, 2).entries()) {
      const [order] = await db.insert(s.orders).values({ customerId: customer.id, number: "O" + i,
        status: "confirmed", confirmedAt: new Date(time), deliveryDate: "2027-01-01", deliveryAddress: "Test",
        contactPhone: customer.phone, subtotal: 100, total: 100 }).returning();
      await db.insert(s.orderItems).values({ orderId: order.id, productId: products[4].id,
        productName: "E", sku: "E", unit: "pcs", quantity: i + 1, unitPrice: 100, lineTotal: 100 });
    }
    const dates = { from: "2026-12-28", to: "2026-12-28" };
    const summary = await inventorySummary(dates);
    assert.equal(summary.products, 2);
    assert.equal(summary.value, 30);
    assert.equal(summary.backorderProducts, 1);
    assert.equal((await inventorySummary()).products, 5);
    assert.deepEqual((await listStock({ page: 1, ...dates })).rows.map(r => r.sku), ["B", "C"]);
    assert.equal((await listStock({ page: 1, ...dates, q: "B", categoryId: category.id, stock: "in" })).total, 1);
    assert.equal((await listStock({ page: 1, from: dates.from })).total, 3);
    assert.equal((await listStock({ page: 1, to: dates.to })).total, 3);
    assert.equal((await listStock({ page: 1, ...dates, stock: "backorder" })).rows[0].toFill, 2);
    assert.equal((await backorderTotals(dates)).orders, 1);
    assert.equal((await backorderProducts(500, dates))[0].toFill, 2);
    assert.equal((await backorderLines(1000, dates))[0].number, "O1");
    console.log("Inventory date boundaries, stock filters, totals and backorders passed.");
  } finally { await client.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
