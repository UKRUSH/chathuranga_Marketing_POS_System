import type { RouteVehicleOption } from "@/lib/data/routes";
import { VEHICLE_TYPES } from "@/lib/delivery-labels";
import type { VehicleChoice } from "./visit-vehicle-select";

/** "WP CAB-1234 · Lorry", noting vehicles in the garage or no longer used. */
export function vehicleChoices(rows: RouteVehicleOption[]): VehicleChoice[] {
  return rows.map((x) => ({
    id: x.id,
    label: `${x.registrationNo} · ${VEHICLE_TYPES[x.type] ?? x.type}`,
    note: !x.isActive ? "not in use" : x.status === "maintenance" ? "in maintenance" : undefined,
  }));
}

/** For each day: vehicle id → the route it is booked on ("RT-002 Malabe"), leaving out one route. */
export function busyByDay(rows: { date: string; vehicleId: string | null; routeId: string; code: string; name: string }[], exceptRouteId?: string) {
  const out: Record<string, Record<string, string>> = {};
  for (const b of rows) {
    if (!b.vehicleId || b.routeId === exceptRouteId) continue;
    (out[b.date] ??= {})[b.vehicleId] = `${b.code} ${b.name}`;
  }
  return out;
}
