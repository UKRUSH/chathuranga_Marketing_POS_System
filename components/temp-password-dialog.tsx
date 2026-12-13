"use client";

import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

/** Shows a generated temporary password exactly once, with a copy button. */
export function TempPasswordDialog({
  credentials,
  onClose,
}: {
  credentials: { username: string; tempPassword: string } | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!credentials) return;
    try {
      await navigator.clipboard.writeText(`Username: ${credentials.username}\nTemporary password: ${credentials.tempPassword}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Dialog
      open={!!credentials}
      onClose={onClose}
      title="Temporary password"
      description="Give these details to the employee. They must choose their own password at first sign-in."
    >
      {credentials && (
        <div className="grid gap-4">
          <div className="surface-muted grid gap-3 rounded-lg p-4">
            <div className="grid gap-0.5">
              <span className="text-xs font-semibold text-subtle">Username</span>
              <span className="font-mono text-base font-bold">{credentials.username}</span>
            </div>
            <div className="grid gap-0.5">
              <span className="text-xs font-semibold text-subtle">Temporary password</span>
              <span className="flex items-center gap-2 font-mono text-lg font-bold tracking-wider select-all">
                <KeyRound className="size-4 text-primary" aria-hidden />
                {credentials.tempPassword}
              </span>
            </div>
          </div>
          <Alert variant="warning">This password is shown only once and is not stored anywhere readable.</Alert>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={copy}>
              {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy details"}
            </Button>
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
