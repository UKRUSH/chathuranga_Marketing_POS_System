/** Installment plans: labels, schedule building and progress (shared by server and browser code). */

import type { BadgeVariant } from "@/components/ui/badge";
import type { InstallmentFrequency } from "@/lib/db/schema";

const round2 = (n: number) => Math.round(n * 100) / 100;

export const INSTALLMENT_FREQUENCIES: Record<InstallmentFrequency, { label: string; every: string }> = {
  weekly: { label: "Weekly", every: "every week" },
  biweekly: { label: "Every 2 weeks", every: "every 2 weeks" },
  monthly: { label: "Monthly", every: "every month" },
};
export const INSTALLMENT_FREQUENCY_VALUES = Object.keys(INSTALLMENT_FREQUENCIES) as InstallmentFrequency[];

export const MIN_INSTALLMENTS = 2;
export const MAX_INSTALLMENTS = 36;

/** YYYY-MM-DD + n steps of the frequency. Monthly keeps the day, or the month's last day (31 Jan → 28 Feb). */
export function stepDate(start: string, frequency: InstallmentFrequency, n: number): string {
  const [y, m, d] = start.split("-").map(Number);
  if (frequency === "monthly") {
    const first = new Date(Date.UTC(y, m - 1 + n, 1));
    const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(d, lastDay));
    return first.toISOString().slice(0, 10);
  }
  const date = new Date(Date.UTC(y, m - 1, d + n * (frequency === "weekly" ? 7 : 14)));
  return date.toISOString().slice(0, 10);
}

/** Equal installments (in whole rupees where possible); the last one takes the remainder. */
export function buildSchedule(total: number, count: number, frequency: InstallmentFrequency, firstDue: string) {
  const each = total >= count ? Math.floor(total / count) : round2(total / count);
  return Array.from({ length: count }, (_, i) => ({
    dueDate: stepDate(firstDue, frequency, i),
    amount: i === count - 1 ? round2(total - each * (count - 1)) : each,
  }));
}

export type InstallmentItemState = "paid" | "partly_paid" | "overdue" | "due_today" | "upcoming";

export const INSTALLMENT_ITEM_STATE: Record<InstallmentItemState, { label: string; variant: BadgeVariant }> = {
  paid: { label: "Paid", variant: "success" },
  partly_paid: { label: "Partly paid", variant: "warning" },
  overdue: { label: "Overdue", variant: "destructive" },
  due_today: { label: "Due today", variant: "warning" },
  upcoming: { label: "Upcoming", variant: "muted" },
};

export type PlanState = "active" | "overdue" | "completed" | "cancelled";

export const PLAN_STATE: Record<PlanState, { label: string; variant: BadgeVariant }> = {
  active: { label: "On track", variant: "default" },
  overdue: { label: "Overdue", variant: "destructive" },
  completed: { label: "Completed", variant: "success" },
  cancelled: { label: "Cancelled", variant: "muted" },
};

/**
 * How far a plan is paid, from what is still outstanding on its document:
 *   paid off        = plan amount − (still due + awaiting verification), never below 0
 * so every confirmed payment against the document (and goods returned, which lower what is
 * owed) ticks installments off in order. Bank transfers / cheques not yet verified don't count.
 */
export function planProgress(
  plan: { planAmount: number; status: "active" | "cancelled"; items: { seq: number; dueDate: string; amount: number }[] },
  doc: { due: number; pending: number },
  today: string,
) {
  const outstanding = Math.max(0, round2(Math.max(0, doc.due) + doc.pending));
  const paidOff = Math.max(0, round2(plan.planAmount - outstanding));
  const awaiting = round2(Math.min(doc.pending, plan.planAmount - paidOff));
  let before = 0;
  const items = [...plan.items]
    .sort((a, b) => a.seq - b.seq)
    .map((item) => {
      const paid = round2(Math.min(item.amount, Math.max(0, paidOff - before)));
      before = round2(before + item.amount);
      const left = round2(item.amount - paid);
      const state: InstallmentItemState =
        left <= 0.005 ? "paid" : item.dueDate < today ? "overdue" : item.dueDate === today ? "due_today" : paid > 0.005 ? "partly_paid" : "upcoming";
      return { ...item, paid, left, state };
    });
  const open = items.filter((i) => i.left > 0.005);
  const overdue = items.filter((i) => i.state === "overdue");
  const completed = paidOff >= plan.planAmount - 0.005;
  const state: PlanState = plan.status === "cancelled" ? "cancelled" : completed ? "completed" : overdue.length ? "overdue" : "active";
  const next = open[0] ?? null;
  /** What should be paid now: everything overdue or due today, else the next installment. */
  const dueNow = round2(items.filter((i) => i.state === "overdue" || i.state === "due_today").reduce((s, i) => s + i.left, 0)) || (next?.left ?? 0);
  return {
    items,
    paidOff,
    awaiting,
    remaining: round2(plan.planAmount - paidOff),
    paidCount: items.length - open.length,
    count: items.length,
    next,
    overdueCount: overdue.length,
    overdueAmount: round2(overdue.reduce((s, i) => s + i.left, 0)),
    dueNow,
    state,
  };
}

export type PlanProgress = ReturnType<typeof planProgress>;
