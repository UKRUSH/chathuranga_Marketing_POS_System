import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { inventoryPackages, inventoryPackageCustomers as links, customers, products, type PackageLine } from "@/lib/db/schema";
import { postMovement, StockError } from "@/lib/inventory";

import { roundQty } from "@/lib/products";

type Actor = {id:string;fullName:string};
type Changes = {name:string;customerId:string;lines:PackageLine[]};

// PostgreSQL changes xmin on every update, including the draft → pending transition.
export const packageVersion = sql<string>`"inventory_packages".xmin::text`;

export async function createPackageDraft(tx:Transaction,name:string,ids:string[],lines:PackageLine[],createdBy:string) {
  const customersToLink = [...new Set(ids.map(id=>id.toLowerCase()))];
  if (!customersToLink.length) throw new StockError("Select at least one customer.");
  const active = await tx.select({id:customers.id}).from(customers)
    .where(and(inArray(customers.id,customersToLink),eq(customers.isActive,true))).for("share");
  if (active.length!==customersToLink.length) throw new StockError("Select active customers only.");
  const [customerId,...extra] = customersToLink;
  const [pkg] = await tx.insert(inventoryPackages).values({name,customerId,lines,createdBy}).returning();
  if (extra.length) await tx.insert(links).values(extra.map(id=>({packageId:pkg.id,customerId:id})));
  return pkg;
}

async function ensureUnlinked(tx:Transaction,packageId:string,customerId:string) {
  const [existing] = await tx.select().from(links).where(and(eq(links.packageId,packageId),eq(links.customerId,customerId)));
  if (existing) throw new StockError("Customer already linked.");
}

export async function addPackageCustomer(tx:Transaction,id:string,version:string,customerId:string) {
  const [customer] = await tx.select().from(customers).where(eq(customers.id,customerId)).for("share");
  if (!customer?.isActive) throw new StockError("Select an active customer.");
  // Advance xmin so a stale edit or deletion cannot overlook the new assignment.
  const [pkg] = await tx.update(inventoryPackages).set({name:sql`${inventoryPackages.name}`})
    .where(and(eq(inventoryPackages.id,id),eq(packageVersion,version))).returning();
  if (!pkg) throw new StockError("Package changed. Refresh and try again.");
  if (pkg.customerId===customer.id) throw new StockError("Customer already linked.");
  await ensureUnlinked(tx,id,customer.id);
  await tx.insert(links).values({packageId:id,customerId:customer.id});
  return pkg.number;
}

export async function revisePackage(tx:Transaction,id:string,version:string,actor:Actor,changes:Changes|null) {
  const [pkg] = await tx.select().from(inventoryPackages)
    .where(and(eq(inventoryPackages.id,id),eq(packageVersion,version))).for("update");
  if (!pkg) throw new StockError("Package changed or was deleted. Refresh before trying again.");
  if (changes) await ensureUnlinked(tx,id,changes.customerId);
  const extra = await tx.select().from(links).where(eq(links.packageId,id));
  const pendingCount = Number(!!pkg.pendingAt)+extra.filter(c=>c.pendingAt).length;
  if (pendingCount) {
    const before = new Map(pkg.lines.map(l=>[l.productId,l]));
    const after = new Map(changes?.lines.map(l=>[l.productId,l]));
    for (const productId of [...new Set([...before.keys(),...after.keys()])].sort()) {
      const old = before.get(productId);
      const next = after.get(productId);
      const [p] = await tx.select().from(products).where(eq(products.id,productId)).for("share");
      if (!p || (old && old.unit!==p.unit) || (next && (!p.isActive || next.unit!==p.unit))) {
        throw new StockError("A product is unavailable or its unit changed. Check the package.");
      }
      const quantity = roundQty(((old?.quantity ?? 0)-(next?.quantity ?? 0))*pendingCount);
      if (quantity===0) continue;
      await postMovement(tx,{productId,quantity,type:quantity>0?"transfer_in":"transfer_out",actor,
        reference:{type:"package",id,number:"PKG-"+pkg.number},
        note:(changes?"Package edited · ":"Package deleted · ")+pkg.name});
    }
  }
  if (changes) await tx.update(inventoryPackages).set(changes).where(eq(inventoryPackages.id,id));
  else await tx.delete(inventoryPackages).where(eq(inventoryPackages.id,id));
  return {...pkg,pendingCount};
}

export async function markPackagePending(tx: Transaction, id: string, actor: Actor, version?:string, customerId?:string) {
  const [pkg] = await tx.select().from(inventoryPackages).where(and(eq(inventoryPackages.id,id),version === undefined ? undefined : eq(packageVersion,version))).for("update");
  if (!pkg) throw new StockError("Package changed. Refresh and try again.");
  const target = customerId ?? pkg.customerId;
  const primary = target===pkg.customerId;
  const assignment = and(eq(links.packageId,id),eq(links.customerId,target));
  const current = primary ? pkg : (await tx.select().from(links).where(assignment).for("update"))[0];
  if (!current || current.pendingAt) throw new StockError("Package changed, missing or already pending. Refresh and check it again.");
  const [customer] = await tx.select().from(customers).where(eq(customers.id,target)).for("share");
  if (!customer?.isActive) throw new StockError("The customer is no longer active.");
  // Consistent lock order when two packages contain the same products.
  for (const line of [...pkg.lines].sort((a,b)=>a.productId.localeCompare(b.productId))) {
    const [product] = await tx.select().from(products).where(eq(products.id,line.productId)).for("share");
    if (!product?.isActive || product.unit !== line.unit) {
      throw new StockError(line.name + " is inactive or its unit has changed.");
    }
    await postMovement(tx,{
      productId:line.productId, quantity:-line.quantity, type:"transfer_out", actor,
      reference:{type:"package",id,number:"PKG-"+pkg.number},
      note:pkg.name+" · "+customer.code,
    });
  }
  const status = {pendingAt:new Date(),pendingBy:actor.id};
  if (!primary) await tx.update(links).set(status).where(assignment);
  // Advance the shared version even when only an additional customer changed.
  await tx.update(inventoryPackages).set(primary ? status : {name:pkg.name}).where(eq(inventoryPackages.id,id));
  return pkg;
}
