"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { formatDate } from "@/lib/format";
import { monthlyCall } from "../actions";

type Props={
  id:string; date:string; month:string; childId?:string; first:boolean; phone:string;
  routes:{id:string;name:string;booked:boolean}[];
  packages:{key:string;name:string;contents:string}[];
  current:string; vehicles:{id:string;name:string;team:string}[]; originalVehicle?:string|null;
  samples:{id:string;number:number;name:string}[];
};

export function MonthlyCall({id,date,month,childId,first,phone,routes,packages,current,vehicles,originalVehicle,samples}:Props) {
  const [open,setOpen]=useState(false);
  const [route,setRoute]=useState(routes.length===1?routes[0].id:"");
  const [pack,setPack]=useState("");
  const [sample,setSample]=useState(samples.length===1?samples[0].id:"");
  const canSample=!childId && !first && samples.length>0;
  const [busy,start]=useTransition();
  const selected=routes.find(r=>r.id===route);
  const original=vehicles.find(v=>v.id===originalVehicle);
  const selectedPack=packages.find(p=>p.key===pack);
  const label=childId?"Change package":"Assign";
  function save(form:FormData){
    start(async()=>{
      const result=await monthlyCall(id,{status:"idle"},form);
      if(result.status==="error") {toast.error(result.message);return;}
      setOpen(false);
      const decision=form.get("decision");
      toast.success(childId?"Package changed":decision==="skip"?"Month skipped. A replacement month was added.":decision==="sample"?"Sample used for this month. Collect the payment only.":"Delivery assigned");
    });
  }
  return <>
    <Button size="sm" variant={childId?"outline":"primary"} onClick={()=>{setPack("");setOpen(true);}}>{label}</Button>
    <Dialog open={open} onClose={()=>!busy && setOpen(false)} title={label+" / "+formatDate(date)}
      description="Changes apply to this month only. The plan total stays the same.">
      <form action={save} className="grid gap-4 text-sm">
        <div className="flex flex-wrap justify-between gap-2 rounded-lg bg-primary/5 p-3">
          <strong>{selected?.name??"No route"}</strong>
          <a className="text-primary" href={"tel:"+phone}>Call {phone}</a>
        </div>
        {routes.length>1 && !childId?<label>Choose the route for this plan
          <Select name="route" value={route} onChange={e=>setRoute(e.target.value)}>
            <option value="">Select route</option>{routes.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
          </Select></label>:<input type="hidden" name="route" value={route}/>}
        {childId && <input type="hidden" name="childId" value={childId}/>}
        <input type="hidden" name="date" value={date}/>
        <input type="hidden" name="month" value={month}/>
        {!childId && <div className="grid gap-2">
          <strong>Delivery on {formatDate(date)}</strong>
          {selected?.booked?<span>Using the scheduled route visit.</span>:<>
            <span className="text-subtle">Assigning this delivery also schedules the route visit.</span>
            <label>Vehicle and crew
              <Select name="vehicle" defaultValue="">
                <option value="">{original?original.name+" / "+original.team+" (original)":"Use route vehicle"}</option>
                {vehicles.filter(v=>v.id!==original?.id).map(v=><option key={v.id} value={v.id}>{v.name} / {v.team}</option>)}
              </Select>
            </label>
          </>}
        </div>}
        {childId && <p>Current package: {current}</p>}
        {!first && <label>Package for this month
          <Select name="package" value={pack} onChange={e=>setPack(e.target.value)}>
            {packages.map(p=><option key={p.key} value={p.key}>{p.name}</option>)}
          </Select></label>}
        <p className="rounded-lg border border-border p-3 text-subtle">{selectedPack?.contents}</p>
        {canSample && <div className="grid gap-2 rounded-lg border border-success/30 bg-success/5 p-3">
          <strong>Customer uses a sample this month?</strong>
          <span className="text-subtle">No package is delivered. The sales rep only collects this month&apos;s payment.</span>
          <Select name="sample" value={sample} onChange={e=>setSample(e.target.value)} aria-label="Sample used">
            {samples.length>1 && <option value="">Select sample</option>}
            {samples.map(s=><option key={s.id} value={s.id}>SMP-{s.number} / {s.name}</option>)}
          </Select>
          <div className="flex justify-end">
            <Button type="submit" name="decision" value="sample" variant="outline" disabled={busy || !sample}
              onClick={e=>{if(!window.confirm("Use this sample for "+formatDate(date)+"? No delivery will be made this month."))e.preventDefault();}}>Use sample</Button>
          </div>
        </div>}
        <div className="flex justify-end gap-2">
          {!childId && <Button type="submit" name="decision" value="skip" variant="outline" disabled={busy}
            onClick={e=>{if(!window.confirm("Skip this month and add a replacement at the end of the plan? The total stays the same."))e.preventDefault();}}>Skip month</Button>}
          <Button type="submit" name="decision" value={childId?"replace":"included"} disabled={busy || (!childId && !route)}>
            {busy?"Saving...":childId?"Save package":"Yes, assign delivery"}
          </Button>
        </div>
      </form>
    </Dialog>
  </>;
}
