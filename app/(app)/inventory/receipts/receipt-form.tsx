"use client";

import Link from "next/link";
import { CircleCheck, Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/lib/use-form-action";
import type { FormState } from "@/lib/validation";
import { LineItemsEditor, type EditorLine } from "../line-items-editor";

const FORM_ID = "receipt-form";

export type ReceiptDefaults = { supplierName: string; supplierReference: string; receivedOn: string; notes: string };

export function ReceiptForm({
  action,
  defaults,
  initialLines,
  maxDate,
  cancelHref,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  defaults: ReceiptDefaults;
  initialLines: EditorLine[];
  maxDate: string;
  cancelHref: string;
}) {
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};
  const v = (k: keyof ReceiptDefaults) => state.values?.[k] ?? defaults[k];

  return (
    <div className="grid gap-6">
      {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}

      <form key={formKey} id={FORM_ID} action={formAction} noValidate>
        <Card className="animate-in">
          <CardHeader>
            <CardTitle>Supplier delivery</CardTitle>
            <CardDescription>Copy the details from the supplier&apos;s invoice or delivery note.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Field id="supplierName" label="Supplier" error={errors.supplierName} required>
              <Input id="supplierName" name="supplierName" defaultValue={v("supplierName")} required aria-invalid={!!errors.supplierName} />
            </Field>
            <Field id="supplierReference" label="Supplier invoice / delivery no." error={errors.supplierReference}>
              <Input id="supplierReference" name="supplierReference" defaultValue={v("supplierReference")} aria-invalid={!!errors.supplierReference} />
            </Field>
            <Field id="receivedOn" label="Received on" error={errors.receivedOn} required>
              <Input id="receivedOn" name="receivedOn" type="date" max={maxDate} defaultValue={v("receivedOn")} required aria-invalid={!!errors.receivedOn} />
            </Field>
            <Field id="notes" label="Notes" error={errors.notes}>
              <Textarea id="notes" name="notes" rows={1} defaultValue={v("notes")} className="min-h-11" placeholder="Optional" />
            </Field>
          </CardContent>
        </Card>
      </form>

      <Card className="animate-in">
        <CardHeader>
          <CardTitle>Products received</CardTitle>
          <CardDescription>Scan each item or search by name, then enter the quantity, the buying price from the invoice and the selling price. Both prices start at the product&apos;s current ones; posting saves any change to the product.</CardDescription>
        </CardHeader>
        <CardContent>
          <LineItemsEditor formId={FORM_ID} mode="receipt" initial={initialLines} />
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Link href={cancelHref} className={buttonVariants({ variant: "ghost" })}>
          Cancel
        </Link>
        <SubmitButton form={FORM_ID} name="intent" value="draft" variant="outline" pending={pending} pendingText="Saving…">
          <Save /> Save draft
        </SubmitButton>
        <SubmitButton form={FORM_ID} name="intent" value="post" pending={pending} pendingText="Posting…">
          <CircleCheck /> Save &amp; add to stock
        </SubmitButton>
      </div>
    </div>
  );
}
