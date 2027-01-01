"use client";

import { useState, useTransition } from "react";
import { Ban, LoaderCircle, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { voidSale } from "../../pos/actions";

/** Void today's sale: a reason, and the team leader's approval unless you are the approver. */
export function VoidButton({ id, number, needsApproval, counter = false }: { id: string; number: string; needsApproval: boolean; counter?: boolean }) {
  const approver = counter ? "Admin" : "Team leader";
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [showApproval, setShowApproval] = useState(needsApproval);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit() {
    setError(null);
    start(async () => {
      const result = await voidSale(id, reason, showApproval ? { username, password } : null);
      if (result.status === "error") {
        setError(result.message ?? "Something went wrong.");
        if (result.data?.code === "approval") {
          setShowApproval(true);
          setPassword("");
        }
        return;
      }
      toast.success(result.message);
      setOpen(false);
    });
  }

  return (
    <>
      <Button variant="destructive-outline" size="sm" onClick={() => setOpen(true)}>
        <Ban /> Void
      </Button>
      <Dialog open={open} onClose={() => !pending && setOpen(false)} title={`Void ${number}?`} description={`The goods go back ${counter ? "to the warehouse" : "on the vehicle"} and the invoice is marked VOID. Only today's sales can be voided.`}>
        <div className="grid gap-4">
          {error && <Alert variant="error">{error}</Alert>}
          <Field id="void-reason" label="Reason" required>
            <Textarea id="void-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className="min-h-16" placeholder="e.g. Wrong product scanned" autoFocus />
          </Field>
          {showApproval && (
            <div className="grid gap-3 rounded-lg border border-warning/50 bg-warning/10 p-3">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="size-4" /> {approver} approval
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder={`${approver}'s username`} aria-label={`${approver} username`} autoComplete="off" autoCapitalize="none" />
                <Input value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Password" aria-label={`${approver} password`} autoComplete="off" />
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Keep sale
            </Button>
            <Button variant="destructive" onClick={submit} disabled={pending || reason.trim().length < 3 || (showApproval && (!username || !password))}>
              {pending && <LoaderCircle className="animate-spin" />} Void sale
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
