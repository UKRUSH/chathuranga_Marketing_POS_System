import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, type Transaction } from "@/lib/db";
import { inventoryPackages as packages, inventoryPackageCustomers as links, type PackageLine } from "@/lib/db/schema";
import { StockError } from "@/lib/inventory";

export const packageVersion = sql<string>`"inventory_packages".xmin::text`;

// Preserve the original contents of packages that already posted stock movements.
export const packageLocked = sql<boolean>`("inventory_packages"."pending_at" is not null or exists (
  select 1 from ${links} where ${links.packageId} = "inventory_packages"."id" and ${links.pendingAt} is not null
))`;

export async function orderPackageOptions() {
  const db = await getDb();
  return db.select({id:packages.id,number:packages.number,name:packages.name,version:packageVersion,lines:packages.lines})
    .from(packages).where(sql`not ${packageLocked}`).orderBy(desc(packages.number));
}

export async function createPackage(tx:Transaction,name:string,lines:PackageLine[],createdBy:string) {
  const [pkg] = await tx.insert(packages).values({name,lines,createdBy}).returning();
  return pkg;
}

export async function revisePackage(tx:Transaction,id:string,version:string,changes:{name:string;lines:PackageLine[]}|null) {
  const match = and(eq(packages.id,id),eq(packageVersion,version),sql`not ${packageLocked}`);
  const [pkg] = await tx.select().from(packages).where(match).for("update");
  if (!pkg) throw new StockError("Package changed, was deleted or has historical stock deductions. Refresh and try again.");
  if (changes) await tx.update(packages).set({name:changes.name,lines:changes.lines}).where(eq(packages.id,id));
  else await tx.delete(packages).where(eq(packages.id,id));
  return pkg;
}
