"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { LoaderCircle, Route as RouteIcon, Truck, Users } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import type { RouteAssignDay, RouteAssignOption } from "@/lib/data/routes";
import { describeVisit, formatVisitDate, formatVisitDateLong } from "@/lib/route-labels";
import { assignOrderToRoute } from "../../deliveries/actions";

/** A day can take the order when a vehicle with a delivery team is booked for it. */
const usable = (d: RouteAssignDay) => !!d.teamId;

/** The first usable visit day on or after `from` (else the first usable one at all). */
function firstDay(route: RouteAssignOption | undefined, from: string) {
  if (!route) return "";
  return (route.days.find((d) => usable(d) && d.date >= from) ?? route.days.find(usable))?.date ?? "";
}

/**
 * Sends an order with a route: pick the route and its next visit day is filled in; the delivery
 * goes to the team whose vehicle runs the route that day.
 */
export function AssignRouteButton({
  orderId,
  orderNumber,
  routes,
  defaultRouteId,
  preferredDate,
  today,
  label,
  variant = "primary",
  icon = <Truck />,
}: {
  orderId: string;
  orderNumber: string;
  routes: RouteAssignOption[];
  /** Usually the customer's route. */
  defaultRouteId?: string | null;
  /** The order's delivery date: the first visit on or after it is picked. */
  preferredDate: string;
  today: string;
  label: string;
  variant?: ButtonVariant;
  icon?: ReactNode;
}) {
  const from = preferredDate < today ? today : preferredDate;
  const withDays = useMemo(() => routes.filter((r) => r.days.length > 0), [routes]);
  const initialRoute = withDays.find((r) => r.id === defaultRouteId) ? defaultRouteId! : "";
  const [open, setOpen] = useState(false);
  const [routeId, setRouteId] = useState(initialRoute);
  const [date, setDate] = useState(() => firstDay(withDays.find((r) => r.id === initialRoute), from));
  const [pending, start] = useTransition();
  const route = withDays.find((r) => r.id === routeId);
  const day = route?.days.find((d) => d.date === date);

  function pickRoute(id: string) {
    setRouteId(id);
    // The route's next visit day becomes the delivery date.
    setDate(firstDay(withDays.find((r) => r.id === id), from));
  }

  function submit() {
    start(async () => {
      const result = await assignOrderToRoute(orderId, routeId, date);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setOpen(false);
    });
  }

  return (
    <>
      <Button variant={variant} size="sm" onClick={() => setOpen(true)}>
        {icon} {label}
      </Button>
      <Dialog open={open} onClose={() => !pending && setOpen(false)} title={`${label} — ${orderNumber}`} description="Choose the route; its next visit day is filled in. The stock stays reserved for this order.">
        <div className="grid gap-4">
          {withDays.length === 0 ? (
            <Alert variant="warning">No route has visit days planned. Add visit days on the Routes page first.</Alert>
          ) : (
            <>
              <Field id="assign-route" label="Route" required hint={defaultRouteId && routeId === defaultRouteId ? "The customer's route" : undefined}>
                <Select id="assign-route" value={routeId} onChange={(e) => pickRoute(e.target.value)} autoFocus>
                  <option value="">— Choose a route —</option>
                  {withDays.map((r) => {
                    const next = r.days.find((d) => usable(d) && d.date >= from) ?? r.days.find(usable);
                    return (
                      <option key={r.id} value={r.id}>
                        {r.code} · {r.name}
                        {r.id === defaultRouteId ? " ★ customer's route" : ""}
                        {next ? ` — next ${describeVisit(next.date, today)}` : " — no vehicle on its days"}
                      </option>
                    );
                  })}
                </Select>
              </Field>
              <Field id="assign-date" label="Delivery date" required hint={route ? "The route's visit days. Days without a vehicle and crew can't be chosen." : "Choose a route first."}>
                <Select id="assign-date" value={date} onChange={(e) => setDate(e.target.value)} disabled={!route}>
                  {!route && <option value="">—</option>}
                  {route && !route.days.some(usable) && <option value="">No visit day has a vehicle with a team</option>}
                  {route?.days.map((d) => (
                    <option key={d.date} value={d.date} disabled={!usable(d)}>
                      {/^(Today|Tomorrow)$/.test(describeVisit(d.date, today) ?? "") ? `${describeVisit(d.date, today)}, ${formatVisitDate(d.date)}` : describeVisit(d.date, today)}
                      {" — "}
                      {d.teamId ? `${d.teamName} · ${d.registrationNo}` : d.registrationNo ? `${d.registrationNo} has no crew` : "no vehicle"}
                    </option>
                  ))}
                </Select>
              </Field>
              {day?.teamId && (
                <div className="surface-muted grid gap-1.5 rounded-lg px-3 py-2.5 text-sm">
                  <span className="flex items-start gap-2">
                    <RouteIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    <span>
                      <strong className="whitespace-nowrap">{route!.code}</strong> {route!.name} · {formatVisitDateLong(day.date)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-subtle">
                    <Users className="size-4" aria-hidden /> {day.teamName}
                    <Truck className="ml-2 size-4" aria-hidden /> {day.registrationNo}
                  </span>
                </div>
              )}
            </>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={pending || !routeId || !date || !day?.teamId}>
              {pending && <LoaderCircle className="animate-spin" />} {label}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
