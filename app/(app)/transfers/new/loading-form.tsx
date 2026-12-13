"use client";

import Link from "next/link";
import { PackagePlus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/lib/use-form-action";
import type { FormState } from "@/lib/validation";
import { LineItemsEditor } from "../../inventory/line-items-editor";
import { findLoadProduct, searchLoadProducts } from "../actions";

const FORM_ID = "loading-request";

/** Extra stock + notes. The order lines are fixed and shown by the page. */
export function LoadingForm({ action, loadDate, hasOrders }: { action: (state: FormState, formData: FormData) => Promise<FormState>; loadDate: string; hasOrders: boolean }) {
  const [state, formAction, pending, formKey] = useFormAction(action);
  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle>Extra stock to sell</CardTitle>
        <CardDescription>Optional. Add what the team wants on the vehicle for shop sales. Inventory can change these quantities.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {state.status === "error" && (state.message || state.fieldErrors) && (
          <Alert variant="error">{state.message ?? Object.values(state.fieldErrors ?? {}).flat()[0]}</Alert>
        )}
        <LineItemsEditor formId={FORM_ID} mode="load" search={searchLoadProducts} findByCode={findLoadProduct} />
        <form id={FORM_ID} key={formKey} action={formAction} className="grid gap-4" noValidate>
          <input type="hidden" name="loadDate" value={loadDate} />
          <Field id="notes" label="Notes for Inventory">
            <Textarea id="notes" name="notes" rows={2} className="min-h-16" defaultValue={state.values?.notes ?? ""} placeholder="e.g. Please load before 7.30 am" />
          </Field>
        </form>
      </CardContent>
      <CardFooter>
        <Link href="/transfers" className={buttonVariants({ variant: "ghost" })}>
          Cancel
        </Link>
        <SubmitButton form={FORM_ID} pending={pending} pendingText="Sending…">
          <PackagePlus /> {hasOrders ? "Send for approval" : "Request extra stock"}
        </SubmitButton>
      </CardFooter>
    </Card>
  );
}
