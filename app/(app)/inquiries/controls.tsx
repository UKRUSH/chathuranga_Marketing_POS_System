"use client";

import { useEffect, useState, useTransition } from "react";
import { Plus, Check, RotateCcw, MapPin, Wrench, Repeat, PackageCheck, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { formatPhone } from "@/lib/phone";
import { changeStatus, findRegistered, loadServiceContext, saveInquiry, saveServiceInquiry, serviceStep } from "./actions";
import { formatDate } from "@/lib/format";

type Customer = Awaited<ReturnType<typeof findRegistered>>[number];
type Context = NonNullable<Awaited<ReturnType<typeof loadServiceContext>>>;
function label(c: Customer) {
  return [c.code, c.name, c.shop, formatPhone(c.phone)].filter(Boolean).join(" / ");
}

export function NewInquiry() {
  const [open,setOpen] = useState(false);
  const [customer,setCustomer] = useState<Customer | null>(null);
  const [query,setQuery] = useState("");
  const [matches,setMatches] = useState<Customer[] | null>(null);
  const [busy,start] = useTransition();
  const [kind,setKind] = useState<"damage"|"general">("damage");
  const [context,setContext] = useState<Context | null>(null);
  const [orderId,setOrderId] = useState("");
  const [picked,setPicked] = useState<Record<string,string>>({});
  const [action,setAction] = useState<"replace"|"repair">("replace");
  useEffect(()=>{
    if (!customer) return;
    let live = true;
    loadServiceContext(customer.id).then(c=>{ if (live) setContext(c); }).catch(()=>toast.error("Could not load the customer's orders."));
    return ()=>{ live = false; };
  },[customer]);
  useEffect(()=>{
    if (!open || customer || query.trim().length < 2) return;
    let live = true;
    const timer = setTimeout(async()=>{
      try {
        const rows = await findRegistered(query);
        if (live) setMatches(rows);
      } catch {
        if (live) toast.error("Customer search failed. Try again.");
      }
    },250);
    return ()=>{ live = false; clearTimeout(timer); };
  },[open,customer,query]);

  function pickCustomer(c: Customer | null) {
    setCustomer(c);
    setContext(null);
    setOrderId("");
    setPicked({});
  }
  function close() {
    pickCustomer(null);
    setQuery("");
    setMatches(null);
    setOpen(false);
  }

  if (!open) return <Button className="justify-self-end" onClick={()=>setOpen(true)}><Plus/> New inquiry</Button>;
  return <form className="surface grid gap-4 rounded-xl p-5 text-sm" onSubmit={e=>{
    e.preventDefault();
    if (!customer || busy) return;
    const data = new FormData(e.currentTarget);
    if (kind==="damage") {
      const lines = Object.entries(picked).filter(([,q])=>q!=="").map(([orderItemId,q])=>({orderItemId,quantity:Number(q)}));
      if (!orderId || !lines.length) return void toast.error("Choose the order and tick the damaged products.");
      if (lines.some(l=>!(l.quantity>0))) return void toast.error("Enter how many of each product are damaged.");
      start(async()=>{
        try {
          const result = await saveServiceInquiry({customerId:customer.id,orderId,action,details:String(data.get("details")??""),lines});
          if ("error" in result) return void toast.error(result.error);
          close();
          toast.success((action==="replace"?"Replacement booked. ":"Repair booked. ")+result.note);
        } catch { toast.error("Unable to save. Check your connection."); }
      });
      return;
    }
    start(async()=>{
      try {
        const error = await saveInquiry(data);
        if (error) return void toast.error(error);
        close();
        toast.success("Inquiry saved.");
      } catch { toast.error("Unable to save. Check your connection."); }
    });
  }}>
    <h2 className="text-lg font-bold">New inquiry</h2>
    <fieldset disabled={busy} className="grid min-w-0 gap-4">
      <div className="grid gap-2">
        <span className="font-semibold">Registered customer</span>
        {customer ? <div className="surface-muted flex flex-wrap items-center justify-between gap-2 rounded-lg p-3">
          <input type="hidden" name="customerId" value={customer.id}/>
          {label(customer)}
          <Button variant="outline" size="sm" onClick={()=>pickCustomer(null)}>Change</Button>
        </div> : <>
          <Input aria-label="Registered customer" autoComplete="off" placeholder="Search by name, shop, phone or customer code"
            value={query} onChange={e=>{setMatches(null);setQuery(e.target.value);}}
            onKeyDown={e=>{if(e.key==="Enter") e.preventDefault();}}/>
          {query.trim().length>=2 && <div className="grid max-h-56 overflow-auto rounded-lg border border-border p-2">
            {!matches ? "Searching..." : !matches.length ? "No active registered customers found." :
              matches.map(c=><button key={c.id} type="button" className="rounded-md p-2 text-left hover:bg-accent"
                onClick={()=>{pickCustomer(c);setQuery("");setMatches(null);}}>{label(c)}</button>)}
          </div>}
        </>}
      </div>
      {customer && <div className="grid gap-2">
        <span className="font-semibold">Type</span>
        <div className="flex flex-wrap gap-2">
          {([["damage","Damaged product"],["general","General question"]] as const).map(([k,l])=>
            <Button key={k} type="button" size="sm" variant={kind===k?"primary":"outline"} onClick={()=>setKind(k)}>{l}</Button>)}
        </div>
      </div>}
      {customer && <p className="flex items-center gap-2 text-sm">
        <MapPin className="size-4 text-primary" aria-hidden/>
        {!context ? "Loading route..." : context.route ? <>Route <strong>{context.route.code} / {context.route.name}</strong>
          <span className="text-subtle">· next visit {context.route.next ? formatDate(context.route.next) : "not booked yet"}</span></>
          : <span className="text-destructive">No route — put the customer on a route first.</span>}
      </p>}
      {customer && kind==="damage" && context && <>
        <label className="grid gap-1 font-medium">Order
          <Select value={orderId} onChange={e=>{setOrderId(e.target.value);setPicked({});}}>
            <option value="">{context.orders.length?"Select the order":"No delivered orders"}</option>
            {context.orders.map(o=><option key={o.id} value={o.id}>{o.number} · {formatDate(o.date)}{o.package?" · "+o.package:""}</option>)}
          </Select>
        </label>
        {orderId && <div className="grid gap-1">
          <span className="font-medium">Damaged products</span>
          {context.orders.find(o=>o.id===orderId)?.items.map(item=>{
            const on = item.id in picked;
            return <label key={item.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-2.5">
              <input type="checkbox" checked={on} onChange={e=>setPicked(p=>{const n={...p}; if(e.target.checked) n[item.id]=item.delivered<=1?"1":""; else delete n[item.id]; return n;})}/>
              <span className="min-w-0 flex-1"><strong>{item.name}</strong> <span className="font-mono text-xs text-subtle">{item.sku}</span>
                <span className="block text-xs text-subtle">Delivered {item.delivered} {item.unit}</span></span>
              {on && <Input aria-label={"Damaged quantity of "+item.name} inputMode="decimal" className="w-24" value={picked[item.id]}
                onChange={e=>setPicked(p=>({...p,[item.id]:e.target.value}))} placeholder="Qty"/>}
            </label>;
          })}
        </div>}
        <div className="grid gap-2">
          <span className="font-medium">What will we do?</span>
          <div className="grid gap-2 sm:grid-cols-2">
            {([["replace",Repeat,"Give a new product","A no-charge replacement goes on the next route visit. The team hands over the new one and returns the old one to the warehouse (damaged stock)."],
              ["repair",Wrench,"Repair it","The team brings it back on the next visit, the office fixes it, and the team gives it back on the visit after that."]] as const).map(([k,Icon,title,hint])=>
              <label key={k} className="flex cursor-pointer items-start gap-2 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
                <input type="radio" name="service-action" className="mt-1" checked={action===k} onChange={()=>setAction(k)}/>
                <span className="grid"><strong className="flex items-center gap-1.5"><Icon className="size-4 text-primary" aria-hidden/>{title}</strong><span className="text-xs text-subtle">{hint}</span></span>
              </label>)}
          </div>
        </div>
        <label className="grid gap-1 font-medium">Notes<Textarea name="details" maxLength={3000} rows={3} placeholder="What is wrong with it? (optional)"/></label>
      </>}
      {kind==="general" && <>
      <label className="grid gap-1 font-medium">Subject<Input name="subject" required maxLength={120} placeholder="What does the customer need?"/></label>
      <label className="grid gap-1 font-medium">Details<Textarea name="details" required maxLength={3000} rows={4} placeholder="Record the question and any follow-up needed."/></label>
      </>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={close}>Cancel</Button>
        <Button type="submit" disabled={!customer || busy || (kind==="damage" && !context?.route)}>{busy?"Saving...":"Save inquiry"}</Button>
      </div>
    </fieldset>
  </form>;
}

export function StatusButton({id,resolved}:{id:string;resolved:boolean}) {
  const [busy,start] = useTransition();
  return <Button size="sm" variant="outline" disabled={busy} onClick={()=>start(async()=>{
    try {
      const error = await changeStatus(id,!resolved);
      if (error) toast.error(error);
      else toast.success(resolved?"Inquiry reopened.":"Inquiry resolved.");
    } catch { toast.error("Could not change the inquiry status."); }
  })}>{resolved?<><RotateCcw/> Reopen</>:<><Check/> Resolve</>}</Button>;
}

const STEP_LABEL = { collected: "Brought back from customer", repaired: "Fixed", returned: "Given back to customer", warehouse: "Returned to warehouse" } as const;

/** One step of a repair (team: collected / returned · office: repaired). */
export function ServiceStepButton({ id, step, variant = "outline" }: { id: string; step: keyof typeof STEP_LABEL; variant?: "outline" | "primary" }) {
  const [busy, start] = useTransition();
  const Icon = step === "collected" || step === "warehouse" ? PackageCheck : step === "repaired" ? Wrench : Undo2;
  return <Button size="sm" variant={variant} disabled={busy} onClick={() => {
    if (!window.confirm(STEP_LABEL[step] + "?")) return;
    start(async () => {
      try {
        const error = await serviceStep(id, step);
        if (error) toast.error(error);
        else toast.success(STEP_LABEL[step] + ".");
      } catch { toast.error("Could not save. Check your connection."); }
    });
  }}><Icon /> {STEP_LABEL[step]}</Button>;
}
