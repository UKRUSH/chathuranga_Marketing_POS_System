"use client";

import { useEffect, useState, useTransition } from "react";
import { Plus, Check, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { formatPhone } from "@/lib/phone";
import { changeStatus, findRegistered, saveInquiry } from "./actions";

type Customer = Awaited<ReturnType<typeof findRegistered>>[number];
function label(c: Customer) {
  return [c.code, c.name, c.shop, formatPhone(c.phone)].filter(Boolean).join(" / ");
}

export function NewInquiry() {
  const [open,setOpen] = useState(false);
  const [customer,setCustomer] = useState<Customer | null>(null);
  const [query,setQuery] = useState("");
  const [matches,setMatches] = useState<Customer[] | null>(null);
  const [busy,start] = useTransition();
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

  function close() {
    setCustomer(null);
    setQuery("");
    setMatches(null);
    setOpen(false);
  }

  if (!open) return <Button className="justify-self-end" onClick={()=>setOpen(true)}><Plus/> New inquiry</Button>;
  return <form className="surface grid gap-4 rounded-xl p-5 text-sm" onSubmit={e=>{
    e.preventDefault();
    if (!customer || busy) return;
    const data = new FormData(e.currentTarget);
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
          <Button variant="outline" size="sm" onClick={()=>setCustomer(null)}>Change</Button>
        </div> : <>
          <Input aria-label="Registered customer" autoComplete="off" placeholder="Search by name, shop, phone or customer code"
            value={query} onChange={e=>{setMatches(null);setQuery(e.target.value);}}
            onKeyDown={e=>{if(e.key==="Enter") e.preventDefault();}}/>
          {query.trim().length>=2 && <div className="grid max-h-56 overflow-auto rounded-lg border border-border p-2">
            {!matches ? "Searching..." : !matches.length ? "No active registered customers found." :
              matches.map(c=><button key={c.id} type="button" className="rounded-md p-2 text-left hover:bg-accent"
                onClick={()=>{setCustomer(c);setQuery("");setMatches(null);}}>{label(c)}</button>)}
          </div>}
        </>}
      </div>
      <label className="grid gap-1 font-medium">Subject<Input name="subject" required maxLength={120} placeholder="What does the customer need?"/></label>
      <label className="grid gap-1 font-medium">Details<Textarea name="details" required maxLength={3000} rows={4} placeholder="Record the question and any follow-up needed."/></label>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={close}>Cancel</Button>
        <Button type="submit" disabled={!customer || busy}>{busy?"Saving...":"Save inquiry"}</Button>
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
