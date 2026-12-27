import "server-only";
import { and, eq, or, inArray, sql, desc, ne, isNotNull, isNull, lt } from "drizzle-orm";
import { getDb, schema, type Transaction } from "@/lib/db";
import { assignInTransaction } from "./assign-delivery";
import type { CurrentUser } from "./auth/dal";
import { routeRules } from "./route-schedule";
import { scheduledVisit } from "./route-labels";
import { scheduleDates, subOrderNumber } from "./order-month";
import { packageLocked, packageVersion } from "./inventory-packages";
import { releaseOrderLines, fillBackorders, reserveOrderLines, StockError } from "./inventory";
import { todayIso } from "./format";

export async function recordMonthlyCall(tx:Transaction,id:string,date:string,decision:"included"|"skip"|"sample",user:CurrentUser,selectedRoute?:string,choice?:Choice,vehicleId?:string,sampleId?:string,billingMonth?:string) {
  const {orders:o,monthlyOrders:m,orderItems:i,customers:c}=schema;
  const [root]=await tx.select().from(o).where(eq(o.id,id)).for("update");
  if (!root || ["cancelled","draft"].includes(root.status)) throw new StockError("Choose a confirmed original order.");
  const [parent]=await tx.select().from(m).where(eq(m.childId,id));
  if(parent) throw new StockError("Schedule from the original order.");
  if (root.peopleCount<2) throw new StockError("This order has no monthly schedule.");
  // The parent lock serializes suffix allocation and concurrent skips.
  const calls=await tx.select({child:m.childId,month:m.month,sample:m.sampleId}).from(m).where(eq(m.parentId,id));
  // A sample month counts as a month of the plan; only a skip adds a replacement month.
  const skipped=calls.filter(call=>!call.child && !call.sample).length;
  const shipped=calls.filter(call=>call.child).length;
  const [customer]=await tx.select({active:c.isActive,routeId:c.routeId}).from(c).where(eq(c.id,root.customerId)).for("share");
  const routeId=root.planRouteId ?? customer?.routeId ?? selectedRoute;
  const rules = await routeRules(tx, routeId ?? null);
  const slots = scheduleDates(root, skipped);
  const dates = slots.map(day => scheduledVisit(day, rules, root.planStart ?? root.deliveryDate));
  const firstIndex = slots.findIndex(slot => !calls.some(call => !call.child && !call.sample && call.month.startsWith(slot.slice(0,7))));
  const index = billingMonth ? slots.findIndex(slot => slot.slice(0,7) === billingMonth)
    : date === root.deliveryDate ? firstIndex
    : dates.includes(date) ? dates.indexOf(date) : slots.findIndex(slot => slot.slice(0,7) === date.slice(0,7));
  if(index<0 || (date<todayIso() && decision==="included")) throw new StockError("Choose an upcoming route date within the scheduled month.");
  const month=slots[index].slice(0,7)+"-01";
  const existing=calls.find(call=>call.month===month);
  if(existing) throw new StockError("This month has already been recorded.");
  const call={parentId:id,month,calledBy:user.fullName};
  const first = index === firstIndex;
  if (first ? !root.deliveryDate.startsWith(date.slice(0,7)) :
      (dates[index] !== date && (!month.startsWith(date.slice(0,7)) || scheduledVisit(date, rules) !== date)))
    throw new StockError("The route date changed. Refresh this order and use the new visit date.");
  if(first && root.status!=="confirmed") throw new StockError("The first shipment is already scheduled.");
  if(!first && (index===0 || root.status==="confirmed")) throw new StockError("Confirm the first delivery before later months.");
  if(!root.planStart) await tx.update(o).set({planStart:root.deliveryDate}).where(eq(o.id,id));
  if(decision==="sample"){
    if(first) throw new StockError("The first month is the original delivery. Use the sample as the first package from the Samples page instead.");
    await applySample(tx,root,sampleId,month,user);
    await tx.insert(m).values({...call,sampleId});
    return null;
  }
  if(decision==="skip"){
    if(first) {
      const next=dates[index+1];
      await tx.update(o).set({deliveryDate:next}).where(eq(o.id,id));
    }
    await tx.insert(m).values(call);
    return null;
  }
  if(root.planRouteId && selectedRoute && root.planRouteId!==selectedRoute) throw new StockError("Monthly orders must stay on the original route.");
  if(!customer?.active || !routeId) throw new StockError("Assign this active customer to a route first.");
  const visit=await monthlyVisit(tx,routeId,date,id,vehicleId);
  if(!root.planRouteId) await tx.update(o).set({planRouteId:routeId}).where(eq(o.id,id));
  if(first){
    if(choice) throw new StockError("Edit the original order before assigning its first package.");
    await assignInTransaction(tx,[id],visit.teamId,date,user);
    return {child:root,first:true};
  }
  const {lines,name}=await shipmentLines(tx,id,choice);
  const [child]=await tx.insert(o).values({
    number:subOrderNumber(root.number,shipped+1),customerId:root.customerId,peopleCount:1,planRouteId:routeId,shipmentPackage:name,
    deliveryDate:date,deliveryAddress:root.deliveryAddress,areaId:root.areaId,contactPhone:root.contactPhone,
    status:"confirmed",confirmedAt:new Date(),createdById:user.id,createdByName:user.fullName,
    notes:"Monthly delivery for "+root.number+" / Included in original order",
    subtotal:0,lineDiscountTotal:0,
    orderDiscount:0,total:0,
  }).returning();
  await tx.insert(i).values(lines.map(line=>({
    orderId:child.id,productId:line.productId,productName:line.productName,sku:line.sku,unit:line.unit,
    quantity:line.quantity,unitPrice:0,discount:0,lineTotal:0,
  })));
  const shortages=await reserveOrderLines(tx,child.id);
  await tx.insert(m).values({...call,childId:child.id});
  if(shortages.length) throw new StockError("Not enough stock for this month. Refill stock and confirm again.");
  await tx.insert(schema.orderStatusHistory).values({orderId:child.id,fromStatus:null,toStatus:"confirmed",byId:user.id,byName:user.fullName,note:child.notes});
  await assignInTransaction(tx,[child.id],visit.teamId,date,user);
  return {child,first:false};
}

