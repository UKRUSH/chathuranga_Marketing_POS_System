import "server-only";
import { alias } from "drizzle-orm/pg-core";
import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Database, Transaction } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/dal";
import { outletAssets, outletAssignments, outletEvents, outlets, outletStock, products, type OutletLine } from "@/lib/db/schema";
import { postMovement, StockError } from "@/lib/inventory";
import { allowsFraction, roundQty } from "@/lib/products";

const id = z.string().uuid();
const name = z.string().trim().min(1).max(100);
const quantity = z.number().int().positive().max(1000000);
const basket = z.array(z.object({ id, qty: z.number().positive().max(1000000), price: z.number().nonnegative() })).min(1).max(100);
const assetState = z.object({ name, balance:z.number().int().min(0).max(2147483647), fixed:z.boolean() });
const command = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create"), name, address: z.string().trim().max(200) }),
  z.object({ kind: z.literal("dispatch"), outletId: id, items: basket, requestId: id.optional() }),
  z.object({ kind: z.literal("request"), outletId: id, items: basket, note: z.string().trim().max(500).default("") }),
  z.object({ kind: z.literal("receive"), outletId: id, dispatchId: id }),
  z.object({ kind: z.literal("expense"), outletId: id, note: name, amount: z.number().positive().max(999999999999).refine(n => Math.round(n*100)/100 === n) }),
  z.object({ kind: z.literal("sale"), outletId: id, items: basket, discount: z.number().nonnegative().max(999999999999) }),
  z.object({ kind: z.literal("supply"), outletId: id, name, qty: quantity, fixed: z.boolean().default(false) }),
  z.object({ kind: z.literal("asset_edit"), outletId:id, assetId:id, expected:assetState, changes:assetState }),
  z.object({ kind: z.literal("asset_delete"), outletId:id, assetId:id, expected:assetState }),
  z.object({ kind: z.literal("classify"), outletId: id, assetId: id, fixed: z.boolean() }),
  z.object({ kind: z.literal("use"), outletId: id, assetId: id, qty: quantity, note: name }),
]);

export async function legacyOutletCosts(db: Database, history: (typeof outletEvents.$inferSelect)[]) {
  const ids = new Set(history.flatMap(e=>e.kind==="sale" ? e.lines.filter(l=>l.costPrice==null).map(l=>l.id) : []));
  if (!ids.size) return {};
  const costs = await db.select({id:products.id,cost:products.costPrice}).from(products).where(inArray(products.id,[...ids]));
  return Object.fromEntries(costs.map(p=>[p.id,p.cost]));
}

export async function pendingOutletRequests(db: Database, user: CurrentUser) {
  if (user.role !== "admin" || user.outletOnly) return [];
  const fulfilled = alias(outletEvents,"fulfilled");
  return db.select({request:outletEvents,location:outlets.name}).from(outletEvents)
    .innerJoin(outlets,eq(outlets.id,outletEvents.outletId))
    .leftJoin(fulfilled,eq(fulfilled.dispatchId,outletEvents.id))
    .where(and(eq(outletEvents.kind,"request"),isNull(fulfilled.id))).orderBy(outletEvents.number);
}

