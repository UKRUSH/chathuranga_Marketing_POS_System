import "server-only";
import { and, notExists, ne, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb, type Transaction } from "@/lib/db";
import { areas, customers as c, routes, inventoryPackages as p, products, monthlyOrders, samples, installmentPlans as plans, sales, orders } from "@/lib/db/schema";
import { orderBalance } from "./order-amounts";
import { docMoney, lockedDue, saleMoneyColumns, orderMoneyColumns } from "@/lib/payments";
import { likePattern } from "@/lib/data/search";
import { customerSearch } from "@/lib/data/customers";
import { postMovement, StockError } from "@/lib/inventory";
import { packageLocked, packageVersion } from "@/lib/inventory-packages";

type Actor = { id: string; fullName: string };

const customerFields = {
  id:c.id, code:c.code, name:c.name, shop:c.businessName, phone:c.phone, phone2:c.phone2, nic:c.nic,
  address:c.address, area:areas.name, route:routes.name, routeCode:routes.code, stop:c.routeStop, type:c.type,
};

export async function sampleCustomers(query:string) {
  const db = await getDb();
  return db.select(customerFields).from(c).leftJoin(areas,eq(c.areaId,areas.id)).leftJoin(routes,eq(c.routeId,routes.id))
    .where(and(eq(c.isActive,true),customerSearch(query))).orderBy(c.name).limit(12);
}

export async function move(tx:Transaction, sample:typeof samples.$inferSelect, actor:Actor, direction:1|-1, rewardOrder?:string) {
  const lines = [...sample.lines].sort((a,b)=>a.productId.localeCompare(b.productId));
  if (!lines.length || new Set(lines.map(l=>l.productId)).size!==lines.length) throw new StockError("Check the package contents.");
  for (const line of lines) {
    const [product] = await tx.select({unit:products.unit,active:products.isActive}).from(products)
      .where(eq(products.id,line.productId)).for("share");
    if (!product || product.unit!==line.unit || (direction<0 && !product.active) ||
      !Number.isFinite(line.quantity) || line.quantity<=0) throw new StockError("Check product and unit for "+line.name);
    await postMovement(tx,{productId:line.productId,quantity:direction*line.quantity,
      type:direction<0?"transfer_out":"transfer_in",actor,
      reference:rewardOrder ? {type:"order",id:sample.orderId!,number:rewardOrder} : {type:"sample",id:sample.id,number:"SMP-"+sample.number},
      note:rewardOrder ? "Free package / "+sample.packageName : (direction<0?"Sample issued / ":"Sample returned / ")+sample.packageName+" / "+sample.customer.code});
  }
}

async function samplePackage(tx:Transaction, packageId:string,version:string) {
  const [pkg] = await tx.select().from(p)
    .where(and(eq(p.id,packageId),eq(packageVersion,version),sql`not ${packageLocked}`)).for("share");
  if (!pkg) throw new StockError("Package changed or unavailable. Refresh and check the products.");
  return pkg;
}

async function customerSnapshot(tx:Transaction,customerId:string) {
  const [customer] = await tx.select(customerFields).from(c).leftJoin(areas,eq(c.areaId,areas.id)).leftJoin(routes,eq(c.routeId,routes.id))
    .where(and(eq(c.id,customerId),eq(c.isActive,true))).for("share",{of:c});
  if (!customer) throw new StockError("Choose an active registered customer.");
  return customer;
}

type Doc = {saleId:string|null;orderId:string|null};
type Resolution = "free"|"returned"|"link";

async function getPlan(tx:Transaction,customerId:string,id:string) {
  const [plan] = await tx.select().from(plans).where(and(eq(plans.id,id),eq(plans.customerId,customerId),
    eq(plans.status,"active"))).for("share");
  if (!plan) throw new StockError("Choose an active installment plan belonging to this customer.");
  return plan;
}

export async function sampleOrders(filter:{customerId:string}|{ids:string[]}) {
  if ("ids" in filter && !filter.ids.length) return [];
  const db = await getDb();
  const rows = await db.select({id:orders.id,number:orders.number,status:orders.status,total:orders.total,
    ...orderMoneyColumns()}).from(orders).where("ids" in filter ? inArray(orders.id,filter.ids) :
      and(eq(orders.customerId,filter.customerId),ne(orders.status,"cancelled"),
        notExists(db.select({id:monthlyOrders.childId}).from(monthlyOrders).where(eq(monthlyOrders.childId,orders.id))),
        notExists(db.select({id:samples.id}).from(samples).where(and(eq(samples.orderId,orders.id),isNull(samples.deletedAt))))))
    .orderBy(desc(orders.createdAt));
  return rows.map(row=>{
    const m=docMoney(row);
    const remaining=orderBalance(row.total,m.returned,m.paid);
    return {id:row.id,number:row.number,total:row.total,remaining,
      settled:remaining===0 && m.pending===0 && ["delivered","partially_delivered","closed"].includes(row.status)};
  });
}

