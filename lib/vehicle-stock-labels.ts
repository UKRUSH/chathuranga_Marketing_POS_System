/** Display labels for vehicle stock documents (shared by server and browser code). */

import type { BadgeVariant } from "@/components/ui/badge";
import { can, type Role } from "@/lib/auth/permissions";
import type { DiscrepancyResolution, VehicleMovementType } from "@/lib/db/schema";

export const VEHICLE_MOVEMENT_LABELS: Record<VehicleMovementType, string> = {
  load: "Loaded",
  return: "Returned",
  damaged_return: "Returned damaged",
  discrepancy: "Count difference",
  order_delivery: "Order delivered",
  sale: "Sold (POS)",
  sale_void: "Sale voided",
};

export const LOADING_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  draft: { label: "Draft", variant: "muted" },
  pending: { label: "Waiting for approval", variant: "warning" },
  posted: { label: "Loaded", variant: "success" },
  rejected: { label: "Rejected", variant: "destructive" },
  cancelled: { label: "Cancelled", variant: "muted" },
};

export const RETURN_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  draft: { label: "Draft", variant: "muted" },
  pending: { label: "Waiting for check", variant: "warning" },
  posted: { label: "Checked", variant: "success" },
  rejected: { label: "Rejected", variant: "destructive" },
  cancelled: { label: "Cancelled", variant: "muted" },
};

export const DISCREPANCY_RESOLUTIONS: Record<DiscrepancyResolution, { label: string; hint: string; for: "shortage" | "surplus" }> = {
  write_off: { label: "Written off", hint: "Accept the loss", for: "shortage" },
  charge_employee: { label: "Charged to employee", hint: "The responsible person pays it back", for: "shortage" },
  found_later: { label: "Found later", hint: "The stock turned up — it goes back into the warehouse", for: "shortage" },
  accepted: { label: "Surplus accepted", hint: "Keep the extra stock", for: "surplus" },
};

/** Who can open the Vehicle Stock section (loading, returns, discrepancies). */
export function canUseVehicleStock(role: Role) {
  return can(role, "transfers.request") || can(role, "transfers.approve") || can(role, "returns.manage");
}
