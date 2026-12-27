import "server-only";
import { and, eq, inArray, isNull, desc } from "drizzle-orm";
import { getDb, type Database, type Transaction } from "@/lib/db";
import { samples, sampleRewards as rewards, orders, orderItems, deliveries, deliveryItems, orderStatusHistory,
  installmentPlans as plans, installmentPlanItems, customers, products, teams, routes, routeVisits, vehicles, type InstallmentFrequency } from "@/lib/db/schema";
import { nextDocumentNumber, StockError } from "@/lib/inventory";
import { assertCreditLimit, lockedDue, orderMoneyColumns, docMoney } from "@/lib/payments";
import { nextOrderNumber } from "@/lib/order-number";
import { buildSchedule, MIN_INSTALLMENTS, MAX_INSTALLMENTS } from "@/lib/installment-labels";
import { todayIso } from "@/lib/format";
import { move } from "@/lib/samples";

type Actor = {id:string;fullName:string};
type Sample = typeof samples.$inferSelect;
type Terms = {routeId:string;frequency:InstallmentFrequency;count:number;firstDue:string;total:number};

async function priceLines(db:Database|Transaction,sample:Sample,lock=false) {
  const query = db.select().from(products).where(inArray(products.id,sample.lines.map(l=>l.productId))).orderBy(products.id);
  const rows = await (lock ? query.for("share") : query);
  const items = sample.lines.map(l=>{
    const p = rows.find(r=>r.id===l.productId);
    if (!p || p.unit!==l.unit || !p.isActive) throw new StockError("Check the product and unit for "+l.name);
    return {productId:p.id,sku:p.sku,productName:l.name,unit:l.unit,quantity:l.quantity,deliveredQuantity:l.quantity,
      unitPrice:p.sellingPrice,lineTotal:Math.round(l.quantity*p.sellingPrice*100)/100};
  });
  const total = Math.round(items.reduce((sum,l)=>sum+l.lineTotal,0)*100)/100;
  if (!(total>0)) throw new StockError("The package needs a positive selling price.");
  return {items,total};
}

export async function firstPackageOptions(id:string) {
  const db = await getDb();
  const [sample] = await db.select().from(samples).where(and(eq(samples.id,id),eq(samples.status,"issued"),isNull(samples.deletedAt)));
  if (!sample) throw new StockError("Sample no longer open.");
  const {total} = await priceLines(db,sample);
  const choices = await db.select({id:routes.id,code:routes.code,name:routes.name}).from(routes).orderBy(routes.name);
  const [customer] = await db.select({routeId:customers.routeId}).from(customers).where(eq(customers.id,sample.customerId));
  return {total,routes:choices,defaultRouteId:customer?.routeId ?? "",today:todayIso()};
}

export async function convertFirst(tx:Transaction,id:string,terms:Terms,actor:Actor) {
  const [s] = await tx.select().from(samples).where(and(eq(samples.id,id),isNull(samples.deletedAt))).for("update");
  if (!s || s.orderId || s.status!=="issued") throw new StockError("This sample is no longer open.");
  const today = todayIso();
  if (!Number.isInteger(terms.count) || terms.count<MIN_INSTALLMENTS || terms.count>MAX_INSTALLMENTS || terms.firstDue<today)
    throw new StockError("Check the installment count and first due date.");
  const [route] = await tx.select().from(routes).where(eq(routes.id,terms.routeId)).for("share");
  if (!route) throw new StockError("Select an existing route.");
  // This is an already delivered sample, so a scheduled visit is optional.
  const [visit] = await tx.select().from(routeVisits)
    .where(and(eq(routeVisits.routeId,route.id),eq(routeVisits.visitDate,today))).for("share");
  const vehicleId = visit?.vehicleId ?? route.vehicleId;
  const [team] = vehicleId
    ? await tx.select({id:teams.id}).from(teams).innerJoin(vehicles,eq(teams.vehicleId,vehicles.id))
      .where(and(eq(vehicles.id,vehicleId),eq(vehicles.isActive,true),eq(teams.isActive,true))).for("share")
    : route.teamId ? await tx.select({id:teams.id}).from(teams)
      .where(and(eq(teams.id,route.teamId),eq(teams.isActive,true))).for("share") : [];
  if (!team) throw new StockError(route.code+" has no active crew. Assign a vehicle with a crew in Routes first.");
  const [c] = await tx.select().from(customers).where(eq(customers.id,s.customerId)).for("update");
  if (!c?.isActive) throw new StockError("The customer is inactive.");
  const {items,total} = await priceLines(tx,s,true);
  if (terms.total!==total) throw new StockError("Prices changed. Reopen the form and check the total.");
  const schedule = buildSchedule(total,terms.count,terms.frequency,terms.firstDue);
  if (schedule.some(i=>i.amount<=0)) throw new StockError("Reduce the number of installments.");
  await assertCreditLimit(tx,c.id,total);
  const note = "First package from SMP-"+s.number+" / "+s.packageName+" / Route "+route.code+" "+route.name;
  const now = new Date();
  // The goods left the warehouse at issue. Only record the handover and its receivable here.
  const [order] = await tx.insert(orders).values({number:await nextOrderNumber(tx),customerId:c.id,
    status:"delivered",deliveryDate:today,deliveryAddress:s.customer.address || c.address || "",
    areaId:c.areaId,contactPhone:s.customer.phone,notes:note,subtotal:total,total,createdById:actor.id,
    createdByName:actor.fullName,confirmedAt:now}).returning();
  const lines = await tx.insert(orderItems).values(items.map(l=>({...l,orderId:order.id}))).returning();
  await tx.insert(orderStatusHistory).values({orderId:order.id,toStatus:"delivered",byId:actor.id,byName:actor.fullName,note});
  const [delivery] = await tx.insert(deliveries).values({number:await nextDocumentNumber(tx,"delivery"),orderId:order.id,
    teamId:team.id,vehicleId,status:"delivered",deliveryDate:today,assignedById:actor.id,assignedByName:actor.fullName,
    completedById:actor.id,completedByName:actor.fullName,completedAt:now,deliveredValue:total,note}).returning();
  await tx.insert(deliveryItems).values(lines.map(l=>({deliveryId:delivery.id,orderItemId:l.id,productId:l.productId,
    productName:l.productName,unit:l.unit,quantity:l.quantity,deliveredQuantity:l.quantity})));
  const [plan] = await tx.insert(plans).values({number:await nextDocumentNumber(tx,"installment"),customerId:c.id,
    orderId:order.id,planAmount:total,frequency:terms.frequency,notes:note,createdById:actor.id,createdByName:actor.fullName}).returning();
  await tx.insert(installmentPlanItems).values(schedule.map((item,i)=>({...item,seq:i+1,planId:plan.id})));
  await tx.insert(rewards).values({orderId:order.id,sampleId:s.id});
  const [updated] = await tx.update(samples).set({status:"first",orderId:order.id,saleId:null,planId:plan.id,
    completedAt:now,completedBy:actor.id,handler:actor.fullName}).where(eq(samples.id,s.id)).returning();
  return updated;
}

