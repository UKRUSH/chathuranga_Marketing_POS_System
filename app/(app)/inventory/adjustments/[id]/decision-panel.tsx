"use client";

import { useState, useTransition } from "react";
import { CircleCheck, CircleX, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { approveAdjustment, rejectAdjustment } from "../actions";

export function DecisionPanel({ id, canDecide, reasonBlocked }: { id: string; canDecide: boolean; reasonBlocked?: string }) {
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const [which, setWhich] = useState<"approve" | "reject" | null>(null);

  function decide(kind: "approve" | "reject") {
    setWhich(kind);
    start(async () => {
      const result = kind === "approve" ? await approveAdjustment(id, note) : await rejectAdjustment(id, note);
      if (result.status === "error") toast.error(result.message);
      else toast.success(result.message);
    });
  }

  return (
    <Card className="animate-in border-primary/30">
      <CardHeader>
        <CardTitle>Decision</CardTitle>
        <CardDescription>
          {canDecide ? "Approving changes the stock immediately. Rejecting needs a reason." : reasonBlocked}
        </CardDescription>
      </CardHeader>
      {canDecide && (
        <CardContent className="grid gap-3">
          <label htmlFor="decision-note" className="text-sm font-semibold">
            Note <span className="font-normal text-subtle">(required to reject)</span>
          </label>
          <Textarea id="decision-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Checked the shelf — confirmed" />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="destructive-outline" onClick={() => decide("reject")} disabled={pending}>
              {pending && which === "reject" ? <LoaderCircle className="animate-spin" /> : <CircleX />} Reject
            </Button>
            <Button onClick={() => decide("approve")} disabled={pending}>
              {pending && which === "approve" ? <LoaderCircle className="animate-spin" /> : <CircleCheck />} Approve &amp; update stock
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  );
}