async function availableOrder(tx:Transaction,customerId:string,orderId:string) {
  const [order]=await tx.select().from(orders).where(eq(orders.id,orderId)).for("update");
  if (!order || order.customerId!==customerId || order.status==="cancelled")
    throw new StockError("Choose a valid order for this customer.");
  const [shipment]=await tx.select().from(monthlyOrders).where(eq(monthlyOrders.childId,orderId));
  if(shipment) throw new StockError("Select the original monthly order for this sample.");
  const [used]=await tx.select({id:samples.id}).from(samples).where(and(eq(samples.orderId,orderId),isNull(samples.deletedAt)));
  if (used) throw new StockError("This order already has a sample.");
  const [plan]=await tx.select({id:plans.id}).from(plans).where(and(eq(plans.orderId,orderId),eq(plans.status,"active")));
  return {orderId,planId:plan?.id};
}

export async function assignSampleOrder(tx:Transaction,id:string,orderId:string) {
  const [sample]=await tx.select().from(samples).where(and(eq(samples.id,id),isNull(samples.deletedAt))).for("update");
  if (!sample || sample.orderId || sample.saleId || sample.status==="first") throw new StockError("Sample unavailable or already assigned.");
  const link=await availableOrder(tx,sample.customerId,orderId);
  const [row]=await tx.update(samples).set(link).where(eq(samples.id,id)).returning();
  return row;
}

export async function issueSample(tx:Transaction, input:{
  id:string; customerId:string; packageId:string; version:string; orderId?:string; planId?:string;
},actor:Actor) {
  const customer = await customerSnapshot(tx,input.customerId);
  const pkg = await samplePackage(tx,input.packageId,input.version);
  const link=input.orderId ? await availableOrder(tx,customer.id,input.orderId) : null;
  const plan = !link && input.planId ? await getPlan(tx,customer.id,input.planId) : null;
  const [sample] = await tx.insert(samples).values({
    id:input.id,customer,customerId:customer.id,packageId:pkg.id,packageName:"PKG-"+pkg.number+" / "+pkg.name,
    lines:pkg.lines,planId:link?.planId ?? plan?.id,orderId:link?.orderId ?? plan?.orderId,saleId:plan?.saleId,issuedBy:actor.id,issuer:actor.fullName,
  }).onConflictDoNothing().returning();
  if (!sample) throw new StockError("This issue was already submitted.");
  await move(tx,sample,actor,-1);
  return sample;
}

async function checkBill(tx:Transaction,customerId:string,doc:Doc) {
  const [bill] = doc.saleId
    ? await tx.select({customerId:sales.customerId,status:sales.status}).from(sales).where(eq(sales.id,doc.saleId)).for("update")
    : await tx.select({customerId:orders.customerId,status:orders.status}).from(orders).where(eq(orders.id,doc.orderId!)).for("update");
  if (!bill || bill.customerId!==customerId || !["completed","delivered","partially_delivered","closed"].includes(bill.status))
    throw new StockError("Choose a valid bill belonging to this customer.");
  const money = await lockedDue(tx,doc);
  if (money.amount<=0 || money.returned>=money.amount) throw new StockError("This bill has no goods billed.");
  return money;
}

// Deletion is not a return. Preserve the original stock movements and issue ID.
export async function deleteSample(tx:Transaction,id:string,status:"issued"|"returned"|"free") {
  const [sample]=await tx.select().from(samples).where(and(eq(samples.id,id),eq(samples.status,status),isNull(samples.deletedAt))).for("update");
  if (!sample) throw new StockError("Sample already deleted or changed.");
  if (!sample.orderId) throw new StockError("Assign an order before deleting this sample.");
  const [order]=await tx.select().from(orders).where(eq(orders.id,sample.orderId)).for("update");
  if (!order || order.customerId!==sample.customerId || !["delivered","partially_delivered","closed"].includes(order.status))
    throw new StockError("The linked order must be delivered and settled.");
  const m=await lockedDue(tx,{orderId:order.id});
  if (m.pending || orderBalance(order.total,m.returned,m.paid)>0)
    throw new StockError("The remaining balance must be zero with no pending payments.");
  const [row] = await tx.update(samples).set({deletedAt:new Date()})
    .where(and(eq(samples.id,id),eq(samples.status,status),isNull(samples.deletedAt))).returning();
  if (!row) throw new StockError("Sample already deleted or changed. Refresh the list.");
  return row;
}

