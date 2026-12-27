"use server";

import { z } from "zod";
import { replaceShipment, recordMonthlyCall, checkMonthlyEdit } from "@/lib/monthly-orders";
import { keepSampleFree, sendFreePackage } from "@/lib/free-package";
import { autoAssignConfirmed } from "@/lib/auto-assign";
import { and, asc, eq, gte, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { nextOrderNumber } from "@/lib/order-number";
import { groupPrice, peopleValue } from "@/lib/order-amounts";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { orderProductByCode, searchOrderProducts, type OrderProduct } from "@/lib/data/orders";
import { getDb, schema, type Transaction } from "@/lib/db";
import type { OrderStatus } from "@/lib/db/schema";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { fillBackorders, releaseOrderLines, reserveOrderLines, StockError, type OrderShortage } from "@/lib/inventory";
import { formatQty } from "@/lib/products";
import { notify } from "@/lib/notifications";
import { CANCELLABLE_STATUSES, EDITABLE_STATUSES, ORDER_STATUS, RESERVING_STATUSES } from "@/lib/order-labels";
import { parseMoney, parseQuantity } from "@/lib/products";
import { orderHeaderSchema, validationError, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const round2 = (n: number) => Math.round(n * 100) / 100;

function refresh(id?: string, customerId?: string) {
  invalidate("orders", "stock", "customers", "deliveries", "notifications");
  revalidatePath("/samples");
  revalidatePath("/orders", "layout");
  revalidatePath("/inventory", "layout");
  revalidatePath("/dashboard");
  revalidatePath("/deliveries", "layout");
  if (id) revalidatePath(`/orders/${id}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

/** A confirmed order is ready for a delivery team: tell the people who assign teams. */
async function notifyNewOrder(tx: Transaction, user: CurrentUser, order: { id: string; number: string }, customerId: string, total: number, deliveryDate: string) {
  const [c] = await tx.select({ name: schema.customers.name, business: schema.customers.businessName }).from(schema.customers).where(eq(schema.customers.id, customerId));
  await notify(tx, {
    type: "order.new",
    title: `New order ${order.number} — assign a team`,
    body: `${c?.business ?? c?.name ?? "Customer"} · ${formatMoney(total)} · deliver ${formatDate(deliveryDate)}`,
    href: `/orders/${order.id}`,
    to: { permission: "delivery.manage" },
    actor: user,
  });
}

/* ---------------- Pickers ---------------- */

export async function findOrderProducts(q: string): Promise<OrderProduct[]> {
  const auth = await authorizeAction("orders.create");
  if (!auth.ok || q.trim().length < 2) return [];
  return searchOrderProducts(q.slice(0, 80));
}

export async function findOrderProductByCode(code: string): Promise<OrderProduct | null> {
  const auth = await authorizeAction("orders.create");
  if (!auth.ok || !code.trim()) return null;
  return orderProductByCode(code.slice(0, 80));
}

/* ---------------- Validation ---------------- */

type RawLine = { productId?: unknown; quantity?: unknown; unitPrice?: unknown; discount?: unknown };

type ParsedOrder = {
  header: {
    peopleCount: number;
    customerId: string;
    deliveryDate: string;
    deliveryAddress: string;
    areaId: string | null;
    contactPhone: string;
    notes: string | null;
  };
  lines: {
    productId: string;
    productName: string;
    sku: string;
    unit: string;
    quantity: number;
    unitPrice: number;
    discount: number;
    lineTotal: number;
  }[];
  subtotal: number;
  lineDiscountTotal: number;
  orderDiscount: number;
  total: number;
};

/**
 * Validates the whole order against current product data. Prices can be changed and discounted
 * per line or on the whole order, but never below each product's lowest allowed price
 * (or its selling price when no lowest price is set).
 */
async function parseOrder(
  formData: FormData,
  opts: { requireFutureDate: boolean; existingAreaId?: string | null },
): Promise<{ ok: true; order: ParsedOrder } | { ok: false; state: FormState }> {
  const header = orderHeaderSchema.safeParse({
    customerId: formData.get("customerId") ?? "",
    deliveryDate: formData.get("deliveryDate") ?? "",
    deliveryAddress: formData.get("deliveryAddress") ?? "",
    areaId: formData.get("areaId") ?? "",
    contactPhone: formData.get("contactPhone") ?? "",
    notes: formData.get("notes") ?? "",
    orderDiscount: formData.get("orderDiscount") ?? "",
  });
  if (!header.success) return { ok: false, state: validationError(header.error) };
  const h = header.data;
  const peopleCount = Number(formData.get("months") ?? 1);
  if (!Number.isSafeInteger(peopleCount) || peopleCount<1 || peopleCount>1200)
    return {ok:false,state:{status:"error",message:"Enter a month count from 1 to 1200."}};
  if (opts.requireFutureDate && h.deliveryDate < todayIso()) {
    return { ok: false, state: { status: "error", fieldErrors: { deliveryDate: ["The delivery date can't be in the past"] } } };
  }

  const db = await getDb();
  const [customer] = await db
    .select({ isActive: schema.customers.isActive, name: schema.customers.name })
    .from(schema.customers)
    .where(eq(schema.customers.id, h.customerId));
  if (!customer) return { ok: false, state: { status: "error", fieldErrors: { customerId: ["Choose a customer"] } } };
  if (!customer.isActive) return { ok: false, state: { status: "error", fieldErrors: { customerId: [`${customer.name} is deactivated`] } } };
  if (h.areaId && h.areaId !== opts.existingAreaId) {
    const [area] = await db.select({ isActive: schema.areas.isActive }).from(schema.areas).where(eq(schema.areas.id, h.areaId));
    if (!area?.isActive) return { ok: false, state: { status: "error", fieldErrors: { areaId: ["That area is inactive"] } } };
  }

  let raw: RawLine[];
  try {
    raw = JSON.parse(String(formData.get("lines") ?? "[]"));
    if (!Array.isArray(raw)) throw new Error();
  } catch {
    return { ok: false, state: { status: "error", message: "The order lines could not be read. Reload and try again." } };
  }
  if (raw.length === 0) return { ok: false, state: { status: "error", message: "Add at least one product." } };
  if (raw.length > 100) return { ok: false, state: { status: "error", message: "An order can have at most 100 products." } };

  const ids = raw.map((l) => String(l.productId ?? "")).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  const products = ids.length
    ? await db
        .select({
          id: schema.products.id,
          name: schema.products.name,
          sku: schema.products.sku,
          unit: schema.products.unit,
          sellingPrice: schema.products.sellingPrice,
          minSellingPrice: schema.products.minSellingPrice,
          isActive: schema.products.isActive,
        })
        .from(schema.products)
        .where(inArray(schema.products.id, ids))
    : [];
  const byId = new Map(products.map((p) => [p.id, p]));

  const errors: string[] = [];
  const lines: ParsedOrder["lines"] = [];
  let floorTotal = 0;
  const seen = new Set<string>();
  for (const [i, l] of raw.entries()) {
    const product = byId.get(String(l.productId ?? ""));
    if (!product) {
      errors.push(`Line ${i + 1}: product not found.`);
      continue;
    }
    const label = `"${product.name}"`;
    if (!product.isActive) {
      errors.push(`${label} is no longer sold.`);
      continue;
    }
    if (seen.has(product.id)) {
      errors.push(`${label} is listed twice — combine the quantities.`);
      continue;
    }
    seen.add(product.id);
    const quantity = parseQuantity(String(l.quantity ?? ""), product.unit);
    if (Number.isNaN(quantity) || quantity <= 0) {
      errors.push(`${label}: enter a quantity${product.unit === "kg" || product.unit === "l" ? "" : " (whole number)"}.`);
      continue;
    }
    const unitPrice = parseMoney(String(l.unitPrice ?? ""));
    if (Number.isNaN(unitPrice) || unitPrice <= 0) {
      errors.push(`${label}: enter a valid price.`);
      continue;
    }
    const discountText = String(l.discount ?? "").trim();
    const discount = discountText === "" ? 0 : parseMoney(discountText);
    const gross = round2(quantity * unitPrice);
    if (Number.isNaN(discount) || discount > gross) {
      errors.push(`${label}: the discount can't be more than ${formatMoney(gross)}.`);
      continue;
    }
    const lineTotal = round2(gross - discount);
    const floor = product.minSellingPrice ?? product.sellingPrice;
    const lineFloor = round2(quantity * floor);
    if (lineTotal < lineFloor) {
      errors.push(
        product.minSellingPrice == null
          ? `${label} can't be discounted (no lowest price set) — minimum ${formatMoney(lineFloor)}.`
          : `${label}: below the lowest allowed price of ${formatMoney(floor)} each (minimum ${formatMoney(lineFloor)} for this line).`,
      );
      continue;
    }
    floorTotal += lineFloor;
    lines.push({ productId: product.id, productName: product.name, sku: product.sku, unit: product.unit, quantity, unitPrice, discount: round2(discount), lineTotal });
  }
  if (errors.length) return { ok: false, state: { status: "error", message: errors.join(" ") } };

  const subtotal = round2(lines.reduce((s,l)=>s+l.lineTotal+l.discount,0));
  const lineDiscountTotal = round2(lines.reduce((s, l) => s + l.discount, 0));
  const orderDiscount = round2(h.orderDiscount ?? 0);
  const total = round2(subtotal - lineDiscountTotal - orderDiscount);
  if (total < round2(floorTotal)) {
    return {
      ok: false,
      state: {
        status: "error",
        fieldErrors: { orderDiscount: [`Too much discount: the order can't go below ${formatMoney(floorTotal)} (lowest allowed prices).`] },
      },
    };
  }

  const billed = lines.map(l=>groupPrice(l,peopleCount));
  if (![subtotal,orderDiscount,...lines.map(l=>l.unitPrice)].every(n=>Number.isFinite(n) && peopleValue(n,peopleCount)<1e12))
    return {ok:false,state:{status:"error",message:"The group amount is too large."}};
  const headerData = {
    peopleCount,
    customerId: h.customerId,
    deliveryDate: h.deliveryDate,
    deliveryAddress: h.deliveryAddress,
    areaId: h.areaId,
    contactPhone: h.contactPhone!, // required by the schema
    notes: h.notes,
  };
  return { ok: true, order: { header: headerData, lines:billed, subtotal:peopleValue(subtotal,peopleCount), lineDiscountTotal:peopleValue(lineDiscountTotal,peopleCount), orderDiscount:peopleValue(orderDiscount,peopleCount), total:peopleValue(total,peopleCount) } };
}

/** "Sugar 5 kg, Dhal 2 kg" */
const shortText = (s: OrderShortage[]) => s.map((x) => `${x.productName} ${formatQty(x.short, x.unit)}`).join(", ");
const reservedNote = (s: OrderShortage[]) => (s.length ? `Stock reserved — still to fill: ${shortText(s)} (filled when stock arrives)` : "Stock reserved");

async function addHistory(tx: Transaction, orderId: string, from: OrderStatus | null, to: OrderStatus, user: CurrentUser, note?: string) {
  await tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: from, toStatus: to, note: note ?? null, byId: user.id, byName: user.fullName });
}

