/** Display labels for payments (shared by server and browser code). */

import type { BadgeVariant } from "@/components/ui/badge";
import type { PaymentMethod, PaymentSource, PaymentStatus } from "@/lib/db/schema";

export const PAYMENT_METHODS: Record<PaymentMethod, { label: string; hint: string }> = {
  cash: { label: "Cash", hint: "Confirmed at once" },
  bank_transfer: { label: "Bank transfer", hint: "Office verifies it against the bank" },
  card: { label: "Card", hint: "Card machine — confirmed at once" },
  cheque: { label: "Cheque", hint: "Office confirms when it clears" },
};

export const PAYMENT_METHOD_VALUES = Object.keys(PAYMENT_METHODS) as PaymentMethod[];

/** Methods that wait for the office to verify them. */
export const NEEDS_VERIFICATION: PaymentMethod[] = ["bank_transfer", "cheque"];

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: "Awaiting verification", variant: "warning" },
  confirmed: { label: "Confirmed", variant: "success" },
  rejected: { label: "Rejected", variant: "destructive" },
  voided: { label: "Voided", variant: "muted" },
};

export const PAYMENT_SOURCE: Record<PaymentSource, string> = {
  pos: "At the POS",
  delivery: "On delivery",
  office: "At the office",
  field: "Collected in the field",
};

export const HANDOVER_STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  pending: { label: "Waiting for the office", variant: "warning" },
  confirmed: { label: "Received", variant: "success" },
  cancelled: { label: "Cancelled", variant: "muted" },
};

/** Paid / partly paid / unpaid for an invoice or delivered order. */
export function payState(doc: { amount: number; returned: number; paid: number; pending: number; due: number }): { label: string; variant: BadgeVariant } {
  if (doc.amount - doc.returned <= 0.005) return { label: "Returned", variant: "muted" };
  if (doc.due <= 0.005 && doc.pending <= 0.005) return { label: "Paid", variant: "success" };
  if (doc.due <= 0.005) return { label: "Awaiting verification", variant: "warning" };
  if (doc.paid + doc.pending > 0.005) return { label: "Partly paid", variant: "warning" };
  return { label: "Unpaid", variant: "destructive" };
}
