"use client";

import { useState, useTransition } from "react";
import { Check, LoaderCircle, Share2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { cancelOrder } from "../actions";

export function CancelOrderButton({ id, number, releasesStock }: { id: string; number: string; releasesStock: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  function submit() {
    start(async () => {
      const result = await cancelOrder(id, reason);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setOpen(false);
    });
  }
  return (
    <>
      <Button variant="destructive-outline" size="sm" onClick={() => setOpen(true)}>
        <XCircle /> Cancel order
      </Button>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={`Cancel ${number}?`}
        description={releasesStock ? "The reserved stock goes back to available. This can't be undone." : "This can't be undone."}
      >
        <div className="grid gap-4">
          <label htmlFor="cancel-reason" className="text-sm font-semibold">
            Reason <span className="text-destructive">*</span>
          </label>
          <Textarea id="cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} placeholder="e.g. Customer changed their mind" autoFocus />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Keep order
            </Button>
            <Button variant="destructive" onClick={submit} disabled={pending || reason.trim().length < 3}>
              {pending && <LoaderCircle className="animate-spin" />} Cancel order
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** Shares (phone share sheet) or copies a plain-text order confirmation. */
export function ShareOrderButton({ text, title }: { text: string; title: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Order summary copied — paste it into a message.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the text from the printed confirmation instead.");
    }
  }
  return (
    <Button variant="outline" size="sm" onClick={share}>
      {copied ? <Check /> : <Share2 />} Share
    </Button>
  );
}