export async function resolveSample(tx:Transaction,id:string,action:Resolution,actor:Actor,choice?:string) {
  const [sample] = await tx.select().from(samples).where(and(eq(samples.id,id),isNull(samples.deletedAt))).for("update");
  if (!sample || sample.status!=="issued") throw new StockError("This sample is no longer open. Refresh the list.");
  let doc:Doc = {orderId:sample.orderId,saleId:sample.saleId};
  let planId = sample.planId;
  if (action==="returned") {
    await move(tx,sample,actor,1);
  } else if (action==="link") {
    if (!choice || planId || sample.orderId) throw new StockError("Select a plan for an unlinked sample.");
    const plan = await getPlan(tx,sample.customerId,choice);
    planId = plan.id;
    doc = {orderId:plan.orderId,saleId:plan.saleId};
  } else if (action==="free") {
    if (!planId) throw new StockError("Link the relevant installment plan before free release.");
    const plan = await getPlan(tx,sample.customerId,planId);
    doc = {orderId:plan.orderId,saleId:plan.saleId};
    const money = await checkBill(tx,sample.customerId,doc);
    if (money.pending>0 || money.due>0)
      throw new StockError("The linked installment plan must have zero outstanding and no unverified payments.");
  } else throw new StockError("Invalid sample action.");
  const [updated] = await tx.update(samples).set({
    ...doc,planId,...(action==="link"?{}:{status:action,completedAt:new Date(),completedBy:actor.id,handler:actor.fullName}),
  }).where(eq(samples.id,id)).returning();
  return updated;
}

export async function sampleDocuments(customerIds:string[]) {
  if (!customerIds.length) return [];
  const db = await getDb();
  const [invoices,delivered,active] = await Promise.all([
    db.select({id:sales.id,number:sales.number,customerId:sales.customerId,...saleMoneyColumns()})
      .from(sales).where(and(inArray(sales.customerId,customerIds),eq(sales.status,"completed"))).orderBy(desc(sales.createdAt)),
    db.select({id:orders.id,number:orders.number,customerId:orders.customerId,...orderMoneyColumns()})
      .from(orders).where(and(inArray(orders.customerId,customerIds),inArray(orders.status,["delivered","partially_delivered","closed"]))).orderBy(desc(orders.createdAt)),
    db.select().from(plans).where(and(inArray(plans.customerId,customerIds),eq(plans.status,"active"))),
  ]);
  const byDoc = new Map(active.map(p=>[p.saleId?"sale:"+p.saleId:"order:"+p.orderId,p]));
  return [...invoices.map(i=>({...i,key:"sale:"+i.id})),...delivered.map(i=>({...i,key:"order:"+i.id}))]
    .filter(b=>b.amount>b.returned).map(b=>{
      const plan = byDoc.get(b.key);
      const money = docMoney(b);
      return {key:b.key,number:b.number,customerId:b.customerId,planId:plan?.id,plan:plan?.number,
        outstanding:Math.round((Math.max(0,money.due)+money.pending)*100)/100};
    });
}

type SampleFilters = {q?:string;id?:string;status?:string;from?:string;to?:string;route?:string;vehicleId?:string;delivered?:string};

