/** Display labels for customers & orders (shared by server and browser code). */

import type { CustomerType, OrderStatus } from "@/lib/db/schema";
import type { BadgeVariant } from "@/components/ui/badge";

export const ORDER_STATUS: Record<OrderStatus, { label: string; variant: BadgeVariant; hint: string }> = {
  draft: { label: "Draft", variant: "muted", hint: "Not confirmed — no stock reserved" },
  confirmed: { label: "Confirmed", variant: "default", hint: "Stock reserved, waiting for a delivery team" },
  assigned: { label: "Assigned", variant: "default", hint: "Given to a delivery team" },
  out_for_delivery: { label: "Out for delivery", variant: "warning", hint: "On the vehicle" },
  delivered: { label: "Delivered", variant: "success", hint: "Delivered in full" },
  partially_delivered: { label: "Partly delivered", variant: "warning", hint: "Some items delivered" },
  failed: { label: "Delivery failed", variant: "destructive", hint: "Could not be delivered — stock still reserved for another try" },
  closed: { label: "Closed", variant: "success", hint: "Delivered and settled" },
  cancelled: { label: "Cancelled", variant: "muted", hint: "Stock released" },
};

/** Statuses in which the order holds reserved warehouse stock. */
export const RESERVING_STATUSES: OrderStatus[] = ["confirmed", "assigned", "out_for_delivery", "failed"];
/** Statuses that can still be edited or cancelled from the office. */
export const EDITABLE_STATUSES: OrderStatus[] = ["draft", "confirmed"];
/** Out-for-delivery orders are on a vehicle: the team must record the outcome first. */
export const CANCELLABLE_STATUSES: OrderStatus[] = ["draft", "confirmed", "assigned", "failed"];
/** Orders the office can give to a delivery team. */
export const ASSIGNABLE_STATUSES: OrderStatus[] = ["confirmed", "failed"];

export const CUSTOMER_TYPES: Record<CustomerType, string> = {
  retail: "Retail shop",
  wholesale: "Wholesale",
};
