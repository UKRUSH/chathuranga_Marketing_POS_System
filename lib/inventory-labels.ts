/** Display labels for inventory enums (shared by server and browser code). */

import type { AdjustmentReason, StockMovementType } from "@/lib/db/schema";

export const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  receipt: "Goods received",
  adjustment: "Adjustment",
  damage: "Marked damaged",
  damage_restore: "Restored from damaged",
  damage_disposal: "Damaged written off",
  transfer_out: "Loaded to vehicle",
  transfer_in: "Returned from vehicle",
  order_delivery: "Order delivered",
  sale: "Sold (POS)",
  sale_void: "Sale voided",
  customer_return: "Customer return",
};

export const ADJUSTMENT_REASONS: Record<AdjustmentReason, { label: string; hint: string }> = {
  opening_stock: { label: "Opening stock", hint: "First stock count when starting the system" },
  count_correction: { label: "Stock count correction", hint: "Physical count differs from the system" },
  expired: { label: "Expired", hint: "Past expiry date, removed from sale" },
  lost: { label: "Lost / missing", hint: "Can't be found" },
  found: { label: "Found", hint: "Stock found that wasn't recorded" },
  other: { label: "Other", hint: "Explain in the notes" },
};

export const ADJUSTMENT_REASON_KEYS = Object.keys(ADJUSTMENT_REASONS) as AdjustmentReason[];

export const DOCUMENT_STATUS: Record<string, { label: string; variant: "default" | "success" | "warning" | "destructive" | "muted" }> = {
  draft: { label: "Draft", variant: "muted" },
  pending: { label: "Awaiting approval", variant: "warning" },
  posted: { label: "Posted", variant: "success" },
  rejected: { label: "Rejected", variant: "destructive" },
  cancelled: { label: "Cancelled", variant: "muted" },
};
