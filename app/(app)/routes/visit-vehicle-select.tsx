"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, Truck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { FormState } from "@/lib/validation";
import { setRouteVehicle, setVisitVehicle } from "./actions";

export type VehicleChoice = { id: string; label: string; note?: string };

/**
 * A vehicle dropdown that saves on change. Vehicles in `busy` are shown with where they are and
 * can't be picked; read-only users see the registration number.
 */
function VehiclePicker({
  value,
  vehicles,
  busy = {},
  editable,
  save,
  ariaLabel,
  className,
}: {
  value: string | null;
  vehicles: VehicleChoice[];
  busy?: Record<string, string>;
  editable: boolean;
  save: (vehicleId: string | null) => Promise<FormState>;
  ariaLabel: string;
  className?: string;
}) {
  const [current, setCurrent] = useState(value);
  const [pending, startTransition] = useTransition();
  const chosen = vehicles.find((x) => x.id === current);

  if (!editable) {
    return (
      <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-xs", chosen ? "font-semibold" : "text-subtle", className)}>
        <Truck className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">{chosen ? chosen.label : "No vehicle"}</span>
      </span>
    );
  }

  function change(next: string | null) {
    const previous = current;
    setCurrent(next);
    startTransition(async () => {
      const result = await save(next);
      if (result.status === "error") {
        setCurrent(previous);
        toast.error(result.message ?? "Couldn't change the vehicle.");
      } else if (result.message) {
        // Longer messages (days that were skipped) stay up a little longer.
        toast.success(result.message, { duration: result.message.length > 90 ? 9000 : undefined });
      }
    });
  }

  return (
    <span className={cn("relative inline-flex min-w-0 items-center", className)}>
      {pending ? (
        <LoaderCircle className="pointer-events-none absolute left-2 size-3.5 animate-spin text-subtle" aria-hidden />
      ) : (
        <Truck className={cn("pointer-events-none absolute left-2 size-3.5", current ? "text-primary" : "text-subtle")} aria-hidden />
      )}
      <select
        value={current ?? ""}
        onChange={(e) => change(e.target.value || null)}
        disabled={pending}
        aria-label={ariaLabel}
        className={cn(
          "h-8 w-full min-w-0 cursor-pointer truncate rounded-lg border border-border bg-surface py-0 pr-7 pl-7 text-xs font-semibold",
          "focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none disabled:opacity-60",
          !current && "font-normal text-subtle",
        )}
      >
        <option value="">— No vehicle —</option>
        {vehicles.map((x) => {
          const other = busy[x.id];
          return (
            <option key={x.id} value={x.id} disabled={!!other && x.id !== current}>
              {x.label}
              {x.note ? ` (${x.note})` : ""}
              {other ? ` — on ${other}` : ""}
            </option>
          );
        })}
      </select>
    </span>
  );
}

/** The vehicle for one route day. Vehicles on another route that day can't be picked. */
export function VisitVehicleSelect({
  routeId,
  date,
  value,
  vehicles,
  busy,
  editable,
  className,
}: {
  routeId: string;
  date: string;
  value: string | null;
  vehicles: VehicleChoice[];
  /** Vehicles on another route that day → that route's label. */
  busy: Record<string, string>;
  editable: boolean;
  className?: string;
}) {
  return (
    <VehiclePicker
      value={value}
      vehicles={vehicles}
      busy={busy}
      editable={editable}
      save={(vehicleId) => setVisitVehicle(routeId, date, vehicleId)}
      ariaLabel="Vehicle for this day"
      className={className}
    />
  );
}

/** The route's own vehicle — filled into its upcoming visit days when changed. */
export function RouteVehicleSelect({
  routeId,
  value,
  vehicles,
  editable,
  className,
}: {
  routeId: string;
  value: string | null;
  vehicles: VehicleChoice[];
  editable: boolean;
  className?: string;
}) {
  return (
    <VehiclePicker
      value={value}
      vehicles={vehicles}
      editable={editable}
      save={(vehicleId) => setRouteVehicle(routeId, vehicleId)}
      ariaLabel="Route vehicle"
      className={className}
    />
  );
}
