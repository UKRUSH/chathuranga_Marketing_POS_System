"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Plus, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { TR, TD } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
import { formatQty } from "@/lib/products";
import type { orderPackageOptions } from "@/lib/inventory-packages";
import type { SampleCustomer } from "@/lib/db/schema";
import { documents, findCustomers, submitSample } from "./actions";

export function SampleRow({id,settled,status,number,initialOpen,cells,children}:{
  id:string; settled:boolean; status:"issued"|"returned"|"free"|"first"|"used"; number:number; initialOpen:boolean; cells:React.ReactNode; children:React.ReactNode;
}) {
  const [open,setOpen] = useState(initialOpen);
  const {busy,submit} = useSubmission();
  const panelId = "sample-details-"+number;
  return <>
    <TR className={open?"bg-primary/5":undefined}>
      {cells}
      <TD className="text-right">
        <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" aria-expanded={open} aria-controls={open?panelId:undefined}
          aria-label={(open?"Close":"View")+" details for SMP-"+number} onClick={()=>setOpen(!open)}>
          {open?"Close":"Details"} <ChevronDown className={open?"rotate-180":undefined}/>
        </Button>
        {status!=="first" && status!=="used" && <Button variant="destructive-outline" size="sm" disabled={busy || !settled} title={settled?undefined:"Assign a delivered order and settle all payments first."}
          aria-label={"Delete sample SMP-"+number} onClick={()=>submit({action:"delete",id,status},
            "Delete SMP-"+number+"? This will remove the sample without returning any products to inventory.")}>
          <Trash2/> Delete
        </Button>}
        </div>
      </TD>
    </TR>
    {open && <TR>
      <TD colSpan={7} className="whitespace-normal">
        <div id={panelId} className="grid min-w-0 gap-4 py-2 text-left">{children}</div>
      </TD>
    </TR>}
  </>;
}

type Docs = Awaited<ReturnType<typeof documents>>;
type Command = Parameters<typeof submitSample>[0];

function useSubmission() {
  const [busy,start] = useTransition();
  const router = useRouter();
  function submit(cmd:Command,question:string,done?:()=>void) {
    if (busy || !window.confirm(question)) return;
    start(async()=>{
      try {
        const result = await submitSample(cmd);
        if ("error" in result) return void toast.error(result.error);
        toast.success("SMP-"+result.number+(cmd.action==="delete"?" deleted. Stock unchanged.":" saved."));
        if (cmd.action==="delete" && new URLSearchParams(window.location.search).get("id")===cmd.id) router.replace("/samples");
        done?.();
        if (cmd.action==="issue") router.push("/samples?id="+cmd.id);
      } catch { toast.error("Could not confirm the change. Refresh the list before retrying."); }
    });
  }
  return {busy,submit};
}

function OrderSelect({docs,value,onChange}:{docs:Docs;value:string;onChange:(id:string)=>void}) {
  return <Select value={value} onChange={e=>onChange(e.target.value)} aria-label="Order ID">
    <option value="">Select order ID</option>
    {docs.map(d=><option key={d.id} value={d.id}>
      {d.number} / Outstanding {formatMoney(d.remaining)}
    </option>)}
  </Select>;
}