function sampleWhere({id,q,status,from,to,route,vehicleId,delivered}:SampleFilters,page?:number,includeFirst=false) {
  const pattern = q ? likePattern(q) : "";
  return and(
    isNull(samples.deletedAt),
    page && !id && !includeFirst ? sql`${samples.status} <> 'first'` : undefined,
    id ? eq(samples.id,id):undefined,
    delivered==="yes" ? sql`${samples.deliveredAt} is not null` : delivered==="no" ? sql`${samples.deliveredAt} is null and ${samples.status} <> 'returned'` : undefined,
    // A crew's samples: issued on a day their vehicle ran the sample's route (as on the load sheet).
    vehicleId ? sql`exists (select 1 from route_visits vv join routes vr on vr.id = vv.route_id
      left join customers vc on vc.id = ${samples.customerId}
      where vv.vehicle_id = ${vehicleId} and vv.visit_date = (${samples.issuedAt} at time zone 'Asia/Colombo')::date
        and (vc.route_id = vv.route_id or ${samples.customer}->>'routeCode' = vr.code))` : undefined,
    // Samples given to the route's customers (or issued on it, by the route saved with the sample).
    route ? sql`(exists (select 1 from customers rc where rc.id = ${samples.customerId} and rc.route_id = ${route})
      or ${samples.customer}->>'routeCode' = (select rr.code from routes rr where rr.id = ${route}))` : undefined,
    status ? eq(samples.status,status as typeof samples.$inferSelect.status):undefined,
    q ? sql`concat_ws(' ', 'SMP-' || ${samples.number}, ${samples.packageName}, ${samples.customer}->>'name',
      ${samples.customer}->>'shop',${samples.customer}->>'code',${samples.customer}->>'phone',${samples.customer}->>'route',
      ${plans.number},${sales.number},${orders.number}) ilike ${pattern}`:undefined,
    from ? sql`${samples.issuedAt} >= (${from}::date::timestamp at time zone 'Asia/Colombo')`:undefined,
    to ? sql`${samples.issuedAt} < ((${to}::date+1)::timestamp at time zone 'Asia/Colombo')`:undefined,
  );
}

/** How many listed samples are in each status, under the same search and dates (status ignored). */
export async function sampleStatusCounts(filters:SampleFilters,includeFirst=false) {
  const db = await getDb();
  const rows = await db.select({status:samples.status,n:sql<number>`count(*)`.mapWith(Number)})
    .from(samples).leftJoin(plans,eq(plans.id,samples.planId)).leftJoin(sales,eq(sales.id,samples.saleId))
    .leftJoin(orders,eq(orders.id,samples.orderId)).where(sampleWhere({...filters,status:undefined,id:undefined},1,includeFirst))
    .groupBy(samples.status);
  return Object.fromEntries(rows.map(r=>[r.status,r.n])) as Partial<Record<typeof samples.$inferSelect.status,number>>;
}

export async function listSamples(filters:SampleFilters,page?:number,opts:{includeFirst?:boolean;size?:number}={}) {
  const db = await getDb();
  const where = sampleWhere(filters,page,opts.includeFirst);
  const query = db.select({sample:samples,plan:plans.number,bill:sql<string|null>`coalesce(${sales.number},${orders.number})`,
    usedMonth:sql<string|null>`to_char(${monthlyOrders.month},'YYYY-MM-DD')`,
    freeOrder:sql<string|null>`(select x.number from orders x where x.id = ${samples.freeOrderId})`,
    // The linked order's delivery still on its way (assigned / out for delivery), if any.
    openDelivery:sql<string|null>`(select d.id from deliveries d where d.order_id = ${samples.orderId} and d.status in ('assigned','out_for_delivery') order by d.assigned_at desc limit 1)`,
    orderStatus:orders.status,
    completedName:samples.handler})
    .from(samples).leftJoin(plans,eq(plans.id,samples.planId)).leftJoin(sales,eq(sales.id,samples.saleId))
    .leftJoin(monthlyOrders,eq(monthlyOrders.sampleId,samples.id))
    .leftJoin(orders,eq(orders.id,samples.orderId)).where(where).orderBy(desc(samples.number));
  const size = opts.size ?? 20;
  return page ? query.limit(size+1).offset((page-1)*size) : query;
}

/** The crew handed the sample to the customer. */
export async function markSampleDelivered(tx:Transaction,id:string,receiver:string,actor:Actor) {
  const [sample] = await tx.select().from(samples).where(and(eq(samples.id,id),isNull(samples.deletedAt))).for("update");
  if (!sample) throw new StockError("This sample no longer exists.");
  if (sample.deliveredAt) throw new StockError("SMP-"+sample.number+" is already marked delivered.");
  if (sample.status==="returned") throw new StockError("SMP-"+sample.number+" was returned.");
  const [row] = await tx.update(samples).set({deliveredAt:new Date(),deliveredBy:actor.fullName,receiverName:receiver})
    .where(eq(samples.id,id)).returning();
  return row;
}

/** The office takes back a "delivered" recorded by mistake. */
export async function undoSampleDelivered(tx:Transaction,id:string) {
  const [row] = await tx.update(samples).set({deliveredAt:null,deliveredBy:null,receiverName:null})
    .where(and(eq(samples.id,id),isNull(samples.deletedAt),sql`${samples.deliveredAt} is not null`)).returning();
  if (!row) throw new StockError("This sample is not marked delivered.");
  return row;
}