/* ---------------- Save (create / edit) ---------------- */

export async function saveOrder(orderId: string | null, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction(orderId ? "orders.manage" : "orders.create");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const intent = formData.get("intent") === "confirm" ? "confirm" : "draft";
  const db = await getDb();

  let existing: typeof schema.orders.$inferSelect | undefined;
  if (orderId) {
    [existing] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    if (!existing) return { status: "error", message: "This order no longer exists." };
    if (!EDITABLE_STATUSES.includes(existing.status)) {
      return { status: "error", message: `A ${ORDER_STATUS[existing.status].label.toLowerCase()} order can't be edited.` };
    }
  }
  const routeId = existing?.planRouteId ?? (existing ? null : String(formData.get("routeId") ?? "") || null);
  if (routeId && !z.string().uuid().safeParse(routeId).success)
    return { status:"error", fieldErrors:{ routeId:["Choose a valid delivery route."] } };
  const willConfirm = intent === "confirm" || existing?.status === "confirmed";
  const parsed = await parseOrder(formData, { requireFutureDate: willConfirm, existingAreaId: existing?.areaId });
  if (!parsed.ok) return parsed.state;
  const { header, lines, subtotal, lineDiscountTotal, orderDiscount, total } = parsed.order;

  let id: string;
  let shortages: OrderShortage[] = [];
  let placed = false;
  try {
    ({ id } = await db.transaction(async (tx) => {
      let freed: string[] = [];
      const totals = { planStart:header.peopleCount>1?header.deliveryDate:null, subtotal, lineDiscountTotal, orderDiscount, total };
      let order: { id: string; number: string };
      let previous: OrderStatus | null = null;

      if (existing) {
        const [locked] = await tx.select().from(schema.orders).where(eq(schema.orders.id, existing.id)).for("update");
        if (!locked || !EDITABLE_STATUSES.includes(locked.status)) throw new StockError("This order was changed by someone else. Reload and try again.");
        await checkMonthlyEdit(tx,locked.id,locked.customerId!==header.customerId);
        if (locked.customerId!==header.customerId) {
          const [assigned] = await tx.select({id:schema.samples.id}).from(schema.samples)
            .where(and(eq(schema.samples.orderId,locked.id),isNull(schema.samples.deletedAt)));
          if (assigned) throw new StockError("This order has a sample. Its customer cannot be changed.");
        }
        previous = locked.status;
        if (RESERVING_STATUSES.includes(locked.status)) freed = await releaseOrderLines(tx, locked.id);
        await tx.update(schema.orders).set({ ...header, ...totals, updatedAt: new Date() }).where(eq(schema.orders.id, locked.id));
        await tx.delete(schema.orderItems).where(eq(schema.orderItems.orderId, locked.id));
        order = { id: locked.id, number: locked.number };
      } else {
        if (routeId) {
          const {routes,routeVisits} = schema;
          const [route] = await tx.select({id:routes.id}).from(routes).where(eq(routes.id,routeId)).for("share");
          if (!route) throw new StockError("This route no longer exists. Reload the page and choose another route.");
          const [next] = await tx.select({date:routeVisits.visitDate}).from(routeVisits)
            .where(and(eq(routeVisits.routeId,routeId),gte(routeVisits.visitDate,todayIso())))
            .orderBy(asc(routeVisits.visitDate)).limit(1).for("share");
          if (next && next.date !== header.deliveryDate)
            throw new StockError("The next route visit changed to "+formatDate(next.date)+". Reload the page before saving.");
        }
        // Confirming no longer fails for lack of stock: what's missing becomes a backorder.
        const [created] = await tx
          .insert(schema.orders)
          .values({ ...header, ...totals, planRouteId:routeId, number: await nextOrderNumber(tx), createdById: user.id, createdByName: user.fullName })
          .returning({ id: schema.orders.id, number: schema.orders.number });
        order = created;
      }
      await tx.insert(schema.orderItems).values(lines.map((l) => ({ ...l, orderId: order.id })));

      const nextStatus: OrderStatus = willConfirm ? "confirmed" : "draft";
      if (nextStatus === "confirmed") shortages = await reserveOrderLines(tx, order.id);
      // Stock this edit gave back (and didn't take again) goes to orders waiting for it.
      if (freed.length) await fillBackorders(tx, freed, user);
      if (nextStatus !== previous) {
        await tx
          .update(schema.orders)
          .set({ status: nextStatus, ...(nextStatus === "confirmed" ? { confirmedAt: new Date() } : {}) })
          .where(eq(schema.orders.id, order.id));
        await addHistory(tx, order.id, previous, nextStatus, user, nextStatus === "confirmed" ? reservedNote(shortages) : undefined);
      } else if (previous === "confirmed") {
        await addHistory(tx, order.id, "confirmed", "confirmed", user, `Order edited — ${reservedNote(shortages).replace(/^Stock/, "stock")}`);
      }

      await audit(
        {
          actor: actorOf(user),
          action: !existing ? "order.create" : nextStatus === "confirmed" && previous !== "confirmed" ? "order.confirm" : "order.update",
          entityType: "order",
          entityId: order.id,
          summary: !existing
            ? `${nextStatus === "confirmed" ? "Took and confirmed" : "Saved draft"} order ${order.number} for ${formatMoney(total)} (${lines.length} product${lines.length === 1 ? "" : "s"})`
            : `Edited order ${order.number}${nextStatus === "confirmed" && previous !== "confirmed" ? " and confirmed it" : ""} — now ${formatMoney(total)}`,
          metadata: { total, lines: lines.length, deliveryDate: header.deliveryDate, shortages },
        },
        tx,
      );
      if (nextStatus === "confirmed" && previous !== "confirmed") {
        await notifyNewOrder(tx, user, order, header.customerId, total, header.deliveryDate);
        // Straight onto the route's delivery for that day (when stock, visit and crew allow).
        placed = (await autoAssignConfirmed(tx, order.id, user)).assigned;
      }
      return order;
    }));
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }

  refresh(id, header.customerId);
  if (routeId) revalidatePath("/routes/"+routeId);
  redirect(`/orders/${id}?${willConfirm ? "confirmed" : "saved"}=1${shortages.length ? "&short=1" : ""}${placed ? "&delivery=1" : ""}`);
}

