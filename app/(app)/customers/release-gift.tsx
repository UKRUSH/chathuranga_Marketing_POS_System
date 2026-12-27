"use client";

import { Gift } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { submitSample } from "../samples/actions";

export function ReleaseGift({id,number}:{id:string;number:string}) {
  const [busy,start]=useTransition();
  return <Button disabled={busy} size="sm" onClick={()=>{
    if (!window.confirm("Issue the listed free package for "+number+" and deduct it from inventory?")) return;
    start(async()=>{
      try {
        const result=await submitSample({id,action:"reward"});
        if ("error" in result) toast.error(result.error);
        else toast.success("Free package issued for "+number);
      } catch { toast.error("Check release status before retrying."); }
    });
  }}><Gift/> Release free package</Button>;
}
