"use client";

import { useState, useTransition, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { TempPasswordDialog } from "@/components/temp-password-dialog";
import type { FormState } from "@/lib/validation";

/**
 * Runs a (bound) Server Action after an optional confirmation dialog, then shows the result
 * as a toast. If the action returns a temporary password it is shown in a one-time dialog.
 */
export function ActionButton({
  action,
  children,
  confirm,
  variant = "outline",
  size = "sm",
  className,
}: {
  action: () => Promise<FormState>;
  children: ReactNode;
  confirm?: { title: string; description: ReactNode; confirmLabel: string; destructive?: boolean };
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [credentials, setCredentials] = useState<{ username: string; tempPassword: string } | null>(null);

  function run() {
    startTransition(async () => {
      const result = await action();
      setConfirmOpen(false);
      if (result.status === "error") {
        toast.error(result.message ?? "Something went wrong.");
        return;
      }
      if (result.message) toast.success(result.message);
      if (result.data?.tempPassword) {
        setCredentials({ username: result.data.username, tempPassword: result.data.tempPassword });
      }
    });
  }

  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={className}
        disabled={pending}
        onClick={() => (confirm ? setConfirmOpen(true) : run())}
      >
        {pending && !confirm ? <LoaderCircle className="animate-spin" /> : null}
        {children}
      </Button>

      {confirm && (
        <Dialog open={confirmOpen} onClose={() => !pending && setConfirmOpen(false)} title={confirm.title} description={confirm.description}>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button variant={confirm.destructive ? "destructive" : "primary"} onClick={run} disabled={pending} autoFocus>
              {pending && <LoaderCircle className="animate-spin" />}
              {confirm.confirmLabel}
            </Button>
          </div>
        </Dialog>
      )}

      {credentials && <TempPasswordDialog credentials={credentials} onClose={() => setCredentials(null)} />}
    </>
  );
}