export async function customerRewards(ids:string[]) {
  if (!ids.length) return [];
  const db = await getDb();
  const rows = await db.select({id:samples.id,customerId:orders.customerId,orderId:orders.id,number:orders.number,
    name:samples.packageName,lines:samples.lines,plan:plans.number,releasedAt:rewards.releasedAt,...orderMoneyColumns()})
    .from(rewards).innerJoin(samples,eq(samples.id,rewards.sampleId)).innerJoin(orders,eq(orders.id,rewards.orderId))
    .leftJoin(plans,and(eq(plans.orderId,orders.id),eq(plans.status,"active")))
    .where(inArray(orders.customerId,ids)).orderBy(desc(orders.createdAt));
  return rows.map(row=>{
    const m=docMoney(row);
    return {...row,ready:!!row.plan && m.amount>m.returned && m.pending===0 && m.due<=0 && !row.releasedAt};
  });
}

export async function releaseReward(tx:Transaction,id:string,actor:Actor) {
  const [reward] = await tx.select().from(rewards).where(and(eq(rewards.sampleId,id),isNull(rewards.releasedAt))).for("update");
  if (!reward) throw new StockError("No pending free package for this order.");
  const [s] = await tx.select().from(samples).where(and(eq(samples.id,id),eq(samples.status,"first"),eq(samples.orderId,reward.orderId)));
  if (!s) throw new StockError("Order does not match the first package.");
  const [plan] = await tx.select().from(plans).where(and(eq(plans.orderId,reward.orderId),eq(plans.customerId,s.customerId),
    eq(plans.status,"active"))).for("share");
  if (!plan) throw new StockError("An active installment plan is required.");
  const money = await lockedDue(tx,{orderId:reward.orderId});
  if (money.customerId!==s.customerId || money.amount<=money.returned || money.pending>0 || money.due>0)
    throw new StockError("The installment plan must be fully paid before releasing the free package.");
  await move(tx,s,actor,-1,money.number);
  await tx.update(rewards).set({releasedAt:new Date(),releasedBy:actor.id}).where(eq(rewards.orderId,reward.orderId));
  return s;
}

export async function customerPackageStates(ids:string[]) {
  const db = await getDb();
  const [gifts,issued] = await Promise.all([
    customerRewards(ids),
    ids.length ? db.select({id:samples.id, customerId:samples.customerId, number:samples.number,
      name:samples.packageName, issuedAt:samples.issuedAt,orderNumber:orders.number,orderId:samples.orderId,status:samples.status,lines:samples.lines,
      deliveredAt:samples.deliveredAt,deliveredBy:samples.deliveredBy,receiverName:samples.receiverName}).from(samples).leftJoin(orders,eq(orders.id,samples.orderId))
      .where(and(inArray(samples.customerId,ids),isNull(samples.deletedAt))).orderBy(desc(samples.issuedAt)) : [],
  ]);
  return ids.map(customerId=>({
    customerId,
    gifts:gifts.filter(g=>g.customerId===customerId),
    issued:issued.filter(s=>s.customerId===customerId && s.status==="issued"),
    /** Every sample given to the customer, with its products and whether it was handed over. */
    samples:issued.filter(s=>s.customerId===customerId),
  }));
}
