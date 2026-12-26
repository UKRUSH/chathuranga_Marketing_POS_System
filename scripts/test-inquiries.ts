// Run with tsx --conditions=react-server scripts/test-inquiries.ts
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";
import { recordInquiry, setResolved } from "../lib/inquiries";

async function main() {
  const client = new PGlite();
  try {
    const local = drizzle(client,{schema:s});
    await migrate(local,{migrationsFolder:"drizzle"});
    const db = local as unknown as Database;
    Object.assign(globalThis,{__cmsDb:Promise.resolve(db)});
    const [employee] = await db.insert(s.employees).values({fullName:"Test",code:"1",phone:"123",designation:"Staff"}).returning();
    const [user] = await db.insert(s.users).values({employeeId:employee.id,username:"test",passwordHash:"test",role:"office"}).returning();
    const [customer] = await db.insert(s.customers).values({name:"Buyer",code:"1",phone:"0770000000"}).returning();
    const [inactive] = await db.insert(s.customers).values({name:"Inactive",code:"2",phone:"0770000001",isActive:false}).returning();
    const save = (customerId:string)=>db.transaction(tx=>recordInquiry(tx,{customerId,subject:"Delivery",details:"Check date"},user.id));
    assert.equal(await save(""),null);
    assert.equal(await save(crypto.randomUUID()),null);
    assert.equal(await save(inactive.id),null);
    const row = await save(customer.id);
    assert.ok(row);
    assert.equal(row.customerId,customer.id);
    assert.equal(row.resolvedAt,null);
    const status = (resolved:boolean)=>db.transaction(tx=>setResolved(tx,row.id,resolved));
    assert.ok(await status(true));
    assert.equal(await status(true),undefined);
    assert.ok(await status(false));
    const all = await db.select().from(s.inquiries);
    assert.equal(all.length,1);
    assert.equal(all[0].resolvedAt,null);
    console.log("Registered customer validation, creation, resolve and reopen passed.");
  } finally {await client.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
