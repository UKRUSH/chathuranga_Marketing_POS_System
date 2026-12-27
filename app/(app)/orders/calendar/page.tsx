import { Suspense } from "react";
import Link from "next/link";
import { monthlyEvents } from "@/lib/data/monthly-calendar";
import { authorize } from "@/lib/auth/dal";
import { AccessDenied } from "@/components/access-denied";
import { todayIso,formatDate } from "@/lib/format";
import { scheduleDate } from "@/lib/order-month";
import { buttonVariants } from "@/components/ui/button";

type Props={searchParams:Promise<{month?:string}>};
export default function Calendar(props:Props){
  return <Suspense fallback={<p>Loading calendar...</p>}><Month {...props}/></Suspense>;
}
async function Month({searchParams}:Props){
  const {allowed}=await authorize("delivery.manage");
  if(!allowed) return <AccessDenied/>;
  const query=(await searchParams).month;
  const month=typeof query==="string" && /^[12]\d{3}-(0[1-9]|1[0-2])$/.test(query)?query:todayIso().slice(0,7);
  const first=month+"-01";
  const [year,num]=month.split("-").map(Number);
  const events=await monthlyEvents(month);
  return <div className="grid gap-4">
    <Link className="text-primary" href="/orders">Back to orders</Link>
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Monthly deliveries</h1>
      <form className="flex gap-2"><input className="rounded-lg border border-border bg-background px-3" type="month" name="month" aria-label="Month" defaultValue={month} key={month}/>
        <button className={buttonVariants()}>View</button></form></div>
    <div className="flex items-center justify-between">
      <Link className="text-primary" href={"?month="+scheduleDate(first,-1).slice(0,7)}>Previous</Link>
      <strong>{new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric"}).format(new Date(first))}</strong>
      <Link className="text-primary" href={"?month="+scheduleDate(first,1).slice(0,7)}>Next</Link>
    </div>
    <div className="surface grid grid-cols-7 overflow-hidden rounded-xl text-sm">
      {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(day=><strong className="p-2 text-center text-subtle" key={day}>{day}</strong>)}
      {Array.from({length:new Date(Date.UTC(year,num,0)).getUTCDate()},(_,i)=>{
        const date=month+"-"+String(i+1).padStart(2,"0");
        const count=events.filter(row=>row.date===date).length;
        return <a key={date} href={count?"#day-"+date:undefined} style={{gridColumnStart:i===0?new Date(first).getUTCDay()+1:undefined}}
          className={"min-h-16 border border-border p-2 "+(date===todayIso()?"bg-primary/10":"")}>
          {i+1}{count>0 && <strong className="block text-primary">{count}<span className="hidden sm:inline"> scheduled</span></strong>}</a>;
      })}
    </div>
    {!events.length && <p>No monthly deliveries scheduled.</p>}
    {events.map((row,i)=><div id={events[i-1]?.date!==row.date?"day-"+row.date:undefined} key={row.id + row.billingMonth}
      className="surface flex flex-wrap items-center gap-4 rounded-xl p-4 text-sm">
      <strong>{formatDate(row.date)}</strong>
      <div className="flex-1">{row.shop||row.name}<div className="text-subtle">{row.route??"No route"} / {row.number}</div></div>
      <a href={"tel:"+row.phone} className="text-primary">{row.phone}</a>
      <Link className={buttonVariants({variant:"outline",size:"sm"})} href={"/orders/"+row.id+"#month-"+row.billingMonth}>{row.status}</Link>
    </div>)}
  </div>;
}