/* ---------------- Status changes ---------------- */

/** Confirms a saved draft: re-checks prices are still allowed and reserves the stock. */
export async function confirmOrder(id: string): Promise<FormState> {
  const auth = await authorizeAction("orders.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const db = await getDb();
  let customerId = "";
  let shortages: OrderShortage[] = [];
  let placement = "";
  try {
    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, id)).for("update");
      if (!order) throw new StockError("This order no longer exists.");
      if (order.status !== "draft") throw new StockError("Only draft orders can be confirmed.");
      if (order.deliveryDate < todayIso()) throw new StockError("The delivery date has passed. Edit the order and choose a new date.");
      customerId = order.customerId;
      const items = await tx
        .select({ productId: schema.orderItems.productId, quantity: schema.orderItems.quantity, name: schema.orderItems.productName, isActive: schema.products.isActive })
        .from(schema.orderItems)
        .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
        .where(eq(schema.orderItems.orderId, id));
      const inactive = items.filter((i) => !i.isActive).map((i) => i.name);
      if (inactive.length) throw new StockError(`No longer sold: ${inactive.join(", ")}. Edit the order first.`);
      shortages = await reserveOrderLines(tx, id);
      await tx.update(schema.orders).set({ status: "confirmed", confirmedAt: new Date(), updatedAt: new Date() }).where(eq(schema.orders.id, id));
      await addHistory(tx, id, "draft", "confirmed", user, reservedNote(shortages));
      await audit(
        { actor: actorOf(user), action: "order.confirm", entityType: "order", entityId: id, summary: `Confirmed order ${order.number} (${formatMoney(order.total)})` },
        tx,
      );
      await notifyNewOrder(tx, user, order, order.customerId, order.total, order.deliveryDate);
      placement = (await autoAssignConfirmed(tx, id, user)).note;
    });
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(id, customerId);
  return {
    status: "success",
    message: (shortages.length ? `Order confirmed. Still to fill: ${shortText(shortages)} — reserved automatically when stock arrives.` : "Order confirmed — stock reserved.") + (placement ? " " + placement : ""),
  };
}