// The customer keeps a sample they hold for this month: no goods go out (they left the warehouse when the
// sample was issued); the rep only collects the month's payment. The sample becomes "used".
async function applySample(tx:Transaction,root:typeof schema.orders.$inferSelect,sampleId:string|undefined,month:string,user:CurrentUser) {
  const {samples:s,installmentPlans:p}=schema;
  if(!sampleId) throw new StockError("Choose the sample the customer is using.");
  const [sample]=await tx.select().from(s).where(and(eq(s.id,sampleId),isNull(s.deletedAt))).for("update");
  if(!sample || sample.customerId!==root.customerId) throw new StockError("Choose a sample issued to this customer.");
  if(sample.status!=="issued") throw new StockError("SMP-"+sample.number+" is no longer with the customer. Refresh the order.");
  if(sample.orderId!==root.id) throw new StockError("Link this sample to this order on the Samples page first.");
  const [plan]=await tx.select({id:p.id}).from(p).where(and(eq(p.orderId,root.id),eq(p.status,"active")));
  await tx.update(s).set({status:"used",planId:sample.planId??plan?.id??null,completedAt:new Date(),
    completedBy:user.id,handler:user.fullName}).where(eq(s.id,sample.id));
  await tx.insert(schema.orderStatusHistory).values({orderId:root.id,fromStatus:root.status,toStatus:root.status,byId:user.id,byName:user.fullName,
    note:"Sample SMP-"+sample.number+" used for "+month.slice(0,7)+" — no delivery, collect payment only"});
}

/** Samples the customer holds that can stand in for a month of this order. */
export async function usableSamples(orderId:string,customerId:string) {
  const {samples:s}=schema;
  const db=await getDb();
  return db.select({id:s.id,number:s.number,name:s.packageName}).from(s)
    .where(and(eq(s.orderId,orderId),eq(s.customerId,customerId),eq(s.status,"issued"),isNull(s.deletedAt)))
    .orderBy(desc(s.issuedAt));
}

// A monthly shipment must remain tied to the customer and package agreed on the call.
export async function checkMonthlyEdit(tx:Transaction,id:string,changedCustomer:boolean) {
  const m=schema.monthlyOrders;
  const [link]=await tx.select().from(m).where(changedCustomer?or(eq(m.parentId,id),eq(m.childId,id)):eq(m.childId,id));
  if(link) throw new StockError("Monthly deliveries must keep the original customer and package.");
}

type Choice={id:string;version:string};

async function shipmentLines(tx:Transaction,parentId:string,choice?:Choice) {
  const {inventoryPackages:pkg,products:p,orderItems:i}=schema;
  if(choice){
    const [pack]=await tx.select().from(pkg).where(and(eq(pkg.id,choice.id),eq(packageVersion,choice.version),
      sql`not ${packageLocked}`)).for("share");
    if(!pack?.lines.length) throw new StockError("Package changed or unavailable. Refresh the order.");
    const products=await tx.select().from(p).where(inArray(p.id,pack.lines.map(l=>l.productId))).for("share");
    const lines=pack.lines.map(l=>{
      const product=products.find(row=>row.id===l.productId);
      if(!product?.isActive || product.unit!==l.unit || !(l.quantity>0)) throw new StockError("Check the selected package products and units.");
      return {productId:product.id,productName:product.name,sku:product.sku,unit:l.unit,quantity:l.quantity};
    });
    return {lines,name:pack.name};
  }
  const rows=await tx.select({line:i,active:p.isActive}).from(i).innerJoin(p,eq(i.productId,p.id)).where(eq(i.orderId,parentId));
  if(!rows.length || rows.some(l=>!l.active)) throw new StockError("Check the original order for missing or inactive products.");
  return {name:null,lines:rows.map(({line:l})=>({productId:l.productId,productName:l.productName,sku:l.sku,unit:l.unit,quantity:l.quantity}))};
}

