"use client";

import Link from "next/link";
import { Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { CUSTOMER_TYPES } from "@/lib/order-labels";
import { useFormAction } from "@/lib/use-form-action";
import type { FormState } from "@/lib/validation";
import { EMPTY_CUSTOMER, type CustomerFormValues } from "./form-values";

export function CustomerForm({
  action,
  defaults = EMPTY_CUSTOMER,
  areas,
  submitLabel,
  cancelHref,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  defaults?: CustomerFormValues;
  areas: { id: string; label: string }[];
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};
  const v = (k: keyof CustomerFormValues) => state.values?.[k] ?? defaults[k];
  const invalid = (k: string) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${k}-error` : undefined });

  return (
    <form key={formKey} action={formAction} noValidate>
      <Card className="animate-in">
        <CardContent className="grid gap-8">
          {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}
          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Customer</legend>
            <Field id="phone" label="Mobile number" error={errors.phone} hint="Used to find the customer when they call" required>
              <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={v("phone")} placeholder="0771234567" autoFocus required {...invalid("phone")} />
            </Field>
            <Field id="phone2" label="Second phone" error={errors.phone2}>
              <Input id="phone2" name="phone2" type="tel" inputMode="tel" defaultValue={v("phone2")} {...invalid("phone2")} />
            </Field>
            <Field id="name" label="Contact name" error={errors.name} required>
              <Input id="name" name="name" defaultValue={v("name")} autoComplete="off" required {...invalid("name")} />
            </Field>
            <Field id="businessName" label="Shop / business name" error={errors.businessName}>
              <Input id="businessName" name="businessName" defaultValue={v("businessName")} {...invalid("businessName")} />
            </Field>
            <Field id="address" label="Delivery address" error={errors.address} className="sm:col-span-2">
              <Textarea id="address" name="address" rows={2} defaultValue={v("address")} className="min-h-20" {...invalid("address")} />
            </Field>
            <Field id="areaId" label="Area / route" error={errors.areaId} hint={areas.length ? undefined : "Create areas under Customers → Areas"}>
              <Select id="areaId" name="areaId" defaultValue={v("areaId")} {...invalid("areaId")}>
                <option value="">— No area —</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="type" label="Customer type" error={errors.type}>
              <Select id="type" name="type" defaultValue={v("type")} {...invalid("type")}>
                {Object.entries(CUSTOMER_TYPES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </fieldset>
          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Account</legend>
            <Field id="creditLimit" label="Credit limit (Rs)" error={errors.creditLimit} hint="0 = cash on delivery only. Enforced when payments go live (Part 8).">
              <Input id="creditLimit" name="creditLimit" inputMode="decimal" defaultValue={v("creditLimit")} {...invalid("creditLimit")} />
            </Field>
            <Field id="notes" label="Notes" error={errors.notes}>
              <Textarea id="notes" name="notes" rows={2} defaultValue={v("notes")} className="min-h-11" placeholder="Opening hours, landmarks, preferences…" {...invalid("notes")} />
            </Field>
          </fieldset>
        </CardContent>
        <CardFooter>
          <Link href={cancelHref} className={buttonVariants({ variant: "ghost" })}>
            Cancel
          </Link>
          <SubmitButton pending={pending} pendingText="Saving…">
            <Save /> {submitLabel}
          </SubmitButton>
        </CardFooter>
      </Card>
    </form>
  );
}
