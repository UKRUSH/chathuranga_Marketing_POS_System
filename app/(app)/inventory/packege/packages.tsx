"use client";

import { useState, useTransition } from "react";
import { ChevronDown, Package, Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type { PackageLine } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { LineItemsEditor, type EditorLine } from "../line-items-editor";
import { deletePackage, editProducts, savePackage } from "./actions";

type Row = {id:string; version:string; number:number; name:string; locked:boolean; createdAt:Date; lines:PackageLine[]};

export function Packages({rows,manage}:{rows:Row[];manage:boolean}) {
  const [editing,setEditing] = useState<{pkg:Row;lines:EditorLine[]} | null>(null);
  const [creating,setCreating] = useState(manage && !rows.length);
  const [busy,start] = useTransition();
  const [query,setQuery] = useState("");
  const [notice,setNotice] = useState<{error?:string;message?:string}>({});
  function edit(pkg:Row) {
    start(async()=>{
      const products = await editProducts(pkg.lines.map(l=>l.productId));
      const lines = pkg.lines.map(l=>({
        product:products.find(p=>p.id===l.productId) ?? {id:l.productId,name:l.name,unit:l.unit,sku:"Unavailable",barcode:null,onHand:0,reserved:0,damaged:0,costPrice:0,sellingPrice:0,minSellingPrice:null},
        quantity:String(l.quantity),unitCost:"",
      }));
      setEditing({pkg,lines}); setCreating(true); setNotice({});
      requestAnimationFrame(()=>document.getElementById("package-editor")?.scrollIntoView({block:"start"}));
    });
  }
  const shown = rows.filter(r=>["PKG-"+r.number,r.name,...r.lines.map(l=>l.name)].some(v=>v.toLowerCase().includes(query.trim().toLowerCase())));
  return <div className="grid min-w-0 gap-4">
    <div className="flex flex-wrap items-center gap-3">
      <Input className="min-w-40 flex-1" placeholder="Search package or product" aria-label="Search packages" value={query} onChange={e=>setQuery(e.target.value)}/>
      {manage && <Button disabled={busy} onClick={()=>{setEditing(null);setCreating(!creating);setNotice({});}}>{creating?"Close":<><Plus/>New package</>}</Button>}
    </div>
    {(notice.error || notice.message) && <p role="status" className={notice.error?"text-destructive":"text-success"}>{notice.error || notice.message}</p>}
    {creating && manage && <form key={editing?.pkg.id ?? "new"} id="package-editor" className="surface scroll-mt-20 grid gap-5 rounded-xl p-5" onSubmit={e=>{
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      start(async()=>{
        const result = await savePackage(form,editing?{id:editing.pkg.id,version:editing.pkg.version}:undefined);
        setNotice(result);
        if ("message" in result) {setEditing(null);setCreating(false);setQuery("");}
      });
    }}>
      <h2 className="text-lg font-bold">{editing?"Edit PKG-"+editing.pkg.number:"New package"}</h2>
      <div className="grid gap-4 text-sm font-medium">
        <label className="grid gap-1">Package name<Input name="name" defaultValue={editing?.pkg.name} required maxLength={100} placeholder="e.g. Monthly essentials"/></label>
      </div>
      <LineItemsEditor formId="package-editor" mode="package" showCost={false} initial={editing?.lines}/>
      <Button disabled={busy} className="justify-self-end" type="submit">{editing?"Save changes":"Save package"}</Button>
    </form>}
    {!shown.length && !creating && <p className="surface rounded-xl p-6 text-center text-subtle">No matching packages.</p>}
    {shown.map(pkg=><details id={"package-"+pkg.id} key={pkg.id} className="surface group scroll-mt-20 rounded-xl">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <Package className="size-5 shrink-0 text-primary"/>
        <div className="min-w-0 flex-1">
          <strong>PKG-{pkg.number} · {pkg.name}</strong>
          <small>{pkg.lines.length} products · {formatDateTime(pkg.createdAt)}</small>
        </div>
        {pkg.locked && <Badge variant="muted">Stock history (read only)</Badge>}
        <ChevronDown className="size-4 group-open:rotate-180"/>
      </summary>
      <div className="grid gap-3 border-t border-border p-4">
        {pkg.lines.map(l=><div key={l.productId} className="flex justify-between gap-3 text-sm"><span>{l.name}</span><b>{formatQty(l.quantity,l.unit)}</b></div>)}
        {manage && !pkg.locked && <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm" disabled={busy || creating} onClick={()=>edit(pkg)}><Pencil/> Edit</Button>
          <Button variant="destructive-outline" size="sm" disabled={busy || creating} onClick={()=>{
            if (!window.confirm("Delete PKG-"+pkg.number+" ("+pkg.name+")?")) return;
            start(async()=>setNotice(await deletePackage(pkg.id,pkg.version)));
          }}><Trash2/> Delete</Button>
        </div>}
      </div>
    </details>)}
  </div>;
}
