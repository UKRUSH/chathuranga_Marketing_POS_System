"use client";


import { useRouter } from "next/navigation";
import Image from "next/image";
import { useEffect, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { outletProfit, outletTotals } from "@/lib/outlet-finance";
import { toCsv } from "@/lib/csv";
import { FinancePrint } from "./finance-print";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { PrintPortal } from "@/components/print-portal";
import { formatMoney as money, formatDate, formatDateTime } from "@/lib/format";
import { allowsFraction } from "@/lib/products";
import { BUSINESS } from "@/lib/business";
import type { outletEvents, outletAssets, OutletLine } from "@/lib/db/schema";
import { Overview } from "./overview";
import { ProductCart } from "./product-cart";
import { Download, Inbox, Plus, Printer, Search, type LucideIcon } from "lucide-react";
import { ArrowDownLeft, ArrowUpRight, Banknote, BadgePercent, ReceiptText, Wallet } from "lucide-react";
import { Pencil, Trash2, ChevronDown, ClipboardList, LayoutDashboard, ShoppingCart, Send, Boxes, PackageCheck, BriefcaseBusiness, FileBarChart2, RefreshCw, Store } from "lucide-react";
import { saveOutlet } from "./actions";

type Event = typeof outletEvents.$inferSelect;
type Location = { id:string; name:string; address:string; income:number; bills:number };
type Item = Omit<OutletLine,"qty"> & { sku:string; barcode:string|null; balance:number; minimum:number|null; reorder:number; active:boolean };
type Props = {
  legacyCosts:Record<string,number>;
  requests:{request:Event;location:string}[];
  now:number; admin:boolean; locations:Location[]; current?:Location; stock:Item[]; warehouse:Item[];
  assets:(typeof outletAssets.$inferSelect)[]; history:Event[]; staff:{id:string;name:string}[];
};
const panel = "surface grid min-w-0 grid-cols-1 content-start gap-4 rounded-2xl p-4 sm:p-5 [overflow-wrap:anywhere]";
const heading = "text-lg font-semibold";
const row = "flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm transition-colors hover:border-primary/40";

function SectionTitle({icon:Icon,title,detail}:{icon:LucideIcon;title:string;detail:string}) {
  return <div className="flex min-w-0 items-center gap-3">
    <span className="rounded-xl bg-sky-500/10 p-2.5 text-sky-700 dark:text-sky-300"><Icon className="size-5"/></span>
    <div><h2 className="text-lg font-bold tracking-tight">{title}</h2>
      <p className="text-xs text-subtle">{detail}</p></div>
  </div>;
}

function EmptyState({children}:{children:string}) {
  return <div className="grid justify-items-center gap-3 rounded-xl border border-dashed border-border bg-canvas p-8 text-center text-sm text-subtle">
    <Inbox className="size-8"/>{children}
  </div>;
}

function Inventory({stock,lastIssued,request}:{stock:Item[];lastIssued:Map<string,Date>;request?:()=>void}) {
  const [search,setSearch] = useState("");
  const [filter,setFilter] = useState("All");
  const status = (p:Item)=>p.balance<=0?"Out of stock":p.balance<=p.reorder?"Low stock":"In stock";
  const colors:Record<string,string> = {
    "In stock":"bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    "Low stock":"bg-amber-500/10 text-amber-800 dark:text-amber-300",
    "Out of stock":"bg-destructive/10 text-destructive",
  };
  const term = search.trim().toLowerCase();
  const matches = stock.filter(p=>(filter==="All" || status(p)===filter) &&
    [p.name,p.sku,p.barcode].some(v=>v?.toLowerCase().includes(term)));
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <SectionTitle icon={Boxes} title="Outlet inventory" detail="Stock levels and latest issue dates"/>
      {request && <Button onClick={request}><Plus/>Request stock</Button>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2">
        {["All",...Object.keys(colors)].map(key=><button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}
          className="rounded-lg bg-canvas px-3 py-2 text-xs font-semibold text-subtle ring-1 ring-border hover:ring-primary aria-pressed:bg-secondary aria-pressed:text-secondary-foreground">
          {key} · {key==="All"?stock.length:stock.filter(p=>status(p)===key).length}
        </button>)}
      </div>
      <div className="relative w-full sm:w-72"><Search className="absolute top-3 left-3 size-4 text-subtle"/>
        <Input className="pl-10" type="search" aria-label="Search inventory" placeholder="Name, SKU or barcode" value={search} onChange={e=>setSearch(e.target.value)}/>
      </div>
    </div>
    {!matches.length && <EmptyState>{stock.length?"No products match these filters.":"Stock appears here after the outlet confirms receipt."}</EmptyState>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {matches.map(p=><article key={p.id} className="grid content-between gap-4 rounded-xl border border-border p-4">
        <div className="flex items-start justify-between gap-2">
          <div><h3 className="font-bold">{p.name}</h3><p className="text-xs text-subtle">{p.sku}</p></div>
          <span className={"shrink-0 rounded-full px-2 py-1 text-xs font-semibold "+colors[status(p)]}>{status(p)}</span>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
          <strong className="text-2xl">{p.balance} <span className="text-sm text-subtle">{p.unit}</span></strong>
          <span className="text-sm font-semibold">{money(p.price)}</span>
        </div>
        <p className="flex flex-wrap justify-between gap-1 border-t border-dashed border-border pt-3 text-xs text-subtle">Last issue date <b className="text-foreground">{formatDate(lastIssued.get(p.id))}</b></p>
      </article>)}
    </div>
  </section>;
}
const labels = { asset_edit:"Asset edited", asset_delete:"Asset deleted", classify:"Asset type changed", request:"Stock requested", dispatch:"Sent", receive:"Received", sale:"Cash sale", supply:"Asset added", use:"Asset used", expense:"Expense" };
const date = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Colombo"});
const lineTotal = (line:OutletLine) => Math.round(Math.round(line.price*100)*line.qty)/100;
function summarize(event:Event) {
  return event.lines.map(l=>l.name+" × "+l.qty+" "+l.unit).join(", ");
}

function downloadCsv(filename:string, rows:(string|number|null)[][]) {
  // Keep user-entered text from being interpreted as spreadsheet formulas.
  const csv = toCsv(rows.map(row=>row.map(value=>
    typeof value==="string" && /^\s*[=+@-]/.test(value) ? "'"+value : value)));
  const url = URL.createObjectURL(new Blob(["\uFEFF",csv], {type:"text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
}

function exportActivity(outlet:string, events:Event[], filename:string) {
  downloadCsv(filename,[
    ["Outlet","Reference","Date and time (Sri Lanka)","Activity","Recorded by","Items","Note","Discount (LKR)","Income (LKR)","Expense (LKR)"],
    ...events.map(e=>[
      outlet, e.number, formatDateTime(e.created), labels[e.kind], e.actor,
      summarize(e), e.note, e.kind==="sale" ? e.discount : null,
      e.kind==="sale" ? e.total : null, e.kind==="expense" ? e.total : null,
    ]),
  ]);
}

function ProfitReport({profit,outlet,from,to,onPrint,printing}:{
  profit:ReturnType<typeof outletProfit>;outlet:Location;from:string;to:string;onPrint:()=>void;printing:boolean;
}) {
  const amount = (value:number|null)=>value===null ? "Unavailable" : money(value);
  const {summary,notes} = profit;
  const columns = ["Product","Qty","Unit","Selling total","Discount","Sales after discounts","Actual cost","Gross profit"];
  const range = (from || "Beginning")+" to "+(to || "Latest");
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className={heading}>Net profit · Admin</h2>
        <p className="text-sm text-subtle">{outlet.name} · {range} · Date filters only</p></div>
      <div className="flex flex-wrap gap-2">
      <Button disabled={printing} onClick={onPrint}>Net Profit · Print / Save PDF</Button>
      <a className={buttonVariants({variant:"outline"})} download href={`/outlat/financial-report?${new URLSearchParams({id:outlet.id,from,to,type:"profit"})}`}>Download PDF</a>
      <Button variant="outline" onClick={()=>downloadCsv(`profit-${outlet.id.slice(0,8)}-${from || "start"}-${to || "latest"}.csv`,[
        ["Outlet profit (LKR)",outlet.name,range],[notes],...summary.map(([label,value])=>[label,value ?? "Unavailable"]),
        [],columns,...profit.rows.map(r=>[r.name,r.qty,r.unit,r.gross,r.discount,r.income,r.cost,r.profit]),
      ])}>Export profit CSV</Button>
      </div>
    </div>
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {summary.map(([label,value])=><div key={label} className={label==="Net profit"?"rounded-lg bg-primary/10 p-3":"p-3"}>
        <dt className="text-sm text-subtle">{label}</dt>
        <dd className={"font-semibold "+(value!==null && value<0?"text-destructive":"")}>{amount(value)}</dd>
      </div>)}
    </dl>
    {notes && <p className="text-sm font-medium">{notes}</p>}
    {profit.rows.length ? <details>
      <summary className="cursor-pointer font-semibold text-primary">Profit by product ({profit.rows.length})</summary>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-right text-sm">
        <thead><tr>{columns.map(c=><th className="whitespace-nowrap p-2 first:text-left" key={c}>{c}</th>)}</tr></thead>
        <tbody>{profit.rows.map(r=><tr key={r.id} className="border-t border-border [&>td]:whitespace-nowrap [&>td]:p-2">
          <td className="text-left">{r.name}</td><td>{r.qty}</td><td>{r.unit}</td>
          <td>{money(r.gross)}</td><td>{money(r.discount)}</td><td>{money(r.income)}</td>
          <td>{amount(r.cost)}</td><td className="font-semibold">{amount(r.profit)}</td>
        </tr>)}</tbody>
      </table></div>
    </details> : <p className="text-sm text-subtle">No sales in this period.</p>}
  </section>;
}

export function Workspace({now,requests,admin,locations,current,stock,warehouse,assets,history,staff,legacyCosts}:Props) {
  type ReportKind = "activity" | "finance" | "profit";
  const [printing,setPrinting] = useState<{kind:ReportKind;at:Date}|null>(null);
  async function printReport(kind:ReportKind) {
    flushSync(()=>setPrinting({kind,at:new Date()}));
    try {
      const sheet=document.querySelector<HTMLImageElement>(".print-root .letterhead-sheet");
      if(!sheet) throw new Error("Missing letterhead");
      await Promise.all([sheet.decode(),document.fonts.ready]);
      if(sheet.isConnected) window.print();
    } catch {
      setError("The report letterhead could not load. Please try printing again.");
    } finally {
      setPrinting(null);
    }
  }
  const router = useRouter();
  const [switchingTo,setSwitchingTo] = useState("");
  useEffect(()=>{
    const reset = ()=>setSwitchingTo("");
    window.addEventListener("pageshow",reset);
    return ()=>window.removeEventListener("pageshow",reset);
  },[]);
  const [busy,start] = useTransition();
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [tab,setTab] = useState("Overview");
  const [wanted,setWanted] = useState<Record<string,string>>({});
  const [requestNote,setRequestNote] = useState("");
  const [requestSearch,setRequestSearch] = useState("");
  const [assetAction,setAssetAction] = useState<{asset:Props["assets"][number]; mode:"edit"|"delete"} | null>(null);
  const [cart,setCart] = useState<OutletLine[]>([]);
  const [discount,setDiscount] = useState("");
  const [query,setQuery] = useState("");
  const [billId,setBillId] = useState("");
  const [billSearch,setBillSearch] = useState("");
  const [billFrom,setBillFrom] = useState("");
  const [billTo,setBillTo] = useState("");
  const bill = history.find(e=>e.id===billId && e.kind==="sale");
  const [paper,setPaper] = useState("80");
  const preview = useRef<HTMLDivElement>(null);
  const [height,setHeight] = useState(0);
  useEffect(() => {
    const element = preview.current;
    if (!element || paper === "letter") return;
    // Thermal rolls need a concrete page length, including wrapped product names.
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.height > 0) setHeight(Math.ceil(entry.contentRect.height * 25.4 / 96) + 2);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [bill?.id, paper]);
  const [from,setFrom] = useState("");
  const [to,setTo] = useState("");
  const [filter,setFilter] = useState("");
  const [activitySearch,setActivitySearch] = useState("");
  const [showCreate,setShowCreate] = useState(!current);
  const received = new Set(history.filter(e=>e.kind==="receive").map(e=>e.dispatchId));
  const sent = new Map(history.filter(e=>e.kind==="dispatch").map(e=>[e.dispatchId,e]));
  const ownRequests = history.filter(e=>e.kind==="request");
  const requestCount = admin ? requests.length : ownRequests.filter(e=>!sent.has(e.id)).length;
  const requestItems = stock.filter(p=>p.active && Number(wanted[p.id])>0)
    .map(p=>({id:p.id,price:p.price,qty:Number(wanted[p.id])}));
  const pending = history.filter(e=>e.kind==="dispatch" && !received.has(e.id));
  const lastIssued = new Map<string, Date>();
  if (tab==="Stock") {
    for (const event of history) {
      if (event.kind!=="dispatch") continue;
      for (const line of event.lines) {
        const previous = lastIssued.get(line.id);
        if (!previous || event.created > previous) lastIssued.set(line.id,event.created);
      }
    }
  }
  const catalog = admin ? warehouse : stock;
  const list = catalog.filter(p=>p.balance>0 && (admin || p.active) && [p.name,p.sku,p.barcode].some(v=>v?.toLowerCase().includes(query.trim().toLowerCase())));
  const subtotal = cart.reduce((sum,l)=>sum+lineTotal(l),0);
  const maxDiscount = Math.max(0,subtotal-cart.reduce((sum,l)=>{
    const minimum = catalog.find(p=>p.id===l.id)?.minimum ?? l.price;
    return sum+lineTotal({...l,price:minimum});
  },0));
  const period = tab==="Reports" && !bill ? history.filter(e=>{
    const day = date.format(e.created);
    return (!from || day>=from) && (!to || day<=to);
  }) : [];
  const activityQuery = activitySearch.trim().toLowerCase();
  const events = period.filter(e=>(!filter || e.kind===filter) &&
    (!activityQuery || [`#${e.number}`,e.actor,e.note,summarize(e)].some(value=>value.toLowerCase().includes(activityQuery))));
  const activityLabel = [filter ? labels[filter as Event["kind"]] : "All activity", activitySearch.trim()].filter(Boolean).join(" · ");
  const invalidRange = Boolean(from && to && from>to);
  const search = billSearch.trim().toLowerCase().replace(/^#/, "");
  const bills = tab==="Bill History" && !bill ? history.filter(e=>{
    if (e.kind!=="sale") return false;
    const day = date.format(e.created);
    return (!billFrom || day>=billFrom) && (!billTo || day<=billTo) &&
      (!search || String(e.number).padStart(5,"0").includes(search) ||
        e.actor.toLowerCase().includes(search) || e.lines.some(l=>l.name.toLowerCase().includes(search)));
  }) : [];
  const totals = outletTotals(period);
  const profit = admin && tab==="Reports" && !invalidRange ? outletProfit(period,legacyCosts) : undefined;
  const printActivity = !printing || printing.kind==="activity";



  function clearFilters() {
    setFrom(""); setTo(""); setFilter(""); setActivitySearch("");
  }

  function open(tab:string, receiptId = "") {
    if (tab === "Reports") clearFilters();
    setAssetAction(null);
    setTab(tab);
    setBillId(receiptId);
    setNotice("");
    setError("");
  }

  function submit(input:Record<string,unknown>, form?:HTMLFormElement) {
    setError(""); setNotice("");
    start(async()=>{
      const result = await saveOutlet({outletId:current?.id,...input});
      if (!result.ok) { setError(result.error); return; }
      form?.reset();
      if (result.kind==="asset_edit" || result.kind==="asset_delete") setAssetAction(null);
      if (result.kind==="create") {
        setShowCreate(false);
        router.push("/outlat?id="+result.outletId);
        return;
      }
      if (result.kind==="request") {
        setWanted({}); setRequestNote(""); setRequestSearch("");
      }
      if ((result.kind==="dispatch" && !input.requestId) || result.kind==="sale") {
        setCart([]); setDiscount(""); setQuery("");
      }
      setNotice(labels[result.kind]+" successfully.");
      if (result.kind==="sale" && result.eventId) {
        setBillId(result.eventId); setTab("Bill History");
        setBillSearch(""); setBillFrom(""); setBillTo("");
      }
    });
  }

  const create = admin && <div>
    <Button variant="outline" onClick={()=>setShowCreate(!showCreate)}>{showCreate?"Close":"New outlet"}</Button>
    {showCreate && <form className="mt-3 flex flex-wrap gap-3" onSubmit={e=>{
      e.preventDefault();
      submit({kind:"create",...Object.fromEntries(new FormData(e.currentTarget))},e.currentTarget);
    }}>
      <Input name="name" aria-label="Outlet name" placeholder="Outlet name" required maxLength={100} className="max-w-xs"/>
      <Input name="address" aria-label="Location" placeholder="Address or town" maxLength={200} className="max-w-xs"/>
      <Button type="submit" disabled={busy}>Create outlet</Button>
    </form>}
  </div>;
  const message = <div aria-live="polite">
    {busy ? "Saving…" : error ? <p role="alert" className="text-destructive">{error}</p> : notice}
  </div>;
  if (!current) return <section className={panel}><h2 className={heading}>Create your first outlet</h2>{create}{message}</section>;

  const statistics = <dl className="grid grid-cols-2 gap-3 break-inside-avoid md:grid-cols-3 print:grid-cols-3">
    {[
      {label:"Gross sales",value:money(totals.income+totals.discounts),icon:Banknote,color:"bg-sky-500/10 text-sky-600"},
      {label:"Discounts",value:money(totals.discounts),icon:BadgePercent,color:"bg-violet-500/10 text-violet-500"},
      {label:"Sales income",value:money(totals.income),icon:ArrowDownLeft,color:"bg-emerald-500/10 text-emerald-600"},
      {label:"Cash bills",value:totals.bills.toLocaleString("en-US"),icon:ReceiptText,color:"bg-indigo-500/10 text-indigo-500"},
      {label:"Expenses",value:money(totals.expenses),icon:ArrowUpRight,color:"bg-orange-500/10 text-orange-600"},
      {label:"Net cash flow",value:money(totals.net),icon:Wallet,color:totals.net<0?"bg-destructive/10 text-destructive":"bg-primary/10 text-primary"},
    ].map(({label,value,icon:Icon,color})=>
      <div key={label} className="surface min-w-0 rounded-xl p-3 sm:p-5 print:border print:border-gray-300 print:bg-white print:p-3 print:shadow-none">
        <dt className="flex items-center justify-between gap-1 text-sm font-medium text-subtle print:text-black">
          {label}<span className={"rounded-lg p-2 "+color}><Icon aria-hidden className="size-4 sm:size-5"/></span>
        </dt>
        <dd className="mt-2 text-lg font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] sm:text-2xl print:text-base">{value}</dd>
      </div>)}
  </dl>;

  const report = <div className="grid min-w-0 gap-3">
    <h2 className={heading}>{current.name} · Activity report</h2>
    <p>{from || "Beginning"} – {to || "Latest"} · {activityLabel}</p>

    {!events.length && <EmptyState>No matching activity.</EmptyState>}
    {events.map(e=><div key={e.id} className={row+" break-inside-avoid"}>
      <div className="min-w-0 flex-1">
        <strong>#{e.number} · {labels[e.kind]}</strong>
        <p>{summarize(e)} {e.note}</p>
        <small className="text-subtle">{formatDateTime(e.created)} · {e.actor}</small>
      </div>
      {e.kind==="sale" && <strong>{money(e.total)}</strong>}
      {e.kind==="expense" && <strong>−{money(e.total)}</strong>}
    </div>)}
    <h3 className={heading}>Current balances</h3>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 print:grid-cols-3">
      {stock.map(p=><div key={p.id} className="break-inside-avoid rounded-xl border border-border p-4">
        <p className="text-sm font-medium">{p.name}</p>
        <strong className={p.balance===0?"text-destructive":"text-foreground"}>{p.balance} {p.unit}</strong>
      </div>)}
      {assets.map(a=><div key={a.id} className="break-inside-avoid rounded-xl border border-border p-4">
        <p className="text-sm font-medium">{a.fixed?"Fixed asset":"Consumable"} · {a.name}</p><strong>{a.balance} {a.fixed?"owned":"left"}</strong>
      </div>)}
    </div>
  </div>;

  const paperSize = paper === "letter" ? "Letter" : `${paper}mm ${height || 150}mm`;
  const letter = paper === "letter";
  const pair = "flex flex-wrap items-baseline justify-between gap-x-[2mm]";
  const receipt = bill && <article
    className="mx-auto bg-white text-black leading-[1.3] tabular-nums [overflow-wrap:anywhere]"
    style={{width:letter?"100%":paper+"mm",padding:letter?"14mm":paper==="58"?"3mm":"4mm",fontSize:paper==="58"?"8.5pt":paper==="80"?"10pt":"11pt"}}>
    <header className="break-inside-avoid text-center">
      <Image src={BUSINESS.groupLogo} alt="CMS Group" width={600} height={432} loading="eager" unoptimized
        className="mx-auto mb-[1mm] h-[16mm] w-auto max-w-full object-contain grayscale contrast-125" />
      <h2 className="text-[1.1em] leading-tight font-extrabold">CMS Group</h2>
      <p className="mt-[1mm] text-[0.92em]">{[current.name,current.address].filter(Boolean).join(" · ")}</p>
      <div className="my-[2mm] border-y border-black py-[1.5mm] text-left">
        <div className={pair+" font-bold uppercase tracking-wide"}>
          <span>Cash receipt</span><span>#{String(bill.number).padStart(5,"0")}</span>
        </div>
        <div className={pair+" mt-[1mm] text-[0.9em]"}><span>Date</span><span>{formatDateTime(bill.created)}</span></div>
        <div className={pair+" text-[0.9em]"}><span>Cashier</span><span>{bill.actor}</span></div>
      </div>
    </header>
    <table className="w-full text-left text-[1em]">
      <thead className="border-b border-dashed border-black text-[0.85em] uppercase tracking-wide">
        <tr><th className="pb-[1mm]">Item</th>{letter && <><th>Qty</th><th>Unit price</th></>}
          <th className="pb-[1mm] text-right">Amount</th></tr>
      </thead>
      <tbody>{bill.lines.map(l=><tr key={l.id} className="break-inside-avoid">
        {letter ? <>
          <td className="py-[2mm] font-semibold">{l.name}</td>
          <td>{l.qty} {l.unit}</td><td>{money(l.price)}</td>
          <td className="text-right font-semibold">{money(lineTotal(l))}</td>
        </> : <td colSpan={2} className="py-[1mm]">
          <strong>{l.name}</strong>
          <div className={pair}>
            <span className="text-[0.92em]">{l.qty}{l.unit==="pcs"?"":" "+l.unit} × {money(l.price)}</span>
            <span className="ml-auto font-semibold">{money(lineTotal(l))}</span>
          </div>
        </td>}
      </tr>)}</tbody>
    </table>
    <footer className="mt-[1mm] break-inside-avoid border-t border-dashed border-black pt-[1.5mm]">
      <div className={letter?"ml-auto max-w-[80mm]":undefined}>
        <div className={pair}><span>Subtotal</span><span>{money(bill.total+bill.discount)}</span></div>
        {bill.discount>0 && <div className={pair}><span>Discount</span><span>− {money(bill.discount)}</span></div>}
        <div className={pair+" mt-[1.5mm] border-y-2 border-black py-[1.5mm] text-[1.18em] font-extrabold"}>
          <span>Paid</span><span className="ml-auto">{money(bill.total)}</span>
        </div>
      </div>
      <p className="mt-[2.5mm] text-center font-semibold">Thank you for shopping with us!</p>
      <p className="mt-[1mm] text-center text-[0.85em]">{BUSINESS.phone}</p>
    </footer>
  </article>;

  return <>
    {(tab==="Reports" || bill) && <PrintPortal>
      {receipt ? <>
        <style>{`@media print { @page { size: ${paperSize} !important; margin: 0 } }`}</style>
        {receipt}
      </> : <FinancePrint outlet={current} from={from} to={to} events={printActivity?events:period}
          totals={totals} printed={printing?.at}
          profit={printing?.kind==="profit"?profit:undefined}
          activity={printActivity?{stock,assets,labels,filter:activityLabel}:undefined}/>}
    </PrintPortal>}
    <section className="surface min-w-0 overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="rounded-xl bg-gradient-to-br from-slate-950 to-sky-800 p-3 text-sky-100 shadow-sm"><Store className="size-5"/></span>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold">{current.name}</h2>
            <p className="truncate text-xs text-subtle">{current.address && current.address+" · "}Updated {formatDateTime(now)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {admin && locations.length>1 && <form action="/outlat" method="get" className="min-w-0">
            <Select aria-label="Switch outlet" name="id" value={switchingTo || current.id}
              disabled={busy}
              onChange={e=>{
                setSwitchingTo(e.currentTarget.value);
                e.currentTarget.form?.requestSubmit();
              }}>
              {locations.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
            <noscript><button type="submit">Switch outlet</button></noscript>
          </form>}
          {switchingTo && <span role="status" className="text-sm text-subtle">Loading outlet…</span>}
          {create}
          <Button variant="outline" size="icon" aria-label="Refresh outlet" title="Refresh outlet" onClick={()=>router.refresh()}><RefreshCw/></Button>
          <Button onClick={()=>open(admin?"Send products":"Sell")}>
            {admin?<><Send/>Send products</>:<><ShoppingCart/>New sale</>}
            {cart.length>0 && " ("+cart.length+")"}
          </Button>
        </div>
      </div>
      <nav aria-label="Outlet sections" className="grid grid-cols-4 gap-1 border-t border-border bg-canvas p-2 lg:flex lg:flex-wrap">
        {[
          {title:"Overview",icon:LayoutDashboard},
          {title:admin?"Send products":"Sell",icon:admin?Send:ShoppingCart},
          {title:"Bill History",icon:ReceiptText},
          {title:"Stock",icon:Boxes},
          {title:"Requests",icon:ClipboardList},
          {title:"Incoming",icon:PackageCheck},
          {title:"Assets",icon:BriefcaseBusiness},
          {title:"Reports",icon:FileBarChart2},
        ].map(({title,icon:Icon})=>
          <button key={title} aria-current={tab===title?"page":undefined} onClick={()=>open(title)}
            className={"relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-center text-[11px] leading-tight font-semibold transition-colors sm:text-sm lg:flex-row lg:gap-2 lg:px-3 lg:py-3 "+(tab===title?"bg-slate-900 text-white shadow-sm dark:bg-sky-900":"text-subtle hover:bg-accent hover:text-foreground")}>
            <Icon className="size-4"/>{title}
            {title==="Requests" && requestCount>0 && <span className="absolute top-0 right-0 rounded-full bg-primary px-1.5 text-xs text-primary-foreground lg:static">{requestCount}</span>}
            {title==="Incoming" && pending.length>0 && <span className="absolute top-0 right-0 rounded-full bg-primary px-1.5 text-xs text-primary-foreground lg:static">{pending.length}</span>}
          </button>)}
      </nav>
      {(busy || notice || error) && <div className="px-5 py-2 text-sm">{message}</div>}
    </section>
    {tab==="Overview" && <Overview {...{now,history,stock,staff,admin,locations,open}} pending={pending.length} currentId={current.id}/>}
    {tab===(admin?"Send products":"Sell") && <ProductCart
      {...{list,query,setQuery,cart,setCart,discount,setDiscount,subtotal,maxDiscount,busy,lineTotal}}
      stock={catalog} destination={admin?current:undefined}
      onConfirm={()=>submit(admin?{kind:"dispatch",items:cart}:{kind:"sale",items:cart,discount:Number(discount)})}/>}

    {tab==="Requests" && <div className={"grid min-w-0 grid-cols-1 items-start gap-5 "+(!admin?"lg:grid-cols-[1.2fr_1fr]":"")}>
      {!admin && <form className={panel} onSubmit={e=>{
        e.preventDefault();
        submit({kind:"request",items:requestItems,note:requestNote});
      }}>
        <SectionTitle icon={ClipboardList} title="Request stock" detail={current.name}/>
        <p className="text-sm text-subtle">Enter the quantity you need. Products at or below their reorder level appear first.</p>
        <Input type="search" aria-label="Search outlet stock" placeholder="Search products or SKU" value={requestSearch} onChange={e=>setRequestSearch(e.target.value)}/>
        <div className="max-h-96 space-y-2 overflow-auto">
          {!stock.some(p=>p.active) && <p>No active products in this outlet yet.</p>}
          {stock.filter(p=>p.active).sort((a,b)=>Number(b.balance<=b.reorder)-Number(a.balance<=a.reorder)).map(p=>
            <div key={p.id} hidden={!((p.name+" "+p.sku).toLowerCase().includes(requestSearch.trim().toLowerCase()))}>
              <div className={row}>
                <div className="min-w-0 flex-1"><strong>{p.name}</strong>
                  <p className="text-sm text-subtle">{p.sku} · {p.balance} {p.unit} left</p>
                  {p.balance<=p.reorder && <span className="text-xs font-semibold text-destructive">{p.balance===0?"Out of stock":"Low stock"}</span>}
                </div>
                <Input className="w-28" type="number" placeholder="Qty" aria-label={"Request "+p.name}
                  min={allowsFraction(p.unit)?0.001:1} step={allowsFraction(p.unit)?0.001:1} max={1000000}
                  value={wanted[p.id]??""} onChange={e=>setWanted({...wanted,[p.id]:e.target.value})}/>
              </div>
            </div>)}
        </div>
        {requestItems.length>0 && <p className="text-sm font-medium">{stock.filter(p=>p.active && Number(wanted[p.id])>0).map(p=>p.name+" × "+wanted[p.id]+" "+p.unit).join(", ")}</p>}
        <label className="grid gap-1 text-sm font-semibold">Note to admin (optional)
          <textarea className="min-h-20 rounded-lg border border-border bg-surface p-3 font-normal" maxLength={500}
            placeholder="Delivery instructions or reason for restocking" value={requestNote} onChange={e=>setRequestNote(e.target.value)}/>
        </label>
        <Button type="submit" disabled={busy || !requestItems.length}>Send request ({requestItems.length})</Button>
      </form>}
      <section className={panel}>
        <SectionTitle icon={ClipboardList} title={admin?"Pending requests":"Request history"} detail={admin?"All outlets":current.name}/>
        {(admin?requests:ownRequests).length===0 && <EmptyState>No requests to show.</EmptyState>}
        {(admin?requests:ownRequests.map(request=>({request,location:current.name}))).map(({request,location})=>{
          const dispatch = sent.get(request.id);
          const available = (id:string)=>warehouse.find(p=>p.id===id)?.balance??0;
          const shortage = admin && request.lines.some(l=>l.qty>available(l.id));
          return <article key={request.id} className="grid gap-3 rounded-xl border border-border p-4">
            <div><strong>{location} · Request #{request.number}</strong>
              <p className="text-sm text-subtle">{request.actor} · {formatDateTime(request.created)}</p>
            </div>
            {request.note && <p className="surface-muted whitespace-pre-wrap rounded-lg p-3 text-sm [overflow-wrap:anywhere]">{request.note}</p>}
            {request.lines.map(l=><div key={l.id} className="flex flex-wrap justify-between gap-2 text-sm">
              <span>{l.name} · <b>{l.qty} {l.unit}</b></span>
              {admin && <span className={available(l.id)<l.qty?"text-destructive":"text-subtle"}>Main stock · {available(l.id)} {l.unit}</span>}
            </div>)}
            {admin ? <Button className="h-auto min-h-10 whitespace-normal" disabled={busy || shortage} onClick={()=>submit({kind:"dispatch",outletId:request.outletId,requestId:request.id,items:request.lines})}>
              {shortage?"Not enough main stock":"Send to "+location+" & deduct stock"}
            </Button> : <span className={"w-fit rounded-full px-3 py-1 text-xs font-bold "+(!dispatch?"bg-amber-500/10 text-amber-700 dark:text-amber-300":received.has(dispatch.id)?"bg-emerald-500/10 text-emerald-700 dark:text-emerald-300":"bg-primary/10 text-primary")}>{!dispatch?"Pending":received.has(dispatch.id)?"Received":"Sent · Confirm in Incoming"}</span>}
          </article>;
        })}
      </section>
    </div>}
    {tab==="Stock" && <Inventory stock={stock} lastIssued={lastIssued} request={admin?undefined:()=>open("Requests")}/>}
    {tab==="Incoming" && <section className={panel}><SectionTitle icon={PackageCheck} title="Incoming stock" detail={pending.length+" awaiting receipt"}/>
      {!pending.length && <EmptyState>No outstanding deliveries.</EmptyState>}
      {pending.map(e=><details key={e.id} className="group min-w-0 overflow-hidden rounded-xl border border-border open:border-primary/50">
        <summary className="flex cursor-pointer list-none items-center gap-3 p-3 hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset sm:p-4 [&::-webkit-details-marker]:hidden">
          <span className="hidden rounded-xl bg-primary/10 p-3 text-primary sm:block"><Boxes className="size-5"/></span>
          <span className="min-w-0 flex-1">
            <strong className="block">Dispatch #{e.number}</strong>
            <span className="text-sm text-subtle [overflow-wrap:anywhere]">Issue date · {formatDateTime(e.created)} · {e.actor}</span>
          </span>
          <span className="shrink-0 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            {e.lines.length} {e.lines.length===1?"product":"products"}
          </span>
          <ChevronDown className="size-5 shrink-0 text-subtle transition-transform group-open:rotate-180"/>
        </summary>
        <table className="w-full border-t border-border text-left text-sm">
          <thead className="bg-canvas text-xs text-subtle">
            <tr>
              <th className="w-10 py-3 pl-4">#</th>
              <th className="px-2 py-3">Product</th>
              <th className="px-2 py-3 text-right">Qty</th>
              <th className="w-20 py-3 pr-4 pl-2">Unit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {e.lines.map((line,i)=><tr key={line.id} className="hover:bg-accent">
              <td className="py-3 pl-4 text-subtle">{i+1}</td>
              <th scope="row" className="px-2 py-3 font-medium [overflow-wrap:anywhere]">{line.name}</th>
              <td className="px-2 py-3 text-right font-bold tabular-nums">{line.qty}</td>
              <td className="py-3 pr-4 pl-2 text-subtle">{line.unit}</td>
            </tr>)}
          </tbody>
        </table>
        {!admin && <div className="flex justify-end border-t border-border bg-canvas p-3">
          <Button className="w-full sm:w-auto" disabled={busy} onClick={()=>submit({kind:"receive",dispatchId:e.id})}>
            <PackageCheck/> Confirm all received
          </Button>
        </div>}
      </details>)}
    </section>}
    {tab==="Assets" && <section className={panel}>
      <SectionTitle icon={BriefcaseBusiness} title="Outlet assets" detail={current.name}/>
      {admin && <form className="flex flex-wrap gap-3" onSubmit={e=>{
        e.preventDefault(); const form = new FormData(e.currentTarget);
        submit({kind:"supply",fixed:form.get("type")==="fixed",name:form.get("name"),qty:Number(form.get("qty"))},e.currentTarget);
      }}>
        <Select name="type" aria-label="Asset type" required defaultValue="">
          <option value="" disabled>Asset type</option>
          <option value="consumable">Consumable</option>
          <option value="fixed">Fixed Asset</option>
        </Select>
        <Input className="max-w-xs" required name="name" list="asset-names" placeholder="Asset name, e.g. Pen" maxLength={100} aria-label="Asset name"/>
        <datalist id="asset-names">{assets.map(a=><option key={a.id} value={a.name}/>)}</datalist>
        <Input className="w-28" required name="qty" type="number" min="1" placeholder="Quantity" aria-label="Quantity"/>
        <Button type="submit" disabled={busy}>Add assets</Button>
      </form>}
      {!assets.length && <EmptyState>No assets issued yet.</EmptyState>}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      {[false,true].map(fixed=><section key={String(fixed)} className="grid min-w-0 gap-3 rounded-xl bg-canvas p-3 sm:p-4">
        <h3 className="flex items-center justify-between font-bold">{fixed?"Fixed assets":"Consumables"}<span className="rounded-lg bg-surface px-3 py-1 text-sm">{assets.filter(a=>a.fixed===fixed).length}</span></h3>
        <p className="text-sm text-subtle">{fixed?"Equipment such as printers. Recording use keeps the quantity unchanged.":"Supplies such as pens. Recording use reduces the available quantity."}</p>
        {assets.filter(a=>a.fixed===fixed).map(a=><div key={a.id} className={row}>
          <strong>{a.name} · {a.balance} {fixed?"owned":"available"}</strong>
          {admin && <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={()=>setAssetAction({asset:a,mode:"edit"})}><Pencil/> Edit</Button>
            <Button variant="destructive-outline" size="sm" disabled={busy} onClick={()=>setAssetAction({asset:a,mode:"delete"})}><Trash2/> Delete</Button>
          </div>}
          {admin && assetAction?.asset.id===a.id && <form key={assetAction.mode} className="surface-muted flex w-full flex-wrap items-end gap-3 rounded-lg p-4" onSubmit={e=>{
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const expected = assetAction.asset;
            if (assetAction.mode==="delete") {
              submit({kind:"asset_delete",assetId:a.id,expected});
            } else {
              submit({kind:"asset_edit",assetId:a.id,expected,changes:{
                name:form.get("name"),balance:Number(form.get("balance")),fixed:form.get("type")==="fixed",
              }});
            }
          }}>
            {assetAction.mode==="edit" ? <>
              <label className="grow text-sm">Asset name<Input required name="name" defaultValue={a.name} maxLength={100}/></label>
              <label className="text-sm">Quantity<Input className="w-28" type="number" required name="balance" min="0" max="2147483647" defaultValue={a.balance}/></label>
              <label className="text-sm">Asset type<Select name="type" defaultValue={fixed?"fixed":"consumable"}>
                <option value="consumable">Consumable</option>
                <option value="fixed">Fixed Asset</option>
              </Select></label>
              <Button type="submit" disabled={busy}>Save changes</Button>
            </> : <>
              <p className="w-full text-sm">Delete <strong>{a.name}</strong> and all {a.balance} units from {current.name}? Past activity will stay in Reports.</p>
              <Button type="submit" variant="destructive" disabled={busy}>Confirm delete</Button>
            </>}
            <Button variant="outline" disabled={busy} onClick={()=>setAssetAction(null)}>Cancel</Button>
          </form>}
        {!admin && a.balance>0 && <form className="flex flex-wrap gap-2" onSubmit={e=>{
          e.preventDefault(); const form = new FormData(e.currentTarget);
          submit({kind:"use",assetId:a.id,qty:Number(form.get("qty")),note:form.get("note")},e.currentTarget);
        }}>
          <Input className="w-24" name="qty" aria-label="Quantity used" type="number" min="1" max={a.balance} defaultValue={1} required/>
          <Input className="max-w-xs" name="note" placeholder="Used for" aria-label="Reason" required maxLength={100}/>
          <Button disabled={busy} type="submit">{fixed?"Log use":"Record use"}</Button>
        </form>}
      </div>)}
      </section>)}
      </div>
    </section>}
    {tab==="Bill History" && <section className={panel}>
      {bill ? <>
        <label className="mx-auto grid gap-1 text-sm font-semibold">Paper size
          <Select value={paper} onChange={e=>setPaper(e.target.value)}>
            <option value="80">Thermal · 80 mm</option>
            <option value="58">Thermal · 58 mm</option>
            <option value="letter">Letter · 8.5 × 11 in</option>
          </Select>
        </label>
        <div className="min-w-0 overflow-x-auto rounded-xl bg-black/5 p-4 dark:bg-black/25">
          <div ref={preview} className="mx-auto max-w-[8.5in] [&>article]:shadow-md">{receipt}</div>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={()=>window.print()}>Print bill</Button>
        <Button variant="outline" onClick={()=>setBillId("")}>Back to bill history</Button>
      </div></> : <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle icon={ReceiptText} title="Bill history" detail={current.name}/>
          <span className="rounded-xl bg-gradient-to-br from-slate-950 to-sky-900 px-4 py-3 text-sm font-bold text-white tabular-nums">{bills.length} {bills.length===1?"bill":"bills"} · {money(outletTotals(bills).income)}</span>
        </div>
        <div className="flex flex-wrap items-end gap-3 rounded-xl bg-canvas p-3 text-sm">
          <label className="min-w-0 grow">Search bills<Input type="search" placeholder="Bill number, cashier or product" value={billSearch} onChange={e=>setBillSearch(e.target.value)}/></label>
          <label>From<Input type="date" max={billTo} value={billFrom} onChange={e=>setBillFrom(e.target.value)}/></label>
          <label>To<Input type="date" min={billFrom} value={billTo} onChange={e=>setBillTo(e.target.value)}/></label>
          <Button variant="outline" onClick={()=>{setBillSearch("");setBillFrom("");setBillTo("");}}>Clear</Button>
        </div>
        {!bills.length && <EmptyState>No matching bills.</EmptyState>}
        <div className="grid min-w-0 grid-cols-1 gap-2">{bills.map(e=><div key={e.id} className={row}>
          <div className="min-w-0 basis-full sm:flex-1">
            <strong className="flex items-center gap-2"><ReceiptText className="size-4 text-primary"/>#{String(e.number).padStart(5,"0")}</strong>
            <p className="text-sm">{formatDateTime(e.created)} · {e.actor}</p>
            <p className="truncate text-sm text-subtle">{summarize(e)}</p>
          </div>
          <strong className="tabular-nums">{money(e.total)}</strong>
          <Button size="sm" variant="outline" onClick={()=>setBillId(e.id)}>View bill</Button>
        </div>)}</div>
      </>}
    </section>}
    {tab==="Reports" && <section className="grid min-w-0 grid-cols-1 gap-4">
        <div className="surface flex min-w-0 flex-wrap items-end gap-3 rounded-2xl p-4 text-sm sm:p-5">
          <div className="w-full"><SectionTitle icon={FileBarChart2} title="Reports" detail="Filter outlet activity and export records"/></div>
          <label>From<Input type="date" max={to} value={from} onChange={e=>setFrom(e.target.value)}/></label>
          <label>To<Input type="date" min={from} value={to} onChange={e=>setTo(e.target.value)}/></label>
          <Select aria-label="Activity" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">All activity</option>
            {Object.entries(labels).map(([key,value])=><option key={key} value={key}>{value}</option>)}
          </Select>
          <label className="min-w-0 grow">Search activity
            <Input type="search" placeholder="Reference, item, staff or note" value={activitySearch} onChange={e=>setActivitySearch(e.target.value)}/>
          </label>
          <Button variant="ghost" onClick={clearFilters}>Clear filters</Button>
          <div className="flex w-full flex-wrap items-center gap-3">
            <span className="mr-auto text-sm" aria-live="polite">{events.length} matching {events.length===1?"entry":"entries"}</span>
            <Button variant="outline" disabled={!!printing || invalidRange} onClick={()=>printReport("activity")}><Printer/>Print activity</Button>
            <Button disabled={invalidRange || !events.length} onClick={()=>exportActivity(current.name,events,
              `outlet-${current.id.slice(0,8)}-${filter || "activity"}-${from || "start"}-${to || "latest"}.csv`)}>
              <Download/>Export activity CSV
            </Button>
          </div>
        </div>
        <section className="grid min-w-0 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={heading}>{current.name} · {from || to ? "Selected period" : "All time"}</h2>
            {invalidRange ? <p role="alert">Check the date range.</p> :
              <Button className="h-auto min-h-10 whitespace-normal" disabled={!!printing} onClick={()=>printReport("finance")}>Income &amp; expenses · Print / Save PDF</Button>}
          </div>
          {statistics}
          {profit && <ProfitReport profit={profit} outlet={current} from={from} to={to}
            printing={!!printing} onPrint={()=>printReport("profit")}/>}
          {(filter || activityQuery) && <p className="text-xs text-subtle">Activity and search filters apply to the activity list, printout and CSV. Financial totals and the income and expenses PDF use dates only.</p>}
          <details className="surface rounded-xl p-4">
            <summary className="cursor-pointer font-semibold text-primary">Record an expense today</summary>
            <form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={e=>{
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              submit({kind:"expense",note:form.get("note"),amount:Number(form.get("amount"))},e.currentTarget);
            }}>
              <label className="grow">Description<Input name="note" required maxLength={100} placeholder="e.g. Delivery charge" /></label>
              <label>Amount (Rs)<Input name="amount" type="number" required step="0.01" min="0.01" /></label>
              <Button type="submit" disabled={busy}>Save expense</Button>
            </form>
          </details>
        </section>
        <div className={panel}>{report}</div>
    </section>}
  </>;
}
