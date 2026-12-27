import Link from "next/link";
import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, PackageCheck, PackageOpen, ReceiptText, Wallet, Boxes } from "lucide-react";
import { formatMoney as money, formatDateTime } from "@/lib/format";
import { outletTotals } from "@/lib/outlet-finance";
import type { outletEvents } from "@/lib/db/schema";

type Entry = typeof outletEvents.$inferSelect;
type Location = { id:string; name:string; address:string; income:number; bills:number };
type Props = {
  now:number;
  history:Entry[];
  stock:{balance:number}[];
  pending:number;
  locations:Location[];
  currentId:string;
  staff:{id:string;name:string}[];
  admin:boolean;
  open:(tab:string,bill?:string)=>void;
};

const day = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Colombo"});
const shortDay = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Colombo",day:"numeric",month:"short"});
const card = "surface min-w-0 rounded-2xl p-4 sm:p-5";
const heading = "text-base font-bold";
const names = { asset_edit:"Asset edited", asset_delete:"Asset deleted", classify:"Asset type changed", request:"Stock requested", sale:"Cash sale", expense:"Expense", dispatch:"Stock sent", receive:"Stock received", supply:"Asset added", use:"Asset used" };

export function Overview({now,history,stock,pending,locations,currentId,staff,admin,open}:Props) {
  const [range,setRange] = useState(7);
  const [focus,setFocus] = useState<string>();
  const days = Array.from({length:range},(_,i)=>{
    const time = now - (range-1-i)*86400000;
    return {key:day.format(time),label:shortDay.format(time),entries:[] as Entry[]};
  });
  const groups = new Map(days.map(d=>[d.key,d.entries]));
  for (const entry of history) groups.get(day.format(entry.created))?.push(entry);
  const series = days.map(d=>({...d,...outletTotals(d.entries)}));
  const today = series[range-1];
  const selected = series.find(d=>d.key===focus) ?? today;
  const peak = Math.max(1,...series.flatMap(d=>[d.income,d.expenses]));
  const available = stock.filter(p=>p.balance>0).length;
  const metrics = [
    {title:"Sales today",value:money(today.income),hint:today.bills+(today.bills===1?" cash bill":" cash bills"),icon:ArrowDownLeft,color:"bg-emerald-500/10 text-emerald-600"},
    {title:"Expenses today",value:money(today.expenses),hint:"Recorded cash out",icon:ArrowUpRight,color:"bg-orange-500/10 text-orange-600"},
    {title:"Net cash flow",value:money(today.net),hint:"Today after expenses",icon:Wallet,color:"bg-primary/10 text-primary"},
    {title:"Average bill",value:today.bills?money(today.income/today.bills):"—",hint:money(today.discounts)+" discounts today",icon:ReceiptText,color:"bg-violet-500/10 text-violet-500"},
  ];
  return <div className="grid min-w-0 gap-5">
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {metrics.map(({title,value,hint,icon:Icon,color},index)=><div key={title} className={index===0?"min-w-0 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-sky-900 p-4 text-white sm:p-5 [&_.text-subtle]:text-sky-100 [&_svg]:text-emerald-300":card}>
        <div className="flex items-center justify-between gap-1 text-xs font-medium text-subtle sm:text-sm">
          {title}<span className={"rounded-lg p-1.5 "+color}><Icon className="size-4" /></span>
        </div>
        <p className="my-2 text-lg font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-2xl">{value}</p>
        <p className="text-xs text-subtle">{hint}</p>
      </div>)}
    </div>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(17rem,1fr)]">
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={heading}>Sales & expenses</h3>
          <div className="surface-muted flex rounded-lg p-1">
            {[7,30].map(n=><button key={n} aria-pressed={range===n} onClick={()=>{setRange(n);setFocus(undefined);}}
              className={"rounded-md px-3 py-1 text-xs font-semibold "+(range===n?"bg-surface text-primary shadow-sm":"text-subtle")}>{n} days</button>)}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
          <b>{selected.label}</b>
          <span><span className="mr-1 inline-block size-2 rounded-full bg-primary"/>Sales {money(selected.income)}</span>
          <span><span className="mr-1 inline-block size-2 rounded-full bg-orange-400"/>Expenses {money(selected.expenses)}</span>
        </div>
        <div className="relative mt-5">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 flex h-36 flex-col justify-between">
            {[0,1,2,3].map(n=><div key={n} className="border-t border-dashed border-border"/>)}
          </div>
          <div className="relative flex" onMouseLeave={()=>setFocus(undefined)}>
            {series.map((d,i)=><button key={d.key} onFocus={()=>setFocus(d.key)} onClick={()=>setFocus(d.key)} onMouseEnter={()=>setFocus(d.key)}
              aria-label={d.label+", sales "+money(d.income)+", expenses "+money(d.expenses)}
              className="min-w-0 flex-1 text-center">
              <span className={"flex h-36 items-end justify-center gap-px rounded-t-md "+(selected.key===d.key?"bg-primary/5":"")}>
                <span className="w-1/3 max-w-6 rounded-t-sm bg-primary" style={{height:d.income?Math.max(1,d.income/peak*100)+"%":0}}/>
                <span className="w-1/3 max-w-6 rounded-t-sm bg-orange-400" style={{height:d.expenses?Math.max(1,d.expenses/peak*100)+"%":0}}/>
              </span>
              <span className="mt-2 block h-5 whitespace-nowrap text-[10px] text-subtle sm:text-xs">{range===7?d.label:i%7===1?d.label:""}</span>
            </button>)}
          </div>
          {!series.some(d=>d.income || d.expenses) && <p className="pointer-events-none absolute inset-x-0 top-14 text-center text-sm text-subtle">No cash transactions in this period</p>}
        </div>
      </section>
      <section className={card}>
        <h3 className={heading}>Inventory at a glance</h3>
        {[
          {title:"Incoming",hint:"Awaiting receipt",value:pending,icon:PackageCheck},
          {title:"Stock",hint:"Products in stock",value:available,icon:Boxes},
          {title:"Stock",hint:"Out of stock",value:stock.length-available,icon:PackageOpen},
        ].map(({hint,title,value,icon:Icon})=><button key={hint} onClick={()=>open(title)}
          className="mt-2 flex w-full items-center gap-3 rounded-xl p-2 text-left text-sm hover:bg-accent">
          <span className={"rounded-xl p-2 "+(title==="Incoming"?"bg-sky-500/10 text-sky-600":Icon===Boxes?"bg-emerald-500/10 text-emerald-600":"bg-amber-500/10 text-amber-600")}><Icon className="size-5"/></span>
          {hint}<strong className="ml-auto text-lg">{value}</strong><ChevronRight className="size-4 text-subtle"/>
        </button>)}
        {admin && <div className="flex flex-wrap gap-2 text-xs font-medium text-primary">
          {staff.map(s=><Link key={s.id} href={"/employees/"+s.id}>{s.name}</Link>)}
          <Link href="/employees">Assign employee →</Link>
        </div>}
      </section>
    </div>
    <div className={"grid gap-5 "+(admin?"lg:grid-cols-[minmax(0,1.8fr)_minmax(17rem,1fr)]":"")}>
      <section className={card}>
        <div className="flex justify-between gap-2"><h3 className={heading}>Recent activity</h3>
          <button className="text-sm font-semibold text-primary" onClick={()=>open("Reports")}>View reports →</button>
        </div>
        {!history.length && <p className="mt-5 text-sm text-subtle">No activity recorded yet.</p>}
        {history.slice(0,5).map(e=><button key={e.id} onClick={()=>e.kind==="sale"?open("Bill History",e.id):open(e.kind==="request"?"Requests":"Reports")}
          className="flex w-full items-center gap-2 border-b border-border py-3 text-left text-sm last:border-0 hover:text-primary">
          <span className="min-w-0 flex-1"><b>{names[e.kind]} #{e.number}</b>
            <span className="block truncate text-xs text-subtle">{formatDateTime(e.created)} · {e.actor} {e.note}</span></span>
          <span className={"max-w-[45%] truncate font-semibold tabular-nums "+(e.kind==="expense"?"text-destructive":e.kind==="sale"?"text-emerald-700 dark:text-emerald-300":"")}>{e.kind==="expense"?"− "+money(e.total):e.kind==="sale"?money(e.total):e.lines[0]?.name}</span>
          <ChevronRight className="size-4 shrink-0 text-subtle"/>
        </button>)}
      </section>
      {admin && <section className={card}>
        <h3 className={heading}>All outlets · Lifetime sales</h3>
        <div className="mt-2 max-h-80 overflow-y-auto">
          {locations.map(o=><Link href={"/outlat?id="+o.id} key={o.id} aria-current={o.id===currentId?"page":undefined}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 text-sm hover:bg-accent aria-[current=page]:bg-primary/10">
            <span>{o.name}<small className="block text-subtle">{o.bills} bills</small></span><strong>{money(o.income)}</strong>
          </Link>)}
        </div>
      </section>}
    </div>
  </div>;
}