/** Cancels an order with a reason; reserved stock goes back to available. */
export async function cancelOrder(id: string, reason: string): Promise<FormState> {
  const auth = await authorizeAction("orders.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const note = reason.trim();
  if (note.length < 3) return { status: "error", message: "Give a reason for cancelling." };
  const user = auth.user;
  const db = await getDb();
  let customerId = "";
  let number = "";
  let released = false;
  try {
    await db.transaction(async (tx) => {
      const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, id)).for("update");
      if (!order) throw new StockError("This order no longer exists.");
      if (!CANCELLABLE_STATUSES.includes(order.status)) {
        throw new StockError(`A ${ORDER_STATUS[order.status].label.toLowerCase()} order can't be cancelled.`);
      }
      customerId = order.customerId;
      number = order.number;
      const [loaded] = await tx
        .select({ number: schema.deliveries.number })
        .from(schema.deliveries)
        .where(and(eq(schema.deliveries.orderId, id), eq(schema.deliveries.onVehicle, true)));
      if (loaded) throw new StockError(`Its goods are on a vehicle (${loaded.number}). Cancel it after the vehicle's end-of-day return has been checked.`);
      if (RESERVING_STATUSES.includes(order.status)) {
        const freed = await releaseOrderLines(tx, id);
        released = freed.length > 0;
        // The stock it held goes to orders waiting for it.
        if (freed.length) await fillBackorders(tx, freed, user);
      }
      // An assigned order is taken back from its team (it can't be out for delivery here).
      await tx
        .update(schema.deliveries)
        .set({ status: "cancelled", note: `Order cancelled: ${note.slice(0, 300)}`, updatedAt: new Date() })
        .where(and(eq(schema.deliveries.orderId, id), eq(schema.deliveries.status, "assigned")));
      await tx
        .update(schema.orders)
        .set({ status: "cancelled", cancelReason: note.slice(0, 500), cancelledAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.orders.id, id));
      await addHistory(tx, id, order.status, "cancelled", user, note.slice(0, 500));
      await audit(
        {
          actor: actorOf(user),
          action: "order.cancel",
          entityType: "order",
          entityId: id,
          summary: `Cancelled order ${order.number} (${formatMoney(order.total)})`,
          metadata: { reason: note, previousStatus: order.status },
        },
        tx,
      );
    });
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(id, customerId);
  return { status: "success", message: `${number} cancelled${released ? " — reserved stock released" : ""}.` };
}

