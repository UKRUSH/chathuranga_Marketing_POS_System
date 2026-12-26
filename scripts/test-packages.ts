// Run with tsx --conditions=react-server scripts/test-packages.ts
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";
import { markPackagePending, packageVersion, revisePackage } from "../lib/inventory-packages";

async function main() {
  const client = new PGlite();
  try {
    const local = drizzle(client,{schema:s});
    await migrate(local,{migrationsFolder:"drizzle"});
    const db = local as unknown as Database;
    const [employee] = await db.insert(s.employees).values({fullName:"Test",code:"1",phone:"123",designation:"Staff"}).returning();
    const [user] = await db.insert(s.users).values({employeeId:employee.id,username:"test",passwordHash:"test",role:"inventory"}).returning();
    const [customer] = await db.insert(s.customers).values({name:"Buyer",code:"1",phone:"0770000000"}).returning();
    const [category] = await db.insert(s.categories).values({name:"Test"}).returning();
    const items = await db.insert(s.products).values(["A","B"].map(sku=>({sku,name:sku,sellingPrice:20,categoryId:category.id}))).returning();
    items.sort((a,b)=>a.id.localeCompare(b.id));
    await db.insert(s.warehouseStock).values(items.map((p,i)=>({productId:p.id,onHand:5,reserved:i?4:0})));
    const [pkg] = await db.insert(s.inventoryPackages).values({name:"Sample",customerId:customer.id,createdBy:user.id,
      lines:items.map(p=>({productId:p.id,name:p.name,quantity:2,unit:p.unit}))}).returning();
    const actor = {id:user.id,fullName:employee.fullName};
    const version = async()=> (await db.select({v:packageVersion}).from(s.inventoryPackages))[0].v;
    const draftVersion = await version();
    await db.transaction(tx=>revisePackage(tx,pkg.id,draftVersion,actor,{name:"Updated",customerId:customer.id,lines:pkg.lines}));
    const post=()=>db.transaction(tx=>markPackagePending(tx,pkg.id,{id:user.id,fullName:employee.fullName}));
    const balances=async()=> (await db.select().from(s.warehouseStock)).map(p=>p.onHand);
    assert.deepEqual(await balances(),[5,5]);
    await assert.rejects(post,/reserved/);
    assert.deepEqual(await balances(),[5,5]);
    assert.equal((await db.select().from(s.inventoryPackages))[0].pendingAt,null);
    await db.update(s.warehouseStock).set({reserved:3}).where(eq(s.warehouseStock.productId,items[1].id));
    await post();
    await assert.rejects(post,/already pending/);
    assert.deepEqual(await balances(),[3,3]);
    assert.equal((await db.select().from(s.stockMovements).where(eq(s.stockMovements.referenceId,pkg.id))).length,2);
    const pendingVersion = await version();
    const change = {name:"Updated",customerId:customer.id,lines:[{...pkg.lines[0],quantity:3}]};
    await assert.rejects(db.transaction(tx=>revisePackage(tx,pkg.id,draftVersion,actor,null)),/changed/);
    await assert.rejects(db.transaction(tx=>revisePackage(tx,pkg.id,pendingVersion,actor,{...change,lines:[pkg.lines[0],{...pkg.lines[1],quantity:4}]})),/reserved/);
    await db.transaction(tx=>revisePackage(tx,pkg.id,pendingVersion,actor,change));
    assert.deepEqual((await balances()).sort(),[2,5]);
    const updatedVersion = await version();
    await db.transaction(tx=>revisePackage(tx,pkg.id,updatedVersion,actor,null));
    assert.deepEqual(await balances(),[5,5]);
    await assert.rejects(db.transaction(tx=>revisePackage(tx,pkg.id,updatedVersion,actor,null)),/changed/);
    console.log("Edit, deletion, restoration and stale version tests passed.");
    console.log("Draft, reserved stock rollback, pending deduction, ledger and duplicate submission tests passed.");
  } finally {await client.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
