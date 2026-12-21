import "server-only";
import { and, asc, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { InstallmentPlan } from "@/lib/db/schema";
import { planProgress, type PlanProgress, type PlanState } from "@/lib/installment-labels";
import { docMoney, orderMoneyColumns, saleMoneyColumns } from "@/lib/payments";
import { likePattern } from "./search";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const { installmentPlans: ip, installmentPlanItems: ipi, customers: c, sales: s, orders: o } = schema;

export const PLAN_PAGE_SIZE = 25;

export type PlanWithProgress = {
  plan: InstallmentPlan;
  documentNumber: string;
  documentHref: string;
  customerName: string;
  customerCode: string;
  progress: PlanProgress;
};

/** Due / pending of each document the plans are on. */
async function documentsMoney(plans: Pick<InstallmentPlan, "saleId" | "orderId">[]) {
  const db = await getDb();
  const saleIds = [...new Set(plans.map((p) => p.saleId).filter((x): x is string => !!x))];
  const orderIds = [...new Set(plans.map((p) => p.orderId).filter((x): x is string => !!x))];
  const [sales, orders] = await Promise.all([
    saleIds.length ? db.select({ id: s.id, number: s.number, ...saleMoneyColumns() }).from(s).where(inArray(s.id, saleIds)) : [],
    orderIds.length ? db.select({ id: o.id, number: o.number, ...orderMoneyColumns() }).from(o).where(inArray(o.id, orderIds)) : [],
  ]);
  const map = new Map<string, { number: string; due: number; pending: number }>();
  for (const x of sales) map.set(`sale:${x.id}`, { number: x.number, ...docMoney(x) });
  for (const x of orders) map.set(`order:${x.id}`, { number: x.number, ...docMoney(x) });
  return map;
}

/** Plans (matching `where`) with their schedule, document and progress. */
async function loadPlans(where: SQL | undefined, today: string, order: "newest" | "oldest" = "newest"): Promise<PlanWithProgress[]> {
  const db = await getDb();
  const rows = await db
    .select({ plan: ip, customerName: c.name, businessName: c.businessName, customerCode: c.code })
    .from(ip)
    .innerJoin(c, eq(c.id, ip.customerId))
    .leftJoin(s, eq(s.id, ip.saleId))
    .leftJoin(o, eq(o.id, ip.orderId))
    .where(where)
    .orderBy(order === "newest" ? desc(ip.createdAt) : asc(ip.createdAt));
  if (!rows.length) return [];
  const [items, money] = await Promise.all([
    db
      .select({ planId: ipi.planId, seq: ipi.seq, dueDate: ipi.dueDate, amount: ipi.amount })
      .from(ipi)
      .where(inArray(ipi.planId, rows.map((r) => r.plan.id)))
      .orderBy(asc(ipi.seq)),
    documentsMoney(rows.map((r) => r.plan)),
  ]);
  const itemsByPlan = new Map<string, typeof items>();
  for (const i of items) itemsByPlan.set(i.planId, [...(itemsByPlan.get(i.planId) ?? []), i]);
  return rows.map(({ plan, customerName, businessName, customerCode }) => {
    const key = plan.saleId ? `sale:${plan.saleId}` : `order:${plan.orderId}`;
    const doc = money.get(key) ?? { number: "—", due: 0, pending: 0 };
    return {
      plan,
      documentNumber: doc.number,
      documentHref: plan.saleId ? `/sales/${plan.saleId}` : `/orders/${plan.orderId}`,
      customerName: businessName ?? customerName,
      customerCode,
      progress: planProgress({ planAmount: plan.planAmount, status: plan.status, items: itemsByPlan.get(plan.id) ?? [] }, doc, today),
    };
  });
}

/** The running plan on an invoice / order, else the most recent one (completed or cancelled). */
export async function documentPlans(kind: "sale" | "order", id: string, today: string) {
  if (!UUID_RE.test(id)) return { current: null, history: [] as PlanWithProgress[] };
  const plans = await loadPlans(kind === "sale" ? eq(ip.saleId, id) : eq(ip.orderId, id), today);
  const current = plans.find((p) => p.plan.status === "active") ?? null;
  return { current, history: plans.filter((p) => p !== current) };
}

/** A customer's plans that are still running (for the customer page and the payment form). */
export async function customerPlans(customerId: string, today: string) {
  if (!UUID_RE.test(customerId)) return [];
  const plans = await loadPlans(and(eq(ip.customerId, customerId), eq(ip.status, "active")), today, "oldest");
  return plans.filter((p) => p.progress.state !== "completed");
}

export const PLAN_TABS = ["running", "overdue", "completed", "cancelled", "all"] as const;
export type PlanTab = (typeof PLAN_TABS)[number];

const inTab = (tab: PlanTab, state: PlanState) =>
  tab === "all" || (tab === "running" ? state === "active" || state === "overdue" : tab === "overdue" ? state === "overdue" : state === tab);

/**
 * All plans for the installments page. Progress comes from the documents, so the tab filter runs
 * after loading (fine for the few hundred plans a distributor has).
 */
export async function listPlans(f: { tab: PlanTab; q?: string; page: number }, today: string) {
  const q = f.q?.trim();
  const search = q ? or(ilike(ip.number, likePattern(q)), ilike(c.name, likePattern(q)), ilike(c.businessName, likePattern(q)), ilike(c.code, likePattern(q)), ilike(s.number, likePattern(q)), ilike(o.number, likePattern(q))) : undefined;
  const all = await loadPlans(search, today);
  const counts = Object.fromEntries(PLAN_TABS.map((t) => [t, 0])) as Record<PlanTab, number>;
  for (const p of all) for (const t of PLAN_TABS) if (inTab(t, p.progress.state)) counts[t]++;
  const rows = all.filter((p) => inTab(f.tab, p.progress.state));
  // Overdue first, then the soonest next installment.
  if (f.tab !== "cancelled" && f.tab !== "completed")
    rows.sort((a, b) => b.progress.overdueAmount - a.progress.overdueAmount || (a.progress.next?.dueDate ?? "9999").localeCompare(b.progress.next?.dueDate ?? "9999"));
  const overdueValue = all.reduce((sum, p) => sum + (p.progress.state === "overdue" ? p.progress.overdueAmount : 0), 0);
  const remainingValue = all.reduce((sum, p) => sum + (p.progress.state === "active" || p.progress.state === "overdue" ? p.progress.remaining : 0), 0);
  return {
    rows: rows.slice((f.page - 1) * PLAN_PAGE_SIZE, f.page * PLAN_PAGE_SIZE),
    total: rows.length,
    counts,
    overdueValue: Math.round(overdueValue * 100) / 100,
    remainingValue: Math.round(remainingValue * 100) / 100,
  };
}

/** A customer's running plans with their schedules (no money — the caller has the documents). */
export async function activePlanSchedules(customerId: string) {
  const db = await getDb();
  const plans = await db
    .select({ id: ip.id, number: ip.number, saleId: ip.saleId, orderId: ip.orderId, planAmount: ip.planAmount, status: ip.status })
    .from(ip)
    .where(and(eq(ip.customerId, customerId), eq(ip.status, "active")));
  if (!plans.length) return [];
  const items = await db
    .select({ planId: ipi.planId, seq: ipi.seq, dueDate: ipi.dueDate, amount: ipi.amount })
    .from(ipi)
    .where(inArray(ipi.planId, plans.map((p) => p.id)));
  return plans.map((p) => ({ ...p, items: items.filter((i) => i.planId === p.id) }));
}

/** Overdue plans count / value (dashboard). */
export async function overdueInstallments(today: string) {
  const plans = await loadPlans(eq(ip.status, "active"), today);
  const overdue = plans.filter((p) => p.progress.state === "overdue");
  return { plans: overdue.length, value: Math.round(overdue.reduce((t, p) => t + p.progress.overdueAmount, 0) * 100) / 100 };
}
