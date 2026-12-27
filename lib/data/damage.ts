import "server-only";
import { and, desc, eq, ilike, inArray, isNotNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { customerSearch } from "@/lib/data/customers";
import { likePattern } from "@/lib/data/search";
import { getDb } from "@/lib/db";
import { customers as c, deliveries as d, inquiries as i, orders as o, routes as r } from "@/lib/db/schema";

export const DAMAGE_STAGES = {
  deliver_new: { label: "New product on next visit", variant: "warning" },
  return_old: { label: "Old product to return to warehouse", variant: "warning" },
  collect: { label: "Collect on next visit", variant: "warning" },
  repairing: { label: "Repairing at office", variant: "default" },
  return: { label: "Give back on a visit", variant: "warning" },
  done: { label: "Done", variant: "success" },
} as const;
type Stage = keyof typeof DAMAGE_STAGES;
const OPEN: Stage[] = ["deliver_new", "return_old", "collect", "repairing", "return"];

/** Damaged products reported in inquiries (replace / repair), newest first, with counts per stage. */
export async function listDamage(f: { q?: string; stage?: string; action?: string; page?: number; size?: number }) {
  const db = await getDb();
  const size = f.size ?? 25;
  const page = f.page ?? 1;
  const ro = alias(o, "replacement");
  const q = f.q?.trim();
  // Customer (name, shop, code, phone), products, notes, order / replacement number, route.
  const like = q ? likePattern(q) : "";
  const search = q
    ? or(customerSearch(q), ilike(i.subject, like), ilike(i.details, like), sql`${i.lines}::text ilike ${like}`, ilike(o.number, like), ilike(ro.number, like),
        sql`exists (select 1 from ${r} rr where rr.id = ${i.routeId} and (rr.code ilike ${like} or rr.name ilike ${like}))`)
    : undefined;
  const base = and(isNotNull(i.action), f.action === "replace" || f.action === "repair" ? eq(i.action, f.action) : undefined, search);
  const stage = f.stage ?? "";
  const stageFilter = stage === "open" ? inArray(i.stage, OPEN) : Object.hasOwn(DAMAGE_STAGES, stage) ? eq(i.stage, stage as Stage) : undefined;
  const [rows, grouped] = await Promise.all([
    db
      .select({
        id: i.id, created: i.createdAt, action: i.action, stage: i.stage, lines: i.lines, details: i.details,
        customerId: c.id, customer: c.name, shop: c.businessName, code: c.code, phone: c.phone,
        orderId: i.orderId, orderNumber: o.number, route: r.code, routeName: r.name,
        replacementId: ro.id, replacementNumber: ro.number, returnAfter: i.returnAfter,
        collectedAt: i.collectedAt, repairedAt: i.repairedAt, returnedAt: i.returnedAt, resolved: i.resolvedAt,
        trip: sql<{ id: string; number: string; status: string; date: string } | null>`(select json_build_object('id',x.id,'number',x.number,'status',x.status,'date',x.delivery_date) from ${d} x where x.order_id=${ro.id} and x.status<>'cancelled' order by x.assigned_at desc limit 1)`,
      })
      .from(i)
      .innerJoin(c, eq(c.id, i.customerId))
      .leftJoin(o, eq(o.id, i.orderId))
      .leftJoin(r, eq(r.id, i.routeId))
      .leftJoin(ro, eq(ro.id, i.replacementOrderId))
      .where(and(base, stageFilter))
      .orderBy(desc(i.createdAt), desc(i.id))
      .limit(size + 1)
      .offset((page - 1) * size),
    db
      .select({ stage: i.stage, n: sql<number>`count(*)`.mapWith(Number) })
      .from(i)
      .innerJoin(c, eq(c.id, i.customerId))
      .leftJoin(o, eq(o.id, i.orderId))
      .leftJoin(ro, eq(ro.id, i.replacementOrderId))
      .where(base)
      .groupBy(i.stage),
  ]);
  const n = (s: Stage) => grouped.find((x) => x.stage === s)?.n ?? 0;
  const counts = {
    "": grouped.reduce((s, x) => s + x.n, 0),
    open: OPEN.reduce((s, x) => s + n(x), 0),
    deliver_new: n("deliver_new"), return_old: n("return_old"), collect: n("collect"), repairing: n("repairing"), return: n("return"), done: n("done"),
  };
  return { rows, counts };
}
