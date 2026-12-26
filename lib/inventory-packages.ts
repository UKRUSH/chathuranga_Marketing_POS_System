import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { inventoryPackages, customers, products, type PackageLine } from "@/lib/db/schema";
import { postMovement, StockError } from "@/lib/inventory";

import { roundQty } from "@/lib/products";

type Actor = {id:string;fullName:string};
type Changes = {name:string;customerId:string;lines:PackageLine[]};

// PostgreSQL changes xmin on every update, including the draft → pending transition.
export const packageVersion = sql<string>`"inventory_packages".xmin::text`;

export async function revisePackage(tx:Transaction,id:string,version:string,actor:Actor,changes:Changes|null) {
  const [pkg] = await tx.select().from(inventoryPackages)
    .where(and(eq(inventoryPackages.id,id),eq(packageVersion,version))).for("update");
  if (!pkg) throw new StockError("Package changed or was deleted. Refresh before trying again.");
  if (pkg.pendingAt) {
    const before = new Map(pkg.lines.map(l=>[l.productId,l]));
    const after = new Map(changes?.lines.map(l=>[l.productId,l]));
    for (const productId of [...new Set([...before.keys(),...after.keys()])].sort()) {
      const old = before.get(productId);
      const next = after.get(productId);
      const [p] = await tx.select().from(products).where(eq(products.id,productId)).for("share");
      if (!p || (old && old.unit!==p.unit) || (next && (!p.isActive || next.unit!==p.unit))) {
        throw new StockError("A product is unavailable or its unit changed. Check the package.");
      }
      const quantity = roundQty((old?.quantity ?? 0)-(next?.quantity ?? 0));
      if (quantity===0) continue;
      await postMovement(tx,{productId,quantity,type:quantity>0?"transfer_in":"transfer_out",actor,
        reference:{type:"package",id,number:"PKG-"+pkg.number},
        note:(changes?"Package edited · ":"Package deleted · ")+pkg.name});
    }
  }
  if (changes) await tx.update(inventoryPackages).set(changes).where(eq(inventoryPackages.id,id));
  else await tx.delete(inventoryPackages).where(eq(inventoryPackages.id,id));
  return pkg;
}

export async function markPackagePending(tx: Transaction, id: string, actor: Actor, version?:string) {
  const [pkg] = await tx.select().from(inventoryPackages).where(and(eq(inventoryPackages.id,id),version === undefined ? undefined : eq(packageVersion,version))).for("update");
  if (!pkg || pkg.pendingAt) throw new StockError("Package changed, missing or already pending. Refresh and check it again.");
  const [customer] = await tx.select().from(customers).where(eq(customers.id,pkg.customerId)).for("share");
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
  await tx.update(inventoryPackages).set({pendingAt:new Date(),pendingBy:actor.id}).where(eq(inventoryPackages.id,id));
  return pkg;
}
