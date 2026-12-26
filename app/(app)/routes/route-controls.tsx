"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, CalendarPlus, LoaderCircle, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { describeVisit } from "@/lib/route-labels";
import { useFormAction } from "@/lib/use-form-action";
import { deleteRoute, saveRoute } from "./actions";
import { VisitCalendar } from "./visit-calendar";

/** `upcoming`: the route's visit dates from today on (the part the form edits). */
export type RouteFormRoute = { id: string; code: string; name: string; description: string | null; upcoming: string[] };

/** "New route" / "Edit" button that opens the route form. */
export function RouteFormButton({
  route,
  today,
  suggestedCode,
  variant,
  size,
  label,
}: {
  route?: RouteFormRoute;
  /** Today in Colombo (YYYY-MM-DD), from the server. */
  today: string;
  /** The next free route number, offered on a new route. */
  suggestedCode?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant ?? (route ? "outline" : "primary")} size={size ?? (route ? "sm" : "md")} onClick={() => setOpen(true)}>
        {route ? <Pencil /> : <Plus />} {label ?? (route ? "Edit" : "New route")}
      </Button>
      {open && <RouteDialog route={route ?? null} today={today} suggestedCode={suggestedCode ?? ""} onClose={() => setOpen(false)} />}
    </>
  );
}

function RouteDialog({ route, today, suggestedCode, onClose }: { route: RouteFormRoute | null; today: string; suggestedCode: string; onClose: () => void }) {
  const router = useRouter();
  const action = useMemo(() => saveRoute.bind(null, route?.id ?? null), [route]);
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};
  const [dates, setDates] = useState<Set<string>>(() => new Set(route?.upcoming ?? []));
  const sorted = [...dates].sort();
  // The calendar is optional: closed for a new route, open when the route already has visits.
  const [showCalendar, setShowCalendar] = useState(() => (route?.upcoming?.length ?? 0) > 0);
  const toggleDate = (iso: string) =>
    setDates((prev) => {
      const next = new Set(prev);
      if (next.has(iso)) next.delete(iso);
      else next.add(iso);
      return next;
    });

  useEffect(() => {
    if (state.status !== "success") return;
    if (state.message) toast.success(state.message);
    onClose();
    if (!route && state.data?.id) router.push(`/routes/${state.data.id}`);
  }, [state, onClose, route, router]);

  return (
    <Dialog open onClose={onClose} title={route ? `Edit ${route.code} · ${route.name}` : "New route"} description="A route is the round of shops a team visits, in order, on the dates you pick." className="max-w-lg">
      <form key={formKey} action={formAction} className="grid gap-4" noValidate>
        {state.status === "error" && state.message && !state.fieldErrors && <Alert variant="error">{state.message}</Alert>}
        <div className="grid gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
          <Field id="route-code" label="Route number" error={errors.code} required>
            <Input id="route-code" name="code" defaultValue={state.values?.code ?? route?.code ?? suggestedCode} placeholder="RT-001" autoComplete="off" aria-invalid={!!errors.code} />
          </Field>
          <Field id="route-name" label="Route name" error={errors.name} required>
            <Input id="route-name" name="name" defaultValue={state.values?.name ?? route?.name ?? ""} autoFocus placeholder="e.g. Malabe – Kaduwela" autoComplete="off" aria-invalid={!!errors.name} />
          </Field>
        </div>
        {sorted.map((d) => (
          <input key={d} type="hidden" name="visitDates" value={d} />
        ))}
        {!showCalendar ? (
          <Button variant="outline" onClick={() => setShowCalendar(true)} className="justify-self-start">
            <CalendarPlus /> Add visit dates
            <span className="font-normal text-subtle">(optional)</span>
          </Button>
        ) : (
          <fieldset className="grid gap-2">
            <legend className="mb-2 flex w-full flex-wrap items-baseline justify-between gap-2 text-[13px] font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="size-4 text-primary" aria-hidden /> Visit dates
              </span>
              <span className="text-xs font-normal text-subtle">
                {sorted.length ? `${sorted.length} picked · next ${describeVisit(sorted[0], today)}` : "Click the days the route runs"}
                {sorted.length > 0 && (
                  <>
                    {" · "}
                    <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setDates(new Set())}>
                      Clear
                    </button>
                  </>
                )}
                {sorted.length === 0 && (
                  <>
                    {" · "}
                    <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setShowCalendar(false)}>
                      Hide
                    </button>
                  </>
                )}
              </span>
            </legend>
            <div className="surface-muted rounded-xl border border-border p-3">
              <VisitCalendar selected={dates} today={today} onToggle={toggleDate} />
            </div>
            {errors.visitDates ? (
              <p className="text-xs font-medium text-destructive" role="alert">
                {errors.visitDates[0]}
              </p>
            ) : (
              <p className="text-xs text-subtle">Use the arrows for other months. Past visits are kept as history.</p>
            )}
          </fieldset>
        )}
        <Field id="route-description" label="Description" error={errors.description}>
          <Textarea
            id="route-description"
            name="description"
            rows={2}
            defaultValue={state.values?.description ?? route?.description ?? ""}
            className="min-h-16"
            placeholder="Towns and roads covered, starting point…"
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <SubmitButton pending={pending} pendingText="Saving…">
            <Save /> {route ? "Save" : "Create route"}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}

/** Deletes a route after confirmation; optionally goes back to the list. */
export function DeleteRouteButton({ id, name, customerCount, goToList = false, size = "sm" }: { id: string; name: string; customerCount: number; goToList?: boolean; size?: ButtonSize }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      const result = await deleteRoute(id, goToList);
      if (result.status === "error") {
        toast.error(result.message ?? "Couldn't delete the route.");
        setOpen(false);
        return;
      }
      toast.success(result.message ?? "Route deleted.");
      setOpen(false);
    });
  }

  return (
    <>
      <Button variant="destructive-outline" size={size} onClick={() => setOpen(true)}>
        <Trash2 /> Delete
      </Button>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={`Delete route "${name}"?`}
        description={
          customerCount
            ? `Its ${customerCount} customer${customerCount === 1 ? "" : "s"} will be kept, with their full history — they just won't be on a route until you add them to another one.`
            : "This route has no customers. This can't be undone."
        }
      >
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={run} disabled={pending} autoFocus>
            {pending && <LoaderCircle className="animate-spin" />}
            Delete route
          </Button>
        </div>
      </Dialog>
    </>
  );
}
