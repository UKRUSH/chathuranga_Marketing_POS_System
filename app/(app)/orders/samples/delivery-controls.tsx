"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, LoaderCircle, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { sampleDelivered, sampleNotDelivered } from "./actions";

/** "Delivered" for a sample: asks who received it. */
export function MarkSampleDelivered({ id, number, customer }: { id: string; number: number; customer: string }) {
  const [open, setOpen] = useState(false);
  const [receiver, setReceiver] = useState(customer);
  const [busy, start] = useTransition();
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><CheckCircle2 /> Mark delivered</Button>
      <Dialog open={open} onClose={() => !busy && setOpen(false)} title={`SMP-${number} delivered`} description="Record who received the sample package.">
        <form
          className="grid gap-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const result = await sampleDelivered(id, receiver);
              if (result.status === "error") return void toast.error(result.message);
              toast.success(result.message);
              setOpen(false);
            });
          }}
        >
          <label className="grid gap-1">Received by<Input value={receiver} onChange={(e) => setReceiver(e.target.value)} maxLength={80} required autoFocus /></label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || receiver.trim().length < 2}>{busy && <LoaderCircle className="animate-spin" />} Save</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function UndoSampleDelivered({ id, number }: { id: string; number: number }) {
  const [busy, start] = useTransition();
  return (
    <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
      if (!window.confirm(`Take back "delivered" for SMP-${number}?`)) return;
      start(async () => {
        const result = await sampleNotDelivered(id);
        if (result.status === "error") toast.error(result.message);
        else toast.success(result.message);
      });
    }}><Undo2 /> Undo</Button>
  );
}
