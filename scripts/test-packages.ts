// Run with tsx --conditions=react-server scripts/test-packages.ts
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";
import { monthlyPricing, packageAmounts } from "../lib/order-amounts";
import { orderProductsByIds } from "../lib/data/orders";
import { createPackage, orderPackageOptions, packageLocked, packageVersion, revisePackage } from "../lib/inventory-packages";

async function main() {
  const client = new PGlite();
  try {
    const local = drizzle(client,{schema:s});
    await migrate(local,{migrationsFolder:"drizzle"});
    const db = local as unknown as Database;
    Object.assign(globalThis,{__cmsDb:Promise.resolve(db)});
    const [employee] = await db.insert(s.employees).values({fullName:"Test",code:"1",phone:"123",designation:"Staff"}).returning();
    const [user] = await db.insert(s.users).values({employeeId:employee.id,username:"test",passwordHash:"test",role:"inventory"}).returning();
    const [customer] = await db.insert(s.customers).values({name:"Buyer",code:"1",phone:"0770000000"}).returning();
    const [category] = await db.insert(s.categories).values({name:"Test"}).returning();
    const items = await db.insert(s.products).values(["A","B"].map(sku=>({sku,name:sku,sellingPrice:20,categoryId:category.id}))).returning();
    items.sort((a,b)=>a.id.localeCompare(b.id));
    await db.insert(s.warehouseStock).values(items.map((p,i)=>({productId:p.id,onHand:5,reserved:i?4:0})));
    const lines = items.map(p=>({productId:p.id,name:p.name,quantity:12,unit:p.unit}));
    const pkg = await db.transaction(tx=>createPackage(tx,"Bundle",lines,user.id));
    assert.equal(pkg.customerId,null);
    const [choice] = await orderPackageOptions();
    assert.equal(choice.id,pkg.id);
    assert.deepEqual(choice.lines,lines);
    const current = await orderProductsByIds(choice.lines.map(l=>l.productId));
    assert.deepEqual(current.map(p=>p.available).sort(),[1,5]);
    const quote = monthlyPricing("10.01", 3);
    assert.equal(quote.valid, true);
    assert.equal(quote.total, 30.03);
    for (const price of ["", "0", "-1", "1.234", "abc"]) assert.equal(monthlyPricing(price, 3).valid, false);
    const billed = packageAmounts(lines, quote.total);
    assert.deepEqual(billed.map(l => l.lineTotal), [15.02, 15.01]);
    assert.deepEqual(billed.map(l => l.quantity), [12, 12]);
    assert.ok(current.every(p => !("sellingPrice" in p) && !("minSellingPrice" in p)));
    const state = async()=> (await db.select({v:packageVersion,locked:packageLocked}).from(s.inventoryPackages))[0];
    const {v,locked} = await state();
    assert.equal(locked,false);
    await db.transaction(tx=>revisePackage(tx,pkg.id,v,{name:"Edited",lines:[lines[0]]}));
    await assert.rejects(db.transaction(tx=>revisePackage(tx,pkg.id,v,null)),/changed/);
    const updated = await state();
    await db.transaction(tx=>revisePackage(tx,pkg.id,updated.v,null));
    assert.equal((await db.select().from(s.inventoryPackages)).length,0);
    await db.insert(s.inventoryPackages).values({name:"Historical",customerId:customer.id,createdBy:user.id,
      lines,pendingBy:user.id,pendingAt:new Date()});
    const historical = await state();
    assert.equal(historical.locked,true);
    assert.deepEqual(await orderPackageOptions(),[]);
    const [old] = await db.select().from(s.inventoryPackages);
    await assert.rejects(db.transaction(tx=>revisePackage(tx,old.id,historical.v,null)),/historical/);
    assert.deepEqual((await db.select().from(s.warehouseStock)).map(r=>r.onHand),[5,5]);
    assert.equal((await db.select().from(s.stockMovements)).length,0);
    console.log("Standalone creation, edits, stale version, deletion, unchanged stock and history protection passed.");
  } finally {await client.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
