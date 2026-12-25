"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Barcode, Tags } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatQty } from "@/lib/products";
import { useFormAction } from "@/lib/use-form-action";
import { labelExistingStock } from "./barcode-actions";

/** "Label stock on hand": unit barcodes for stock that arrived before it had any. */
export function LabelStockDialog({
  productId,
  productName,
  unit,
  max,
}: {
  productId: string;
  productName: string;
  unit: string;
  /** Units on hand that came in without unit barcodes (pre-filled). */
  max: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Tags /> Label stock on hand
      </Button>
      {open && <LabelStockForm productId={productId} productName={productName} unit={unit} max={max} onClose={() => setOpen(false)} />}
    </>
  );
}

function LabelStockForm({
  productId,
  productName,
  unit,
  max,
  onClose,
}: {
  productId: string;
  productName: string;
  unit: string;
  max: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const action = useMemo(() => labelExistingStock.bind(null, productId), [productId]);
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};

  useEffect(() => {
    if (state.status === "success") {
      if (state.message) toast.success(state.message);
      router.refresh();
      onClose();
    }
  }, [state, onClose, router]);

  return (
    <Dialog
      open
      onClose={onClose}
      title="Label stock on hand"
      description={`Unit barcodes for ${productName} already in the warehouse. New deliveries get theirs automatically when their goods receipt is posted.`}
    >
      <form key={formKey} action={formAction} className="grid gap-4" noValidate>
        {state.status === "error" && state.message && !state.fieldErrors && <Alert variant="error">{state.message}</Alert>}
        <Field id="label-qty" label="Units to label" error={errors.quantity} hint={`Up to ${formatQty(max, unit)}: stock on hand that came in without unit barcodes`} required>
          <Input
            id="label-qty"
            name="quantity"
            inputMode="numeric"
            defaultValue={state.values?.quantity ?? String(max)}
            autoFocus
            required
            aria-invalid={!!errors.quantity}
          />
        </Field>
        <Field id="label-note" label="Note" hint="Optional, e.g. “Stock counted on 24 Dec”">
          <Input id="label-note" name="note" maxLength={200} defaultValue={state.values?.note ?? ""} />
        </Field>
        <p className="surface-muted flex items-start gap-3 rounded-lg p-3.5 text-xs text-subtle">
          <Barcode className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          The next free block of numbers is reserved. Existing blocks are never changed, so labels already stuck on stock stay valid.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <SubmitButton pending={pending} pendingText="Making…">
            <Tags /> Make barcodes
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