export async function monthlyCall(id:string,_prev:FormState,form:FormData):Promise<FormState> {
  const auth=await authorizeAction("delivery.manage");
  if(!auth.ok) return {status:"error",message:auth.error};
  const date=String(form.get("date"));
  const decision=form.get("decision");
  const vehicle=z.string().uuid().safeParse(form.get("vehicle"));
  const route=z.string().uuid().safeParse(form.get("route"));
  const raw=String(form.get("package")??"");
  const [packageId,version]=raw.split(":");
  const choice=raw?{id:packageId,version}:undefined;
  if(choice && (!z.string().uuid().safeParse(packageId).success || !/^\d+$/.test(version)))
    return {status:"error",message:"Select an available package."};
  const childId=z.string().uuid().safeParse(form.get("childId"));
  const sample=z.string().uuid().safeParse(form.get("sample"));
  if(decision==="sample" && !sample.success) return {status:"error",message:"Choose the sample the customer is using."};
  if(!z.string().uuid().safeParse(id).success || !z.string().date().safeParse(date).success ||
     (decision!=="skip" && decision!=="included" && decision!=="sample" && !(decision==="replace" && childId.success)))
    return {status:"error",message:"Select the customer's answer and a valid delivery date."};
  const db=await getDb();
  const user=auth.user;
  try {
    await db.transaction(async tx=>{
      const result=decision==="replace" ? await replaceShipment(tx,id,childId.data!,user,choice)
        : await recordMonthlyCall(tx,id,date,decision,user,route.data,choice,vehicle.data,sample.data);

      await audit({actor:actorOf(user),action:"order.monthly",entityType:"order",entityId:id,
        summary:decision==="replace"?"Monthly package changed":result?"Customer confirmed "+result.child.number:decision==="sample"?"Customer used a sample for "+date.slice(0,7):"Customer skipped "+date.slice(0,7),
        metadata:{date,decision,vehicleId:vehicle.data,packageId,routeId:route.data,childId:result?.child.id,sampleId:sample.data}},tx);
    });
  } catch(e) {
    if(e instanceof StockError) return {status:"error",message:e.message};
    throw e;
  }
  refresh(id);
  invalidate("fleet");
  revalidatePath("/vehicles","layout");
  revalidatePath("/deliveries","layout");
  revalidatePath("/routes","layout");
  if(decision==="sample") revalidatePath("/samples");
  return {status:"success",message:"Call saved."};
}

