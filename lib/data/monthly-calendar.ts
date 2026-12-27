import "server-only";
import { and,eq,gt,notInArray,sql } from "drizzle-orm";
import { getDb,schema } from "@/lib/db";
import { scheduledVisit } from "@/lib/route-labels";
import { scheduleDate } from "@/lib/order-month";
import { ORDER_STATUS } from "@/lib/order-labels";

export async function monthlyEvents(month:string){
  const db=await getDb();
  const rules = await db.select().from(schema.routeSchedules);
  const months = new Set([month, ...rules.filter(r => r.visitDate?.startsWith(month)).map(r => r.month.slice(0,7))]);
  const events = await Promise.all([...months].map(billingMonth => eventsForPlanMonth(billingMonth, rules)));
  return events.flat().filter(row => row.date.startsWith(month)).sort((a,b)=>a.date.localeCompare(b.date));
}

async function eventsForPlanMonth(month: string, rules: (typeof schema.routeSchedules.$inferSelect)[]) {
  const first=month+"-01";
  const db=await getDb();
  const {orders:o,customers:c,monthlyOrders:m,routes:r}=schema;
  const start=sql<string>`coalesce(${o.planStart},${o.deliveryDate})`;
  const skipped=sql`(select count(*) from monthly_orders s where s.parent_id=${o.id} and s.child_id is null and s.sample_id is null)`;
  const rows=await db.select({id:o.id,number:o.number,name:c.name,shop:c.businessName,phone:o.contactPhone,route:r.name,routeId:r.id,
    start,delivery:o.deliveryDate,status:o.status,month:m.month,child:m.childId,sample:m.sampleId})
    .from(o).innerJoin(c,eq(o.customerId,c.id)).leftJoin(r,sql`coalesce(${o.planRouteId},${c.routeId}) = ${r.id}`)
    .leftJoin(m,and(eq(m.parentId,o.id),eq(m.month,first)))
    .where(and(gt(o.peopleCount,1),notInArray(o.status,["cancelled","draft"]),
      sql`date_trunc('month',${start}) <= ${first}::date and date_trunc('month',${start}) + (${o.peopleCount} + ${skipped}) * interval '1 month' > ${first}::date`,
      sql`not exists(select 1 from monthly_orders child where child.child_id=${o.id})`));
  const [year,num]=month.split("-").map(Number);
  return rows.map(row=>{
    const [y,n]=row.start.split("-").map(Number);
    const routeRules = rules.filter(rule => rule.routeId === row.routeId);
    const originalMonth = routeRules.find(rule => rule.visitDate === row.delivery && rule.month >= row.start.slice(0,7)+"-01")?.month.slice(0,7)
      ?? row.delivery.slice(0,7);
    const date = originalMonth === month ? row.delivery :
      scheduledVisit(scheduleDate(row.start,12*(year-y)+num-n), routeRules, row.start);
    const status=row.month?(row.child?"Confirmed":row.sample?"Sample used":"Skipped"):originalMonth===month&&row.status!=="confirmed"?ORDER_STATUS[row.status].label:"Call customer";
    return {...row,date,status,billingMonth:month};
  }).sort((a,b)=>a.date.localeCompare(b.date));
}
