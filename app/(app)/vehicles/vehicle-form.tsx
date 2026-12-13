"use client";

import Link from "next/link";
import { Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { VEHICLE_TYPES } from "@/lib/delivery-labels";
import { useFormAction } from "@/lib/use-form-action";
import type { FormState } from "@/lib/validation";

export type VehicleFormValues = {
  registrationNo: string;
  type: string;
  makeModel: string;
  capacityKg: string;
  insuranceExpiry: string;
  licenceExpiry: string;
  notes: string;
};

export const EMPTY_VEHICLE: VehicleFormValues = {
  registrationNo: "",
  type: "lorry",
  makeModel: "",
  capacityKg: "",
  insuranceExpiry: "",
  licenceExpiry: "",
  notes: "",
};

export function VehicleForm({
  action,
  defaults = EMPTY_VEHICLE,
  submitLabel,
  cancelHref,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  defaults?: VehicleFormValues;
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};
  const v = (k: keyof VehicleFormValues) => state.values?.[k] ?? defaults[k];
  const invalid = (k: string) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${k}-error` : undefined });

  return (
    <form key={formKey} action={formAction} noValidate>
      <Card className="animate-in">
        <CardContent className="grid gap-8">
          {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}
          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Vehicle</legend>
            <Field id="registrationNo" label="Registration number" error={errors.registrationNo} hint="As on the number plate, e.g. WP CAB-1234" required>
              <Input id="registrationNo" name="registrationNo" defaultValue={v("registrationNo")} className="font-mono uppercase" autoComplete="off" autoFocus required {...invalid("registrationNo")} />
            </Field>
            <Field id="type" label="Type" error={errors.type} required>
              <Select id="type" name="type" defaultValue={v("type")} {...invalid("type")}>
                {Object.entries(VEHICLE_TYPES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="makeModel" label="Make & model" error={errors.makeModel}>
              <Input id="makeModel" name="makeModel" defaultValue={v("makeModel")} placeholder="e.g. Isuzu Elf 250" {...invalid("makeModel")} />
            </Field>
            <Field id="capacityKg" label="Load capacity (kg)" error={errors.capacityKg}>
              <Input id="capacityKg" name="capacityKg" inputMode="numeric" defaultValue={v("capacityKg")} placeholder="e.g. 2500" {...invalid("capacityKg")} />
            </Field>
          </fieldset>
          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Documents</legend>
            <Field id="insuranceExpiry" label="Insurance expires on" error={errors.insuranceExpiry} hint="You'll see a warning 30 days before">
              <Input id="insuranceExpiry" name="insuranceExpiry" type="date" defaultValue={v("insuranceExpiry")} {...invalid("insuranceExpiry")} />
            </Field>
            <Field id="licenceExpiry" label="Revenue licence expires on" error={errors.licenceExpiry}>
              <Input id="licenceExpiry" name="licenceExpiry" type="date" defaultValue={v("licenceExpiry")} {...invalid("licenceExpiry")} />
            </Field>
            <Field id="notes" label="Notes" error={errors.notes} className="sm:col-span-2">
              <Textarea id="notes" name="notes" rows={2} defaultValue={v("notes")} className="min-h-16" placeholder="Service schedule, fuel card, known issues…" {...invalid("notes")} />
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
