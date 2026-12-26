"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { orderProductsByIds } from "@/lib/data/orders";
import { getDb, schema } from "@/lib/db";
import { parseLines } from "@/lib/inventory-lines";
import { createPackage, type orderPackageOptions, packageLocked, packageVersion } from "@/lib/inventory-packages";

const request = z.union([
  z.object({ id: z.string().uuid(), version: z.string() }),
  z.object({
    name: z.string().trim().min(1).max(100),
    items: z.array(z.object({ productId: z.string().uuid(), quantity: z.string().max(32) })).min(1).max(100),
  }),
]);

export async function prepareOrderPackage(input: z.infer<typeof request>) {
  const auth = await authorizeAction("orders.create");
  if (!auth.ok) return { error: "Order creation access required." } as const;
  const result = request.safeParse(input);
  if (!result.success) return { error: "Check the package name and products." } as const;
  const db = await getDb();
  const data = result.data;
  const p = schema.inventoryPackages;
  let option: Awaited<ReturnType<typeof orderPackageOptions>>[number] | undefined;
  if ("id" in data) {
    [option] = await db.select({ id:p.id, number:p.number, name:p.name, lines:p.lines, version:packageVersion })
      .from(p).where(and(eq(p.id,data.id),eq(packageVersion,data.version),sql`not ${packageLocked}`));
    if (!option) return { error: "Package changed or was deleted. Refresh the list and try again." } as const;
  }
  const raw = "items" in data ? data.items : option!.lines;
  const parsed = await parseLines(raw,{mode:"in",maxLines:100});
  if (!parsed.ok) return { error: parsed.errors.join(" ") } as const;
  const lines = parsed.lines.map(({productId,name,quantity,unit})=>({productId,name,quantity,unit}));
  const products = await orderProductsByIds(lines.map(l=>l.productId));
  if (products.length !== lines.length || lines.some((l,i)=>products.find(p=>p.id===l.productId)?.unit!==l.unit ||
      (option && option.lines[i].unit!==l.unit))) {
    return { error:"A package product is unavailable or its unit changed. Check the package." } as const;
  }
  if ("name" in data) {
    option = await db.transaction(async tx=>{
      const pkg = await createPackage(tx,data.name,lines,auth.user.id);
      await audit({actor:auth.user,action:"package.create",entityType:"package",entityId:pkg.id,
        summary:"Created PKG-"+pkg.number+" from New order"},tx);
      const [row] = await tx.select({version:packageVersion}).from(p).where(eq(p.id,pkg.id));
      return {id:pkg.id,number:pkg.number,name:pkg.name,lines,version:row.version};
    });
    revalidatePath("/inventory/packege");
    revalidatePath("/orders/new");
  }
  return { option:option!, products };
}