/* ---------------- Free package at the end of a plan that came with a sample ---------------- */

export async function giveFreePackage(id:string,input:{mode:"keep"}|{mode:"send";packageId:string;version:string;difference:number}):Promise<FormState> {
  const auth=await authorizeAction("samples.manage");
  if(!auth.ok) return {status:"error",message:auth.error};
  const user=auth.user;
  const uuid=z.string().uuid();
  if(!uuid.safeParse(id).success) return {status:"error",message:"This order no longer exists."};
  if(input.mode==="send" && (!uuid.safeParse(input.packageId).success || !/^\d+$/.test(String(input.version)) || !Number.isFinite(input.difference) || input.difference<0))
    return {status:"error",message:"Select an available package."};
  if(input.mode!=="keep" && input.mode!=="send") return {status:"error",message:"Choose how to give the free package."};
  const db=await getDb();
  let message="";
  let customerId="";
  try {
    await db.transaction(async tx=>{
      if(input.mode==="keep"){
        const sample=await keepSampleFree(tx,id,user);
        customerId=sample.customerId;
        message="SMP-"+sample.number+" kept by the customer as the free package.";
        await audit({actor:actorOf(user),action:"sample.free",entityType:"order",entityId:id,summary:message,metadata:{sampleId:sample.id}},tx);
      } else {
        const result=await sendFreePackage(tx,id,{id:input.packageId,version:input.version,difference:input.difference},user);
        customerId=result.order.customerId;
        message=result.order.number+" created for the free package"+(result.difference>0?` — customer pays ${formatMoney(result.difference)}`:" — no charge")+"."
          +(result.shortages.length?" Waiting for stock before it can be assigned.":" Assign it to a route to deliver.");
        await audit({actor:actorOf(user),action:"sample.free",entityType:"order",entityId:id,summary:message,
          metadata:{freeOrderId:result.order.id,packageId:input.packageId,difference:result.difference}},tx);
        await notifyNewOrder(tx,user,result.order,result.order.customerId,result.order.total,result.order.deliveryDate);
      }
    });
  } catch(e) {
    if(e instanceof StockError) return {status:"error",message:e.message};
    throw e;
  }
  refresh(id,customerId);
  return {status:"success",message};
}
