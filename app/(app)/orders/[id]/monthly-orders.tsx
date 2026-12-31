import Link from "next/link";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { can } from "@/lib/auth/permissions";
import type { CurrentUser } from "@/lib/auth/dal";
import { scopeFor } from "@/lib/data/orders";
import { routeAssignOptions } from "@/lib/data/routes";
import { formatMoney, formatDate, formatDateTime, todayIso } from "@/lib/format";
import { scheduleDates, subOrderNumber } from "@/lib/order-month";
import { ORDER_STATUS } from "@/lib/order-labels";
import { DELIVERY_STATUS } from "@/lib/delivery-labels";
import { Badge } from "@/components/ui/badge";
import { orderPackageOptions } from "@/lib/inventory-packages";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { MonthlyCall } from "./monthly-call";
import { usableSamples } from "@/lib/monthly-orders";
import { planMonths } from "@/lib/data/plan-months";

export async function MonthlyOrders({order,user}:{order:typeof schema.orders.$inferSelect;user:CurrentUser}) {
  const db=await getDb();
  const {monthlyOrders:m,orders:o,deliveries:d}=schema;
  const [parent]=await db.select({id:o.id,number:o.number}).from(m).innerJoin(o,eq(o.id,m.parentId))
    .where(and(eq(m.childId,order.id),scopeFor(user)));
  if(parent) return <Card><CardContent>Monthly delivery for <Link className="font-semibold text-primary"
    href={"/orders/"+parent.id+"#monthly"}>{parent.number} / View monthly history</Link></CardContent></Card>;
  if(order.peopleCount<2 || order.status==="draft" || order.status==="cancelled") return null;
  const manage=can(user.role,"delivery.manage");
  const sm=schema.samples;
  const calls=await db.select({month:m.month,calledBy:m.calledBy,calledAt:m.calledAt,childId:m.childId,
    sampleId:m.sampleId,sampleNumber:sm.number,sampleName:sm.packageName,
    id:o.id,shipmentPackage:o.shipmentPackage,number:o.number,status:o.status,date:o.deliveryDate}).from(m).leftJoin(o,and(eq(o.id,m.childId),scopeFor(user)))
    .leftJoin(sm,eq(sm.id,m.sampleId))
    .where(eq(m.parentId,order.id)).orderBy(asc(m.calledAt),asc(m.childId));
  const [customer]=await db.select({routeId:schema.customers.routeId}).from(schema.customers).where(eq(schema.customers.id,order.customerId));
  const route=order.planRouteId??customer.routeId;
  const choices=manage?await routeAssignOptions(todayIso(),Infinity):[];
  const fixed=choices.find(r=>r.id===route);
  const options=fixed?[fixed]:route?[]:choices;
  const ids=[order.id,...calls.flatMap(r=>r.id?[r.id]:[])];
  const {vehicles:v,teams:t}=schema;
  const vehicles=manage?await db.select({id:v.id,name:v.registrationNo,team:t.name}).from(v)
    .innerJoin(t,eq(t.vehicleId,v.id)).where(and(eq(v.isActive,true),eq(t.isActive,true),ne(v.status,"maintenance")))
    .orderBy(asc(v.registrationNo)):[];
  const [trips,items,packs,samples,plan]=await Promise.all([
    db.select({orderId:d.orderId,date:d.deliveryDate,sent:d.dispatchedAt,done:d.completedAt,status:d.status,
      vehicle:d.vehicleId,loaded:d.onVehicle,id:d.id,paid:d.collectedAmount,remaining:d.planRemaining})
      .from(d).where(inArray(d.orderId,ids)).orderBy(asc(d.assignedAt)),
    db.select({orderId:schema.orderItems.orderId,name:schema.orderItems.productName,unit:schema.orderItems.unit,
      quantity:schema.orderItems.quantity}).from(schema.orderItems).where(inArray(schema.orderItems.orderId,ids)),
    manage?orderPackageOptions():[],
    manage?usableSamples(order.id,order.customerId):[],
    planMonths(order.id),
  ]);
  // What the customer paid for each month (door collections and payments added for that month).
  const monthPaid=(month:string)=>plan?.rows.find(r=>r.month===month);
  const paidCell=(month:string,skip=false)=>{
    const r=monthPaid(month);
    if(!r || skip || (r.paid===0 && r.pending===0)) return <span className="text-subtle">{r && !skip?"Not paid":"-"}</span>;
    return <><strong className={r.paid+r.pending+0.005>=r.expected?"text-success":undefined}>{formatMoney(r.paid)}</strong>
      {r.pending>0 && <div className="text-xs text-subtle">+ {formatMoney(r.pending)} to verify</div>}
      <div className="text-xs text-subtle">of {formatMoney(r.expected)}</div></>;
  };
  const showSamples=can(user.role,"samples.manage");
  const collect=can(user.role,"payments.manage")?"/payments/new?customer="+order.customerId+"&order="+order.id:null;
  const originalVehicle=trips.findLast(trip=>trip.orderId===order.id && trip.status!=="cancelled")?.vehicle;
  const contents=(lines:{name:string;quantity:number;unit:string}[])=>lines.map(l=>l.name+" x "+l.quantity+" "+l.unit).join(", ");
  const packages=[{key:"",name:"Original package",contents:contents(items.filter(l=>l.orderId===order.id))},
    ...packs.map(p=>({key:p.id+":"+p.version,name:p.name,contents:contents(p.lines)}))];
  const delivered=trips.filter(t=>t.status==="delivered").length;
  const skipped=calls.filter(c=>!c.childId && !c.sampleId).length;
  const sampleMonths=calls.filter(c=>c.sampleId).length;
  const children=calls.filter(c=>c.childId);
  const dates=plan?.rows.map(row => row.date) ?? scheduleDates(order,skipped);
  // Months are assigned one at a time, in order: only the first month still waiting for its
  // call shows "Assign". The next month's button appears once this one is assigned.
  const isWaiting=(index:number)=>{
    const month=plan?.rows[index].month ?? dates[index].slice(0,7);
    if(calls.some(c=>c.month.startsWith(month))) return false;
    const original=(plan?.rows[index].seq ?? index + 1)===1;
    return !original || order.status==="confirmed";
  };
  const nextIndex=dates.findIndex((_,index)=>isWaiting(index));
  const nextSeq=nextIndex<0?null:(plan?.rows[nextIndex].seq ?? nextIndex + 1);

  return <Card id="monthly" className="overflow-hidden">
    <CardHeader>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>Monthly deliveries and sub-orders</CardTitle>
        <a className="font-semibold text-primary" href={"tel:"+order.contactPhone}>Call {order.contactPhone}</a>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        {route?<Link href={"/routes/"+route} className="font-semibold text-primary">{fixed?fixed.code+" / "+fixed.name:"Route calendar"}</Link>:"Choose a route on first assignment"}
        <span>{delivered} of {order.peopleCount} delivered</span><span>{skipped} skipped</span>{sampleMonths>0 && <span>{sampleMonths} on sample</span>}<span>Ends {formatDate(dates[dates.length-1])}</span>
        <span>Plan total <strong>{formatMoney(order.total)}</strong></span>
        {plan && <span>Paid <strong>{formatMoney(plan.paid)}</strong>{plan.pending>0 && <> (+{formatMoney(plan.pending)} to verify)</>}</span>}
        {plan && <span>Remaining <strong className={plan.remaining>0?"text-destructive":"text-success"}>{formatMoney(plan.remaining)}</strong></span>}
        {manage && <Link className="text-primary" href="/orders/calendar">Calendar</Link>}
      </div>
    </CardHeader>
    <Table>
      <THead><TR><TH>Month</TH><TH>Package</TH><TH>Delivery</TH><TH>Status</TH><TH>Payment</TH><TH className="text-right">Action</TH></TR></THead>
      <TBody>{dates.map((date,index)=>{
        const month=plan?.rows[index].month ?? date.slice(0,7);
        const sequence=plan?.rows[index].seq ?? index + 1;
        const call=calls.find(c=>c.month.startsWith(month));
        const original=!call && sequence===1;
        const displayNumber=call?.id && !call.number?.startsWith(order.number+"-")
          ? subOrderNumber(order.number,children.indexOf(call)+1) : call?.number;
        const row=original?order:call;
        const attempts=trips.filter(t=>t.orderId===row?.id && t.status!=="cancelled");
        const waiting=!call && (!original || order.status==="confirmed");
        // A later month waits until the months before it are assigned.
        const later=waiting && index!==nextIndex;
        const canCall=waiting && !later && manage && (original || order.status!=="confirmed");
        const sampleUsed=!!call?.sampleId;
        const skipped=!!call&&!call.childId&&!sampleUsed;
        const name=row?.shipmentPackage??"Original package";
        const products=contents(items.filter(l=>l.orderId===(row?.id??order.id)));
        const routes=options.map(r=>({id:r.id,name:r.code+" / "+r.name,booked:r.days.some(d=>d.vehicleId && d.date===date)}));
        if(sampleUsed && call) return <TR id={"month-"+month} key={month}>
          <TD className="whitespace-nowrap"><strong>{formatDate(date)}</strong><div className="text-xs text-subtle">Month {sequence} / {order.peopleCount} · sample</div></TD>
          <TD><span className="font-medium">Sample used</span>
            <div className="text-xs">{showSamples?<Link className="font-semibold text-primary" href={"/samples?id="+call.sampleId}>SMP-{call.sampleNumber}</Link>:<strong>SMP-{call.sampleNumber}</strong>}
              {call.sampleName && <span className="block max-w-56 text-subtle">{call.sampleName}</span>}</div></TD>
          <TD className="whitespace-nowrap">No delivery<div className="text-xs text-subtle">Collect payment only</div></TD>
          <TD><Badge variant="success">Sample used</Badge>
            <div className="mt-1 text-xs text-subtle" title={call.calledBy}>{formatDateTime(call.calledAt)}</div></TD>
          <TD className="whitespace-nowrap">{paidCell(month)}
            {collect && <Link className="block text-xs font-semibold text-primary" href={collect}>Record payment</Link>}</TD>
          <TD className="text-right">-</TD>
        </TR>;
        return (attempts.length?attempts:[null]).map((trip,i)=>{
          const completed=trip && ["delivered","partially_delivered"].includes(trip.status);
          const change=manage && !!call?.id && trip?.status==="assigned" && !trip.loaded && !trip.sent;
          const status=trip?DELIVERY_STATUS[trip.status]:row?.status?ORDER_STATUS[row.status]:null;
          return <TR id={i===0?"month-"+month:undefined} key={month+i}>
            <TD className="whitespace-nowrap"><strong>{formatDate(date)}</strong><div className="text-xs text-subtle">{skipped?"Skipped":"Month "+sequence+" / "+order.peopleCount}</div></TD>
            <TD>{skipped?"-":<details className="max-w-56"><summary className="cursor-pointer font-medium">{name}</summary>
              <div className="mt-1 text-xs text-subtle">{products}</div></details>}
              {row?.id && <Link href={"/orders/"+row.id} className="block whitespace-nowrap text-xs font-semibold text-primary">
                {original?"Main order": "Sub-order"} / {original?order.number:displayNumber}
                {!original && displayNumber!==row.number && <span className="block font-normal text-subtle">Original ID {row.number}</span>}
              </Link>}</TD>
            <TD className="whitespace-nowrap">{trip?<Link className="text-primary" href={"/deliveries/"+trip.id}>{formatDate(trip.date)}</Link>:
              canCall?(routes.some(r=>r.booked)?"Visit scheduled":"Schedule on assign"):"-"}
              {trip?.sent && <div className="text-xs text-subtle">Sent {formatDate(trip.sent)}</div>}
              {completed && <div className="text-xs text-subtle">Delivered {formatDate(trip.done)}</div>}</TD>
            <TD><Badge variant={skipped||later?"muted":waiting?"warning":status?.variant??"muted"}>{skipped?"Skipped":later?"Upcoming":waiting?"Awaiting call":status?.label??"Scheduled"}</Badge>
              {call && <div className="mt-1 text-xs text-subtle" title={call.calledBy}>{formatDateTime(call.calledAt)}</div>}</TD>
            <TD className="whitespace-nowrap">{i===0?paidCell(month,skipped):null}</TD>
            <TD className="text-right">{canCall || change?<MonthlyCall id={order.id} date={date} month={month} routes={routes} vehicles={vehicles} originalVehicle={originalVehicle} phone={order.contactPhone}
              first={original} packages={packages} current={name} childId={change?call?.id??undefined:undefined} samples={original?[]:samples}/>:
              completed?<Link className="font-semibold text-primary" href={"/deliveries/"+trip.id+"/bill"}>View bill</Link>:
              trip?<Link className="text-primary" href={"/deliveries/"+trip.id}>View</Link>:
              later && manage && nextSeq?<span className="text-xs text-subtle">Assign month {nextSeq} first</span>:"-"}</TD>
          </TR>;
        });
      })}</TBody>
    </Table>
  </Card>;
}