export function IssueForm({packages}:{packages:Awaited<ReturnType<typeof orderPackageOptions>>}) {
  const [id,setId] = useState("");
  const [query,setQuery] = useState("");
  const [results,setResults] = useState<SampleCustomer[]|null>(null);
  const [customer,setCustomer] = useState<SampleCustomer|null>(null);
  const [packageId,setPackage] = useState("");
  const [order,setOrder] = useState("");
  const [docs,setDocs] = useState<Docs|null>(null);
  const {busy,submit} = useSubmission();
  const pkg = packages.find(p=>p.id===packageId);
  useEffect(()=>{
    if (!id || customer || query.trim().length<2) return;
    let live = true;
    const timer = setTimeout(async()=>{
      try {
        const rows = await findCustomers(query);
        if (live) setResults(rows);
      } catch { if (live) toast.error("Customer search failed."); }
    },250);
    return ()=>{live=false; clearTimeout(timer);};
  },[customer,query,id]);
  useEffect(()=>{
    if (!customer) return;
    let live = true;
    documents(customer.id).then(rows=>{if (live) setDocs(rows);}).catch(()=>{if(live) toast.error("Unable to load orders.");});
    return ()=>{live=false;};
  },[customer]);
  function clear() {
    setCustomer(null); setOrder(""); setDocs(null); setResults(null); setQuery("");
  }
  function close() {clear();setId("");setPackage("");}
  if (!id) return <Button className="justify-self-start" onClick={()=>setId(crypto.randomUUID())}><Plus/> Issue sample</Button>;
  return <fieldset disabled={busy} className="surface grid min-w-0 gap-4 rounded-xl p-5 text-sm">
    <h2 className="text-lg font-bold">Issue a sample package</h2>
    <div className="grid gap-5 md:grid-cols-2">
      <div className="grid content-start gap-2">
        <strong>Registered customer</strong>
        {customer ? <>
          <div className="surface-muted grid gap-1 rounded-lg p-3">
            <b>{customer.code} / {customer.name} {customer.shop}</b>
            <span>{customer.phone} {customer.phone2}</span>
            <span>{customer.address || "No address"}</span>
            <span>{customer.routeCode} {customer.route || "No assigned route"} {customer.area}</span>
            <Button size="sm" className="justify-self-start" variant="outline" onClick={clear}>Change customer</Button>
          </div>
          <strong>Order ID (optional)</strong>
          {docs===null ? "Loading orders..." : docs.length ? <OrderSelect docs={docs} value={order} onChange={setOrder}/> : "No unassigned orders."}
        </> : <>
          <Input placeholder="Search name, shop, phone or code" aria-label="Registered customer" value={query}
            onChange={e=>{setQuery(e.target.value);setResults(null);}}/>
          {query.trim().length>=2 && <div className="grid max-h-56 overflow-auto rounded-lg border border-border p-2">
            {!results?"Searching...":!results.length?"No matching customers.":results.map(c=>
              <button key={c.id} className="rounded-md p-2 text-left hover:bg-accent" onClick={()=>setCustomer(c)}>
                {c.code} / {c.name} {c.shop} / {c.phone}
              </button>)}
          </div>}
        </>}
      </div>
      <div className="grid content-start gap-2">
        <strong>Inventory package</strong>
        <Select aria-label="Inventory package" value={packageId} onChange={e=>setPackage(e.target.value)}>
          <option value="">{packages.length?"Select package":"Create a package in Inventory first"}</option>
          {packages.map(p=><option key={p.id} value={p.id}>PKG-{p.number} / {p.name}</option>)}
        </Select>
        {pkg?.lines.map(l=><div key={l.productId} className="flex justify-between gap-3 border-b border-border py-2">
          <span>{l.name}</span><b>{formatQty(l.quantity,l.unit)}</b>
        </div>)}
      </div>
    </div>
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="outline" onClick={close}>Cancel</Button>
      <Button disabled={!customer || !pkg || !docs || busy} onClick={()=>customer && pkg && submit({
        action:"issue",id,customerId:customer.id,packageId:pkg.id,version:pkg.version,orderId:order || undefined,
      },"Issue "+pkg.name+" to "+customer.name+" and deduct the listed products from warehouse stock?",close)}>Issue &amp; deduct stock</Button>
    </div>
  </fieldset>;
}

export function AssignOrder({id,customerId}:{id:string;customerId:string}) {
  const [docs,setDocs]=useState<Docs|null>(null);
  const [order,setOrder]=useState("");
  const {busy,submit}=useSubmission();
  useEffect(()=>{
    let live=true;
    documents(customerId).then(rows=>{if(live)setDocs(rows);}).catch(()=>toast.error("Unable to load orders."));
    return ()=>{live=false;};
  },[customerId]);
  if (!docs) return <p>Loading orders...</p>;
  if (!docs.length) return <p>No unassigned orders for this customer.</p>;
  return <div className="flex flex-wrap items-center gap-2">
    <OrderSelect docs={docs} value={order} onChange={setOrder}/>
    <Button disabled={busy || !order} onClick={()=>submit({action:"assign",id,orderId:order},"Assign this order to the sample?")}>Assign order</Button>
  </div>;
}

export function SampleActions({id}:{id:string}) {
  const {busy,submit} = useSubmission();
  return <div className="flex justify-end border-t border-border pt-4">
    <Button variant="destructive-outline" disabled={busy}
      onClick={()=>submit({id,action:"returned"},"Return all received products to inventory?")}>
      <Undo2/> Return to inventory
    </Button>
  </div>;
}