export async function replaceShipment(tx:Transaction,parentId:string,childId:string,user:CurrentUser,choice?:Choice) {
  const {orders:o,monthlyOrders:m,deliveries:d,deliveryItems:di,orderItems:i}=schema;
  const [link]=await tx.select().from(m).where(and(eq(m.parentId,parentId),eq(m.childId,childId)));
  if(!link) throw new StockError("Select a monthly shipment.");
  const [trip]=await tx.select().from(d).where(and(eq(d.orderId,childId),eq(d.status,"assigned"))).for("update");
  const [child]=await tx.select().from(o).where(eq(o.id,childId)).for("update");
  if(!trip || trip.onVehicle || trip.dispatchedAt || child.status!=="assigned" || child.total!==0)
    throw new StockError("Only an unloaded, assigned monthly shipment can be changed.");
  const {lines,name}=await shipmentLines(tx,parentId,choice);
  const freed=await releaseOrderLines(tx,childId);
  await tx.delete(di).where(eq(di.deliveryId,trip.id));
  await tx.delete(i).where(eq(i.orderId,childId));
  const items=await tx.insert(i).values(lines.map(l=>({...l,orderId:childId,unitPrice:0,lineTotal:0}))).returning();
  await tx.insert(di).values(items.map(l=>({deliveryId:trip.id,orderItemId:l.id,productId:l.productId,
    productName:l.productName,unit:l.unit,quantity:l.quantity})));
  if((await reserveOrderLines(tx,childId)).length) throw new StockError("Not enough stock. The previous package is unchanged.");
  await tx.update(o).set({shipmentPackage:name,updatedAt:new Date()}).where(eq(o.id,childId));
  await fillBackorders(tx,freed,user);
  await tx.insert(schema.orderStatusHistory).values({orderId:childId,fromStatus:"assigned",toStatus:"assigned",byId:user.id,byName:user.fullName,note:"Package changed to "+(name??"original package")});
  return {child,first:false};
}

// Reserving a visit and assigning the delivery share one transaction. Never
// take a vehicle away from another route or replace an existing booking.
async function monthlyVisit(tx:Transaction,routeId:string,date:string,orderId:string,requested?:string) {
  const {routes:r,routeVisits:v,teams:t,vehicles:vehicles,deliveries:d}=schema;
  const [route]=await tx.select().from(r).where(eq(r.id,routeId)).for("update");
  if(!route) throw new StockError("This route is no longer available.");
  const key=and(eq(v.routeId,routeId),eq(v.visitDate,date));
  const [existing]=await tx.select().from(v).where(key).for("update");
  let vehicleId=existing?.vehicleId ?? requested;
  if(!vehicleId){
    const [original]=await tx.select({vehicle:d.vehicleId}).from(d)
      .where(and(eq(d.orderId,orderId),ne(d.status,"cancelled"),isNotNull(d.vehicleId)))
      .orderBy(desc(d.assignedAt)).limit(1);
    const [previous]=await tx.select({vehicle:v.vehicleId}).from(v)
      .where(and(eq(v.routeId,routeId),lt(v.visitDate,date),isNotNull(v.vehicleId)))
      .orderBy(desc(v.visitDate)).limit(1);
    vehicleId=original?.vehicle ?? route.vehicleId ?? previous?.vehicle ?? undefined;
  }
  if(!vehicleId) throw new StockError("Select a vehicle with an active crew for this visit.");
  const [crew]=await tx.select({teamId:t.id}).from(t).innerJoin(vehicles,eq(t.vehicleId,vehicles.id))
    .where(and(eq(t.vehicleId,vehicleId),eq(t.isActive,true),eq(vehicles.isActive,true),
      ne(vehicles.status,"maintenance"))).for("share");
  if(!crew) throw new StockError("This vehicle needs an active crew and must be available for delivery.");
  if(!existing?.vehicleId){
    const [busy]=await tx.select().from(v).where(and(eq(v.vehicleId,vehicleId),eq(v.visitDate,date)));
    if(busy) throw new StockError("Vehicle already booked on another route for this date. Choose another vehicle.");
    if(existing) await tx.update(v).set({vehicleId}).where(key);
    else {
      const inserted=await tx.insert(v).values({routeId,visitDate:date,vehicleId}).onConflictDoNothing().returning();
      if(!inserted.length) throw new StockError("The vehicle booking changed. Refresh and try again.");
    }
  }
  return crew;
}
