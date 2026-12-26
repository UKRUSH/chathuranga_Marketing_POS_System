"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";

import { getDb } from "@/lib/db";
import { StockError } from "@/lib/inventory";
import { parseLines, readLines } from "@/lib/inventory-lines";
import { pickerProductsByIds } from "@/lib/data/inventory";
import { createPackage, revisePackage } from "@/lib/inventory-packages";

const uuid = z.string().uuid();
export async function editProducts(ids:string[]) {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok || !can(auth.user.role,"inventory.view") || !z.array(uuid).max(200).safeParse(ids).success) return [];
  return (await pickerProductsByIds(ids)).map(p=>({...p,costPrice:0}));
}

export async function savePackage(form:FormData, existing?:{id:string;version:string}) {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok || !can(auth.user.role,"inventory.view")) return {error:"Inventory management access required."};
  const name = String(form.get("name")??"").trim();
  if (!name || name.length>100) return {error:"Enter a package name (up to 100 characters)."};
  const raw = readLines(form);
  if (!raw || raw.some(l=>!l || !uuid.safeParse(l.productId).success)) return {error:"Check the product list."};
  const parsed = await parseLines(raw,{mode:"in"});
  if (!parsed.ok) return {error:parsed.errors.join(" ")};
  const db = await getDb();
  const actor = auth.user;
  if (existing && !uuid.safeParse(existing.id).success) return {error:"Invalid package."};
  try {
  const result = await db.transaction(async tx=>{
    const lines = parsed.lines.map(({productId,name,unit,quantity})=>({productId,name,unit,quantity}));
    if (existing) {
      const pkg = await revisePackage(tx,existing.id,existing.version,{name,lines});
      await audit({actor,action:"package.edit",entityType:"package",entityId:pkg.id,
        summary:"Edited PKG-"+pkg.number,metadata:{before:pkg,after:{name,lines}}},tx);
      return {message:"PKG-"+pkg.number+" updated."};
    }
    const pkg = await createPackage(tx,name,lines,actor.id);
    await audit({actor,action:"package.create",entityType:"package",entityId:pkg.id,summary:"Created PKG-"+pkg.number},tx);
    return {message:"PKG-"+pkg.number+" saved."};
  });
  revalidatePath("/customers");
  revalidatePath("/inventory","layout");
  return result;
  } catch(error) {
    if (error instanceof StockError) return {error:error.message};
    throw error;
  }
}

export async function deletePackage(id:string,version:string) {
  const auth = await authorizeAction("inventory.manage");
  if (!auth.ok || !can(auth.user.role,"inventory.view") || !uuid.safeParse(id).success) return {error:"Cannot delete this package."};
  const db = await getDb();
  try {
    const pkg = await db.transaction(async tx=>{
      const removed = await revisePackage(tx,id,version,null);
      await audit({actor:auth.user,action:"package.delete",entityType:"package",entityId:id,
        summary:"Deleted PKG-"+removed.number,metadata:{before:removed}},tx);
      return removed;
    });
    revalidatePath("/customers");
    revalidatePath("/inventory","layout");
    return {message:"PKG-"+pkg.number+" deleted."};
  } catch(error) {
    if (error instanceof StockError) return {error:error.message};
    throw error;
  }
}
