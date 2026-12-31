"use client";

import Link from "next/link";
import { LockKeyhole, Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/lib/use-form-action";
import type { FormState } from "@/lib/validation";
import { EMPTY_CUSTOMER, type CustomerFormValues } from "./form-values";

export function CustomerForm({
  action,
  defaults = EMPTY_CUSTOMER,
  areas,
  routes,
  returnTo,
  suggestedCode,
  submitLabel,
  cancelHref,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  defaults?: CustomerFormValues;
  areas: { id: string; label: string }[];
  /** Route choices — only passed to people who may manage routes. */
  routes?: { id: string; label: string; hint?: string }[];
  /** Where to go after saving, when the form was opened from a route. */
  returnTo?: string;
  /** Read-only preview for new customers. The sequence assigns the ID on save. */
  suggestedCode?: string;
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};
  const v = (k: keyof CustomerFormValues) => state.values?.[k] ?? defaults[k];
  // Only the "new customer" page passes a code preview; a new customer must have an address.
  const isNew = suggestedCode !== undefined;
  const invalid = (k: string) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${k}-error` : undefined });

  return (
    <form key={formKey} action={formAction} noValidate>
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
      <Card className="animate-in">
        <CardContent className="grid gap-8">
          {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}
          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Customer</legend>
            {suggestedCode !== undefined && (
              <Field id="code" label="Customer ID" hint="Preview only. The next available ID is assigned when you save.">
                <output id="code" aria-describedby="code-hint" className="flex h-10 items-center gap-2 text-sm">
                  <LockKeyhole aria-hidden className="size-4 text-subtle" />
                  <span className="font-mono font-semibold">{suggestedCode}</span>
                  <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold">Automatic</span>
                </output>
              </Field>
            )}
            <Field id="phone" label="Mobile number" error={errors.phone} hint="Used to find the customer when they call" required>
              <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={v("phone")} placeholder="0771234567" autoFocus required {...invalid("phone")} />
            </Field>
            <Field id="phone2" label="Second phone" error={errors.phone2}>
              <Input id="phone2" name="phone2" type="tel" inputMode="tel" defaultValue={v("phone2")} {...invalid("phone2")} />
            </Field>
            <Field id="nic" label="National ID (NIC) number" error={errors.nic} hint="Optional · 901234567V or 200012345678">
              <Input id="nic" name="nic" defaultValue={v("nic")} autoComplete="off" className="font-mono uppercase" {...invalid("nic")} />
            </Field>
            <Field id="name" label="Contact name" error={errors.name} required>
              <Input id="name" name="name" defaultValue={v("name")} autoComplete="off" required {...invalid("name")} />
            </Field>
            <Field id="businessName" label="Shop / business name" error={errors.businessName}>
              <Input id="businessName" name="businessName" defaultValue={v("businessName")} {...invalid("businessName")} />
            </Field>
            <Field id="address" label="Delivery address" error={errors.address} className="sm:col-span-2" required={isNew}>
              <Textarea id="address" name="address" rows={2} defaultValue={v("address")} className="min-h-20" required={isNew} {...invalid("address")} />
            </Field>
            <Field id="areaName" label="Area" error={errors.areaName} hint="Type the area, or pick one from the list. A new name is added to your areas.">
              <Input id="areaName" name="areaName" list="area-options" defaultValue={v("areaName")} autoComplete="off" placeholder="e.g. Malabe" {...invalid("areaName")} />
              <datalist id="area-options">
                {areas.map((a) => (
                  <option key={a.id} value={a.label} />
                ))}
              </datalist>
            </Field>
            {routes && (
              <Field
                id="routeId"
                label="Sales route"
                error={errors.routeId}
                hint={routes.length ? "Added as the last stop. Change the order on the route's page." : "Create routes under Routes"}
              >
                <Select id="routeId" name="routeId" defaultValue={v("routeId")} {...invalid("routeId")}>
                  <option value="">— Not on a route —</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.hint ? `${r.label} · ${r.hint}` : r.label}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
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
