"use client";

import { useEffect, useState, useTransition } from "react";
import { ChevronDown, Package, Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { PackageLine } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { LineItemsEditor, type EditorLine } from "../line-items-editor";
import { addCustomer, deletePackage, editProducts, findCustomers, makePending, saveDraft } from "./actions";

type Row = {extra:(Customer & {pendingAt:Date|null})[];id:string; version:string; customerId:string; number:number; name:string; customer:string; code:string; business:string|null;
  createdAt:Date; pendingAt:Date|null; lines:PackageLine[]};
type Customer = Awaited<ReturnType<typeof findCustomers>>[number];

function assignments(pkg:Row) {
  return [{id:pkg.customerId,label:[pkg.code,pkg.customer,pkg.business].filter(Boolean).join(" · "),pendingAt:pkg.pendingAt},...pkg.extra];
}
function pendingCount(pkg:Row) {
  return assignments(pkg).filter(c=>c.pendingAt).length;
}

function CustomerPicker({initial,exclude=[],multiple=false}:{initial?:Customer;exclude?:string[];multiple?:boolean}) {
  const [query,setQuery] = useState("");
  const [results,setOptions] = useState<Customer[] | null>(null);
  const [chosen,setChosen] = useState<Customer[]>([]);
  const options = results?.filter(c=>!exclude.includes(c.id) && !chosen.some(item=>item.id===c.id));
  const [selected,setSelected] = useState<Customer | undefined>(initial);
  useEffect(()=>{
    if (selected || query.trim().length<2) return;
    let live = true;
    const timer = setTimeout(async()=>{
      const rows = await findCustomers(query);
      if (live) setOptions(rows);
    },250);
    return ()=>{ live=false; clearTimeout(timer); };
  },[query,selected]);
  return <div className="relative grid content-start gap-1">
    <label htmlFor="package-customer">{multiple?"Customers (select at least one)":"Customer"}</label>
    {chosen.map(c=><div key={c.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1">
      <input type="hidden" name="customer" value={c.id}/>
      {c.label}<Button type="button" size="sm" variant="ghost" onClick={()=>setChosen(chosen.filter(item=>item.id!==c.id))}>Remove</Button>
    </div>)}
    {!multiple && <input type="hidden" name="customer" value={selected?.id ?? ""}/>}
    {selected ? <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1">
      {selected.label}<Button size="sm" variant="ghost" onClick={()=>{setSelected(undefined);setQuery("");setOptions(null);}}>Change</Button>
    </div> : <>
      <Input id="package-customer" autoComplete="off" placeholder={chosen.length?"Add another customer by name, phone or code":"Search name, phone or customer code"} value={query}
        onChange={e=>{setQuery(e.target.value);setOptions(null);}} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}/>
      {options && <div className="surface-raised absolute inset-x-0 top-full z-30 mt-1 grid max-h-56 overflow-auto rounded-lg p-2">
        {!options.length && <span>No active customers found.</span>}
        {options.map(c=><button key={c.id} type="button" className="rounded-md p-2 text-left hover:bg-accent" onClick={()=>{
          if (multiple) setChosen([...chosen,c]);
          else setSelected(c);
          setQuery(""); setOptions(null);
        }}>{c.label}</button>)}
      </div>}
    </>}
  </div>;
}

export function Packages({rows,manage}:{rows:Row[];manage:boolean}) {
  const [adding,setAdding] = useState<string|null>(null);
  const [editing,setEditing] = useState<{pkg:Row;lines:EditorLine[]} | null>(null);
  const [creating,setCreating] = useState(manage && !rows.length);
  const [busy,start] = useTransition();
  const [filter,setFilter] = useState("");
  const [query,setQuery] = useState("");
  const [notice,setNotice] = useState<{error?:string;message?:string}>({});
  function edit(pkg:Row) {
    start(async()=>{
      const products = await editProducts(pkg.lines.map(l=>l.productId));
      const lines = pkg.lines.map(l=>({
        product:products.find(p=>p.id===l.productId) ?? {id:l.productId,name:l.name,unit:l.unit,sku:"Unavailable",barcode:null,onHand:0,reserved:0,damaged:0,costPrice:0},
        quantity:String(l.quantity),unitCost:"",
      }));
      setEditing({pkg,lines}); setCreating(true); setNotice({});
      requestAnimationFrame(()=>document.getElementById("package-editor")?.scrollIntoView({block:"start"}));
    });
  }
  const shown = rows.filter(r=>(!filter || assignments(r).some(c=>filter===(c.pendingAt?"pending":"draft"))) &&
    ["PKG-"+r.number,r.name,r.customer,r.code,r.business,...r.extra.map(c=>c.label)].some(v=>v?.toLowerCase().includes(query.trim().toLowerCase())));
  return <div className="grid min-w-0 gap-4">
    <div className="flex flex-wrap items-center gap-3">
      <Input className="min-w-40 flex-1" placeholder="Search package or customer" aria-label="Search packages" value={query} onChange={e=>setQuery(e.target.value)}/>
      <Select aria-label="Package status" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="">All statuses</option><option value="draft">Draft</option><option value="pending">Pending</option>
      </Select>
      {manage && <Button disabled={busy} onClick={()=>{setEditing(null);setCreating(!creating);setNotice({});}}>{creating?"Close":<><Plus/>New package</>}</Button>}
    </div>
    {(notice.error || notice.message) && <p role="status" className={notice.error?"text-destructive":"text-success"}>{notice.error || notice.message}</p>}
    {creating && manage && <form key={editing?.pkg.id ?? "new"} id="package-editor" className="surface scroll-mt-20 grid gap-5 rounded-xl p-5" onSubmit={e=>{
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      start(async()=>{
        if (editing && pendingCount(editing.pkg)>0 && !window.confirm("Update this pending package and adjust warehouse stock by the difference?")) return;
        const result = await saveDraft(form,editing?{id:editing.pkg.id,version:editing.pkg.version}:undefined);
        setNotice(result);
        if (!result.error) {setEditing(null);setCreating(false);setFilter("");setQuery("");}
      });
    }}>
      <h2 className="text-lg font-bold">{editing?"Edit PKG-"+editing.pkg.number:"New package"}</h2>
      {editing && pendingCount(editing.pkg)>0 && <p className="text-sm text-subtle">Quantities are per customer. Stock changes apply to all {pendingCount(editing.pkg)} pending customers.</p>}
      <div className="grid gap-4 text-sm font-medium sm:grid-cols-2">
        <label className="grid gap-1">Package name<Input name="name" defaultValue={editing?.pkg.name} required maxLength={100} placeholder="e.g. Monthly essentials"/></label>
        <CustomerPicker multiple={!editing} exclude={editing?.pkg.extra.map(c=>c.id)} initial={editing ? {id:editing.pkg.customerId,label:[editing.pkg.code,editing.pkg.customer,editing.pkg.business].filter(Boolean).join(" · ")} : undefined}/>
      </div>
      <LineItemsEditor formId="package-editor" mode="load" showCost={false} initial={editing?.lines}
        alreadyDeducted={editing && pendingCount(editing.pkg)>0?Object.fromEntries(editing.pkg.lines.map(l=>[l.productId,l.quantity])):undefined}/>
      <Button disabled={busy} className="justify-self-end" type="submit">{editing?"Save changes":"Save draft"}</Button>
    </form>}
    {!shown.length && !creating && <p className="surface rounded-xl p-6 text-center text-subtle">No matching packages.</p>}
    {shown.map(pkg=><details id={"package-"+pkg.id} key={pkg.id} className="surface group scroll-mt-20 rounded-xl">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <Package className="size-5 shrink-0 text-primary"/>
        <div className="min-w-0 flex-1">
          <strong>PKG-{pkg.number} · {pkg.name}</strong>
          <p className="text-sm text-subtle">{[pkg.code,pkg.customer,pkg.business].filter(Boolean).join(" · ")}</p>
          {pkg.extra.map(c=><p key={c.id} className="text-sm text-subtle">{c.label}</p>)}
          <small>{pkg.lines.length} products · {formatDateTime(pkg.pendingAt ?? pkg.createdAt)}</small>
        </div>
        <Badge variant={pendingCount(pkg)?"warning":"muted"}>{pendingCount(pkg) ? pendingCount(pkg)+"/"+(pkg.extra.length+1)+" Pending":"Draft"}</Badge>
        <ChevronDown className="size-4 group-open:rotate-180"/>
      </summary>
      <div className="grid gap-3 border-t border-border p-4">
        {pkg.lines.map(l=><div key={l.productId} className="flex justify-between gap-3 text-sm"><span>{l.name}</span><b>{formatQty(l.quantity,l.unit)}</b></div>)}
        {manage && !creating && adding===pkg.id && <form className="grid gap-3 text-sm" onSubmit={e=>{
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          start(async()=>{
            const result = await addCustomer(pkg.id,pkg.version,form);
            setNotice(result);
            if (!result.error) setAdding(null);
          });
        }}>
          <CustomerPicker exclude={[pkg.customerId,...pkg.extra.map(c=>c.id)]}/>
          <p className="text-subtle">Adds this customer as a draft. Mark them pending to deduct stock.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={()=>setAdding(null)}>Cancel</Button>
            <Button type="submit" disabled={busy}>Save customer</Button>
          </div>
        </form>}
        {manage && <div className="flex flex-wrap justify-end gap-2">
          {adding!==pkg.id && <Button variant="outline" size="sm" disabled={busy || creating} onClick={()=>{setAdding(pkg.id);setNotice({});}}><Plus/> Add customer</Button>}
          <Button variant="outline" size="sm" disabled={busy || creating} onClick={()=>edit(pkg)}><Pencil/> Edit</Button>
          <Button variant="destructive-outline" size="sm" disabled={busy || creating} onClick={()=>{
            if (!window.confirm("Delete PKG-"+pkg.number+" ("+pkg.name+")? "+(pendingCount(pkg)?"Stock will be restored for all pending customers.":"This draft will be removed."))) return;
            start(async()=>setNotice(await deletePackage(pkg.id,pkg.version)));
          }}><Trash2/> Delete</Button>
        </div>}
        <strong className="text-sm">Customers · quantities above apply per customer</strong>
        {assignments(pkg).map(c=><div key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2 text-sm">
          <span>{c.label}</span>
          {c.pendingAt ? <Badge variant="warning">Pending · {formatDateTime(c.pendingAt)}</Badge> :
            <div className="flex items-center gap-2"><Badge variant="muted">Draft</Badge>
            {manage && <Button size="sm" disabled={busy || creating} onClick={()=>{
              if (!window.confirm("Mark PKG-"+pkg.number+" pending for "+c.label+" and deduct one set of the listed products?")) return;
              start(async()=>setNotice(await makePending(pkg.id,pkg.version,c.id)));
            }}>Mark pending &amp; deduct stock</Button>}</div>}
        </div>)}
      </div>
    </details>)}
  </div>;
}
