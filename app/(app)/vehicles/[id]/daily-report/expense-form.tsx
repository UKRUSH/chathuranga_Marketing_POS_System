"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFormAction } from "@/lib/use-form-action";
import { addTripExpense } from "./actions";

/** Food / fuel / other expense for one trip. "Other" asks what it was. */
export function TripExpenseForm({ vehicleId, date }: { vehicleId: string; date: string }) {
  const action = useMemo(() => addTripExpense.bind(null, vehicleId, date), [vehicleId, date]);
  const [state, formAction, pending, formKey] = useFormAction(action);
  const [category, setCategory] = useState("fuel");
  const errors = state.fieldErrors ?? {};
  useEffect(() => {
    if (state.status === "success" && state.message) toast.success(state.message);
    if (state.status === "error" && state.message && !state.fieldErrors) toast.error(state.message);
  }, [state]);
  const ok = state.status === "success";
  return (
    <form key={formKey} action={formAction} className="grid grid-cols-1 gap-3 sm:grid-cols-[9rem_minmax(0,1fr)_9rem_auto] sm:items-start" noValidate>
      <Field id="exp-category" label="Type" error={errors.category}>
        <Select id="exp-category" name="category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="fuel">Fuel</option>
          <option value="food">Food</option>
          <option value="other">Other</option>
        </Select>
      </Field>
      <Field id="exp-description" label={category === "other" ? "What was it?" : "Note"} error={errors.description} required={category === "other"}>
        <Input
          id="exp-description"
          name="description"
          defaultValue={ok ? "" : (state.values?.description ?? "")}
          placeholder={category === "other" ? "e.g. Tyre puncture repair" : category === "fuel" ? "e.g. Diesel 20 L" : "e.g. Lunch for 3"}
          aria-invalid={!!errors.description}
          autoComplete="off"
        />
      </Field>
      <Field id="exp-amount" label="Amount (Rs)" error={errors.amount} required>
        <Input id="exp-amount" name="amount" inputMode="decimal" defaultValue={ok ? "" : (state.values?.amount ?? "")} placeholder="0.00" aria-invalid={!!errors.amount} className="text-right tabular-nums" />
      </Field>
      <div className="sm:pt-7">
        <SubmitButton pending={pending} pendingText="Adding…" className="w-full sm:w-auto">
          <Plus /> Add
        </SubmitButton>
      </div>
    </form>
  );
}
