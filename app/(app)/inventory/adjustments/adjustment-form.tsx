"use client";

import Link from "next/link";
import { Send } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { ADJUSTMENT_REASON_KEYS, ADJUSTMENT_REASONS } from "@/lib/inventory-labels";
import { useFormAction } from "@/lib/use-form-action";
import { requestAdjustment } from "../adjustments/actions";
import { LineItemsEditor } from "../line-items-editor";

const FORM_ID = "adjustment-form";

export function AdjustmentForm() {
  const [state, formAction, pending, formKey] = useFormAction(requestAdjustment);
  const errors = state.fieldErrors ?? {};

  return (
    <div className="grid gap-6">
      {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}
      <form key={formKey} id={FORM_ID} action={formAction} noValidate>
        <Card className="animate-in">
          <CardHeader>
            <CardTitle>Why is stock changing?</CardTitle>
            <CardDescription>Another approver must approve this request before stock changes.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Field id="reason" label="Reason" error={errors.reason} required>
              <Select id="reason" name="reason" defaultValue={state.values?.reason ?? ""} required aria-invalid={!!errors.reason}>
                <option value="" disabled>
                  Choose a reason…
                </option>
                {ADJUSTMENT_REASON_KEYS.filter((k) => k !== "opening_stock").map((k) => (
                  <option key={k} value={k}>
                    {ADJUSTMENT_REASONS[k].label} — {ADJUSTMENT_REASONS[k].hint}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="notes" label="Notes" error={errors.notes} hint="Required for Lost and Other">
              <Textarea id="notes" name="notes" rows={1} defaultValue={state.values?.notes ?? ""} className="min-h-11" aria-invalid={!!errors.notes} />
            </Field>
          </CardContent>
        </Card>
      </form>
      <Card className="animate-in">
        <CardHeader>
          <CardTitle>Products</CardTitle>
          <CardDescription>Enter the change for each product: a minus for stock removed (−3), plus for stock found (+5).</CardDescription>
        </CardHeader>
        <CardContent>
          <LineItemsEditor formId={FORM_ID} mode="adjustment" />
        </CardContent>
      </Card>
      <div className="flex justify-end gap-2">
        <Link href="/inventory/adjustments" className={buttonVariants({ variant: "ghost" })}>
          Cancel
        </Link>
        <SubmitButton form={FORM_ID} pending={pending} pendingText="Sending…">
          <Send /> Request approval
        </SubmitButton>
      </div>
    </div>
  );
}
