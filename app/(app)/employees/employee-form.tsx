"use client";

import Link from "next/link";
import { Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/lib/use-form-action";
import { DESIGNATIONS, type FormState } from "@/lib/validation";

export type EmployeeFormValues = {
  fullName: string;
  nic: string;
  phone: string;
  email: string;
  address: string;
  designation: string;
  joinedOn: string;
  notes: string;
};

const EMPTY: EmployeeFormValues = {
  fullName: "",
  nic: "",
  phone: "",
  email: "",
  address: "",
  designation: "",
  joinedOn: "",
  notes: "",
};

export function EmployeeForm({
  action,
  defaults = EMPTY,
  submitLabel,
  cancelHref,
  maxDate,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  defaults?: EmployeeFormValues;
  submitLabel: string;
  cancelHref: string;
  maxDate: string;
}) {
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};
  const v = (key: keyof EmployeeFormValues) => state.values?.[key] ?? defaults[key];
  const invalid = (key: string) => ({
    "aria-invalid": !!errors[key],
    "aria-describedby": errors[key] ? `${key}-error` : undefined,
  });

  return (
    <form key={formKey} action={formAction} noValidate>
      <Card className="animate-in">
        <CardContent className="grid gap-8">
          {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}

          <fieldset className="grid gap-5">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Personal details</legend>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="fullName" label="Full name" error={errors.fullName} required className="sm:col-span-2">
                <Input id="fullName" name="fullName" defaultValue={v("fullName")} autoComplete="name" required {...invalid("fullName")} />
              </Field>
              <Field id="nic" label="NIC number" error={errors.nic} hint="Old (901234567V) or new (199012345678) format">
                <Input id="nic" name="nic" defaultValue={v("nic")} autoCapitalize="characters" spellCheck={false} {...invalid("nic")} />
              </Field>
              <Field id="phone" label="Mobile number" error={errors.phone} required>
                <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={v("phone")} placeholder="0771234567" autoComplete="tel" required {...invalid("phone")} />
              </Field>
              <Field id="email" label="Email" error={errors.email}>
                <Input id="email" name="email" type="email" inputMode="email" defaultValue={v("email")} autoComplete="email" {...invalid("email")} />
              </Field>
              <Field id="address" label="Address" error={errors.address} className="sm:col-span-2">
                <Textarea id="address" name="address" rows={2} defaultValue={v("address")} autoComplete="street-address" className="min-h-20" {...invalid("address")} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="grid gap-5">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Employment</legend>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="designation" label="Designation" error={errors.designation} hint="Pick from the list or type a new one" required>
                <Input id="designation" name="designation" list="designation-options" defaultValue={v("designation")} required {...invalid("designation")} />
                <datalist id="designation-options">
                  {DESIGNATIONS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </Field>
              <Field id="joinedOn" label="Joined on" error={errors.joinedOn}>
                <Input id="joinedOn" name="joinedOn" type="date" max={maxDate} defaultValue={v("joinedOn")} {...invalid("joinedOn")} />
              </Field>
              <Field id="notes" label="Notes" error={errors.notes} className="sm:col-span-2">
                <Textarea id="notes" name="notes" rows={3} defaultValue={v("notes")} placeholder="Emergency contact, licence details, anything useful…" {...invalid("notes")} />
              </Field>
            </div>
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
