"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, Route as RouteIcon } from "lucide-react";
import { toast } from "sonner";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { formatVisitDateLong } from "@/lib/route-labels";
import { assignRouteToVehicle } from "../routes/actions";

export type RouteChoice = { id: string; code: string; name: string };

/** "Assign route": puts this vehicle on a route for one day. */
export function AssignRouteButton({
  vehicleId,
  plate,
  routes,
  today,
  variant = "outline",
  size = "sm",
  label = "Assign route",
  iconOnly = false,
}: {
  vehicleId: string;
  plate: string;
  routes: RouteChoice[];
  today: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  label?: string;
  /** Just the icon (tables); the label becomes the tooltip. */
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [routeId, setRouteId] = useState("");
  const [pending, start] = useTransition();

  function submit() {
    start(async () => {
      const result = await assignRouteToVehicle(vehicleId, routeId, date);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setOpen(false);
      setRouteId("");
    });
  }

  return (
    <>
      <Button variant={variant} size={iconOnly ? "icon-sm" : size} onClick={() => setOpen(true)} title={`Assign a route to ${plate}`} aria-label={iconOnly ? `Assign a route to ${plate}` : undefined}>
        <RouteIcon /> {!iconOnly && label}
      </Button>
      <Dialog
        open={open}
        onClose={() => !pending && setOpen(false)}
        title={`Assign a route — ${plate}`}
        description="Pick the day and the route this vehicle runs. If it was on another route that day, it moves to this one."
      >
        <div className="grid gap-4">
          <Field id={`ar-date-${vehicleId}`} label="Date" required hint={date ? formatVisitDateLong(date) : undefined}>
            <Input id={`ar-date-${vehicleId}`} type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field id={`ar-route-${vehicleId}`} label="Route" required hint={routes.length ? undefined : "Create a route on the Routes page first."}>
            <Select id={`ar-route-${vehicleId}`} value={routeId} onChange={(e) => setRouteId(e.target.value)} autoFocus>
              <option value="">— Choose a route —</option>
              {routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} · {r.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={pending || !routeId || !date}>
              {pending && <LoaderCircle className="animate-spin" />} Assign
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
