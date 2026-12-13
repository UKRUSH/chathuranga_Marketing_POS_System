"use client";

import { Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/lib/use-form-action";
import { saveDiscountLimit } from "./actions";

export function LimitForm({ current }: { current: number }) {
  const [state, action, pending, key] = useFormAction(saveDiscountLimit);
  return (
    <form key={key} action={action} className="grid gap-4" noValidate>
      {state.status === "success" && <Alert variant="success">{state.message}</Alert>}
      <Field id="limit" label="Sales rep discount limit (%)" error={state.fieldErrors?.limit} hint="Discounts above this need the team leader's approval on the spot. Team leaders and admins approve their own.">
        <Input id="limit" name="limit" inputMode="decimal" defaultValue={state.values?.limit ?? String(current)} className="max-w-40" />
      </Field>
      <SubmitButton pending={pending} pendingText="Saving…" className="justify-self-start">
        <Save /> Save
      </SubmitButton>
    </form>
  );
}
