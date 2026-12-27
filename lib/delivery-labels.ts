/** Display labels and small helpers for teams, vehicles and deliveries (server and browser). */

import type { BadgeVariant } from "@/components/ui/badge";
import type { DeliveryStatus, TeamMemberRole, VehicleStatus } from "@/lib/db/schema";

export const VEHICLE_TYPES: Record<string, string> = {
  lorry: "Lorry",
  truck: "Truck",
  van: "Van",
  pickup: "Pickup / cab",
  three_wheeler: "Three-wheeler",
  motorcycle: "Motorcycle",
  other: "Other",
};

export const VEHICLE_TYPE_VALUES = Object.keys(VEHICLE_TYPES) as [string, ...string[]];

export const VEHICLE_STATUS: Record<VehicleStatus, { label: string; variant: BadgeVariant; hint: string }> = {
  available: { label: "Available", variant: "success", hint: "Ready for the next run" },
  on_trip: { label: "On trip", variant: "warning", hint: "Out on a delivery run" },
  maintenance: { label: "Maintenance", variant: "destructive", hint: "In the garage — can't start a run" },
};

export const TEAM_ROLES: Record<TeamMemberRole, string> = {
  leader: "Team leader",
  sales_rep: "Sales rep",
  driver: "Driver",
  helper: "Helper",
};

export const MEMBER_ROLES = ["sales_rep", "driver", "helper"] as const satisfies readonly TeamMemberRole[];

export const DELIVERY_STATUS: Record<DeliveryStatus, { label: string; variant: BadgeVariant; hint: string }> = {
  assigned: { label: "Assigned", variant: "default", hint: "Waiting to go out with the team" },
  out_for_delivery: { label: "Out for delivery", variant: "warning", hint: "On the vehicle" },
  delivered: { label: "Delivered", variant: "success", hint: "Handed over in full" },
  partially_delivered: { label: "Partly delivered", variant: "warning", hint: "Some items handed over; the rest released" },
  failed: { label: "Failed", variant: "destructive", hint: "Not delivered — the order can be sent again" },
  cancelled: { label: "Withdrawn", variant: "muted", hint: "Taken back from the team before delivery" },
};

/** Deliveries a team still has to do something with. */
export const ACTIVE_DELIVERY_STATUSES: DeliveryStatus[] = ["assigned", "out_for_delivery"];

export const FAILURE_REASONS: Record<string, string> = {
  customer_unavailable: "Customer not available",
  shop_closed: "Shop closed",
  refused: "Customer refused the goods",
  no_payment: "Customer couldn't pay",
  wrong_address: "Wrong or unclear address",
  out_of_time: "Ran out of time",
  vehicle_problem: "Vehicle breakdown",
  other: "Other",
};

export const FAILURE_REASON_VALUES = Object.keys(FAILURE_REASONS) as [string, ...string[]];

/** "wp  cab 1234" → "WP CAB 1234" (upper-case, single spaces, dashes kept). */
export function normalizeRegistration(input: string): string {
  return input
    .toUpperCase()
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export type ExpiryState = "none" | "ok" | "soon" | "expired";

/** Insurance / revenue licence: expired, due within `soonDays`, or fine. */
export function expiryState(date: string | null, today: string, soonDays = 30): ExpiryState {
  if (!date) return "none";
  if (date < today) return "expired";
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + soonDays);
  return date <= d.toISOString().slice(0, 10) ? "soon" : "ok";
}

/**
 * The crew role an employee's designation stands for (Team Leader → leader, Sales Representative →
 * sales rep, Driver → driver, Helper → helper). Other designations can't join a crew.
 */
export function crewRoleOf(designation: string | null | undefined): TeamMemberRole | null {
  const d = (designation ?? "").trim().toLowerCase().replace(/[\s._-]+/g, " ");
  if (!d) return null;
  if (/\b(team )?leader\b|\blead\b/.test(d)) return "leader";
  if (/\bsales\b|\brep\b|\brepresentative\b/.test(d)) return "sales_rep";
  if (/\bdriver\b/.test(d)) return "driver";
  if (/\bhelper\b/.test(d)) return "helper";
  return null;
}