export async function recordOutlet(tx: Transaction, user: CurrentUser, input: unknown) {
  const result = command.safeParse(input);
  if (!result.success) throw new StockError("Check the quantities, amounts and required fields.");
  const data = result.data;
  const [assignment] = await tx.select().from(outletAssignments)
    .where(eq(outletAssignments.employeeId,user.employeeId)).for("share");
  const admin = !assignment && user.role === "admin";
  if (data.kind === "create") {
    if (!admin) throw new StockError("Admin access required.");
    const [created] = await tx.insert(outlets).values({name:data.name,address:data.address}).onConflictDoNothing().returning();
    if (!created) throw new StockError("This outlet name is already taken.");
    return { outletId: created.id, kind: data.kind };
  }
  const { outletId, kind } = data;
  const assigned = assignment?.outletId === outletId;
  const adminOnly = ["dispatch","supply","classify","asset_edit","asset_delete"].includes(kind);
  const allowed = kind === "expense" ? admin || assigned : adminOnly ? admin : assigned;
  if (!allowed) {
    throw new StockError("You cannot do this for this outlet.");
  }
  // Serialize receipts, sales and asset withdrawals for this outlet.
  const [outlet] = await tx.select().from(outlets).where(eq(outlets.id,outletId)).for("update");
  if (!outlet) throw new StockError("Outlet not found.");
  const lines: OutletLine[] = [];
  const eventId = crypto.randomUUID();
  let assetNote = "";
  let gross = 0, floor = 0, discount = 0;
  switch (data.kind) {
    case "request":
    case "dispatch":
    case "sale": {
      if (data.kind === "dispatch" && data.requestId) {
        const [request] = await tx.select().from(outletEvents).where(and(eq(outletEvents.id,data.requestId),
          eq(outletEvents.kind,"request"),eq(outletEvents.outletId,outletId)));
        const [sent] = await tx.select().from(outletEvents).where(eq(outletEvents.dispatchId,data.requestId));
        if (!request || sent) throw new StockError("Request unavailable or already sent. Refresh to see pending requests.");
        const wanted = new Map(request.lines.map(line=>[line.id,line.qty]));
        if (data.items.length !== wanted.size || data.items.some(item=>wanted.get(item.id)!==item.qty)) {
          throw new StockError("Products and quantities must match the request.");
        }
      }
      const seen = new Set<string>();
      for (const item of data.items.sort((a,b)=>a.id.localeCompare(b.id))) {
        const [p] = await tx.select().from(products).where(eq(products.id,item.id)).for("share");
        const qty = item.qty;
        if (!p?.isActive || seen.has(item.id) || roundQty(qty) !== qty || (!allowsFraction(p.unit) && !Number.isInteger(qty))) {
          throw new StockError("Check the product and quantity. Combine repeated items.");
        }
        seen.add(item.id);
        lines.push({id:p.id,name:p.name,qty,price:p.sellingPrice,unit:p.unit,
          ...(data.kind==="sale" ? {costPrice:p.costPrice} : {})});
        if (data.kind === "request") {
          const [stock] = await tx.select().from(outletStock).where(and(eq(outletStock.outletId,outletId),eq(outletStock.productId,p.id)));
          if (!stock) throw new StockError("Choose products from this outlet's inventory.");
          continue;
        }
        if (data.kind === "dispatch") {
          await postMovement(tx,{productId:p.id,type:"transfer_out",quantity:-qty,actor:user,
            reference:{type:"outlet",id:eventId,number:outlet.name},note:"Sent to " + outlet.name});
        } else {
          if (p.sellingPrice !== item.price) throw new StockError("Price changed. Refresh before billing.");
          const [changed] = await tx.update(outletStock).set({balance:sql`${outletStock.balance} - ${qty}`})
            .where(and(eq(outletStock.outletId,outletId),eq(outletStock.productId,p.id),gte(outletStock.balance,qty))).returning();
          if (!changed) throw new StockError("Insufficient outlet stock for " + p.name);
          gross += Math.round(Math.round(p.sellingPrice*100)*qty);
          floor += Math.round(Math.round((p.minSellingPrice ?? p.sellingPrice)*100)*qty);
        }
      }
      if (data.kind === "sale") {
        discount = Math.round(data.discount*100);
        if (discount/100 !== data.discount || discount > gross - floor || gross <= discount) {
          throw new StockError("Check the discount. Respect minimum prices and keep the bill total positive.");
        }
      }
      break;
    }
    case "receive": {
      const [sent] = await tx.select().from(outletEvents).where(and(eq(outletEvents.id,data.dispatchId),
        eq(outletEvents.kind,"dispatch"),eq(outletEvents.outletId,outletId)));
      const [received] = await tx.select().from(outletEvents).where(eq(outletEvents.dispatchId,data.dispatchId));
      if (!sent || received) throw new StockError("Dispatch unavailable or already received.");
      for (const line of sent.lines) {
        await tx.insert(outletStock).values({outletId,productId:line.id,balance:line.qty})
          .onConflictDoUpdate({target:[outletStock.outletId,outletStock.productId],set:{balance:sql`${outletStock.balance} + ${line.qty}`}});
      }
      lines.push(...sent.lines);
      break;
    }
    case "asset_edit":
    case "asset_delete": {
      // Compare the displayed balance before overwriting an employee's recent use.
      const {expected} = data;
      const match = and(eq(outletAssets.id,data.assetId),eq(outletAssets.outletId,outletId),
        eq(outletAssets.balance,expected.balance),eq(outletAssets.name,expected.name),eq(outletAssets.fixed,expected.fixed));
      if (data.kind === "asset_edit" && data.changes.name !== expected.name) {
        const [duplicate] = await tx.select().from(outletAssets)
          .where(and(eq(outletAssets.outletId,outletId),eq(outletAssets.name,data.changes.name)));
        if (duplicate) throw new StockError("An asset with this name already exists in this outlet.");
      }
      const [asset] = data.kind === "asset_edit"
        ? await tx.update(outletAssets).set(data.changes).where(match).returning()
        : await tx.delete(outletAssets).where(match).returning();
      if (!asset) throw new StockError("This asset changed or was removed. Refresh and check its balance.");
      lines.push({id:asset.id,name:asset.name,qty:asset.balance,unit:"pcs",price:0});
      const oldType = expected.fixed ? "Fixed asset" : "Consumable";
      assetNote = data.kind === "asset_edit"
        ? `Previously ${expected.name} × ${expected.balance} (${oldType}). Now ${asset.fixed ? "Fixed asset" : "Consumable"}.`
        : oldType;
      break;
    }
    case "classify": {
      const [asset] = await tx.update(outletAssets).set({fixed:data.fixed})
        .where(and(eq(outletAssets.id,data.assetId),eq(outletAssets.outletId,outletId))).returning();
      if (!asset) throw new StockError("Asset not found.");
      lines.push({id:asset.id,name:asset.name,qty:asset.balance,unit:"pcs",price:0});
      break;
    }
    case "supply":
    case "use": {
      const [asset] = data.kind === "supply"
        ? await tx.insert(outletAssets).values({outletId,name:data.name,balance:data.qty,fixed:data.fixed})
          .onConflictDoUpdate({target:[outletAssets.outletId,outletAssets.name],setWhere:eq(outletAssets.fixed,data.fixed),set:{balance:sql`${outletAssets.balance} + ${data.qty}`}}).returning()
        : await tx.update(outletAssets).set({balance:sql`case when ${outletAssets.fixed} then ${outletAssets.balance} else ${outletAssets.balance} - ${data.qty} end`})
          .where(and(eq(outletAssets.id,data.assetId),eq(outletAssets.outletId,outletId),gte(outletAssets.balance,data.qty))).returning();
      if (!asset) throw new StockError(data.kind==="supply" ? "Select the existing asset type or change its type first." : "Insufficient assets available.");
      lines.push({id:asset.id,name:asset.name,qty:data.qty,unit:"pcs",price:0});
      break;
    }
  }
  await tx.insert(outletEvents).values({id:eventId,outletId,kind,actorId:user.id,actor:user.fullName,lines,
    dispatchId:data.kind==="receive"?data.dispatchId:data.kind==="dispatch"?data.requestId:null, note:data.kind==="classify" ? (data.fixed?"Fixed asset":"Consumable") : "note" in data ? data.note : assetNote,
    total:data.kind === "expense" ? data.amount : (gross-discount)/100,discount:discount/100});
  return {outletId,kind,eventId};
}
