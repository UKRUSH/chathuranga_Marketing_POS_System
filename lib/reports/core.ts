import "server-only";
import { sql, type SQL } from "drizzle-orm";
import type { CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam, isTeamScoped } from "@/lib/data/delivery";
import { getDb } from "@/lib/db";
import { addDaysIso, formatDate, todayIso } from "@/lib/format";
import type { ReportParams } from "./types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Runs raw report SQL and returns plain rows (numerics arrive as strings from Postgres). */
export async function rows<T extends Record<string, unknown>>(query: SQL): Promise<T[]> {
  const db = await getDb();
  const result = await db.execute<T>(query);
  return result.rows as T[];
}

export const num = (v: unknown) => (v == null ? 0 : Number(v));
export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Colombo calendar day of a timestamp column. */
export const day = (column: SQL) => sql`(${column} at time zone 'Asia/Colombo')::date`;

/** Bucket expression for day / week (Monday) / month grouping, as text YYYY-MM-DD or YYYY-MM. */
export function period(column: SQL, group: string): SQL {
  if (group === "month") return sql`to_char(${day(column)}, 'YYYY-MM')`;
  if (group === "week") return sql`to_char(date_trunc('week', ${day(column)})::date, 'YYYY-MM-DD')`;
  return sql`to_char(${day(column)}, 'YYYY-MM-DD')`;
}

export function periodLabel(value: string, group: string): string {
  if (group === "month") {
    const [y, m] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  }
  if (group === "week") return `Week of ${formatDate(value)}`;
  return formatDate(value);
}

/** Every day / week / month in the range, so empty periods still show as zero. */
export function periodsInRange(from: string, to: string, group: string): string[] {
  const out: string[] = [];
  if (group === "month") {
    let [y, m] = from.split("-").map(Number);
    const [ty, tm] = to.split("-").map(Number);
    while (y < ty || (y === ty && m <= tm)) {
      out.push(`${y}-${String(m).padStart(2, "0")}`);
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
    return out;
  }
  let d = from;
  if (group === "week") {
    const dow = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7;
    d = addDaysIso(from, -dow);
  }
  while (d <= to && out.length < 1000) {
    out.push(d);
    d = addDaysIso(d, group === "week" ? 7 : 1);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Parameters                                                          */
/* ------------------------------------------------------------------ */

/** Reads the URL, applies defaults, and locks Team Leaders to their own team. */
export async function readParams(
  search: Record<string, string | string[] | undefined>,
  user: CurrentUser,
  defaults: { days?: number; group?: string; stock?: string; daysParam?: string; status?: string } = {},
): Promise<ReportParams & { scopedTeam: string | null }> {
  const pick = (k: string) => {
    const v = search[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  };
  const today = todayIso();
  let to = DATE_RE.test(pick("to")) ? pick("to") : today;
  let from = DATE_RE.test(pick("from")) ? pick("from") : addDaysIso(to, -((defaults.days ?? 30) - 1));
  if (from > to) [from, to] = [to, from];
  // Keep ranges sensible (at most ~3 years).
  if (addDaysIso(from, 1100) < to) from = addDaysIso(to, -1100);

  let team = UUID_RE.test(pick("team")) ? pick("team") : "";
  let scopedTeam: string | null = null;
  if (isTeamScoped(user)) {
    const mine = await getMyTeam(user);
    scopedTeam = mine?.teamId ?? "00000000-0000-0000-0000-000000000000";
    team = scopedTeam;
  }
  return {
    from,
    to,
    group: pick("group") || defaults.group || "day",
    team,
    category: UUID_RE.test(pick("category")) ? pick("category") : "",
    area: UUID_RE.test(pick("area")) || pick("area") === "none" ? pick("area") : "",
    vehicle: UUID_RE.test(pick("vehicle")) ? pick("vehicle") : "",
    stock: pick("stock") || defaults.stock || "",
    days: /^\d{1,3}$/.test(pick("days")) ? pick("days") : (defaults.daysParam ?? "60"),
    status: pick("status") || defaults.status || "",
    scopedTeam,
  };
}

export function rangeText(p: { from: string; to: string }) {
  return p.from === p.to ? formatDate(p.from) : `${formatDate(p.from)} – ${formatDate(p.to)}`;
}

/* ------------------------------------------------------------------ */
/* Who may see what                                                    */
/* ------------------------------------------------------------------ */

export const access = {
  sales: (u: CurrentUser) => can(u.role, "reports.view") && can(u.role, "sales.view"),
  inventory: (u: CurrentUser) => can(u.role, "reports.view") && can(u.role, "inventory.view"),
  delivery: (u: CurrentUser) => can(u.role, "reports.view") && can(u.role, "delivery.view"),
  financial: (u: CurrentUser) => can(u.role, "reports.financial"),
};

/* ------------------------------------------------------------------ */
/* Sales facts: POS invoice lines + delivered order lines              */
/* ------------------------------------------------------------------ */

/**
 * One row per product sold, from both channels, in the same shape:
 *   at, source ('pos' | 'order'), team_id, rep_id, rep_name, customer_id, area_id, product_id,
 *   qty, gross (qty × unit price), revenue (net, incl. the document discount share), cost, doc_id
 * POS cost is the average cost stored at the time of sale; for deliveries it is the product's
 * current average cost (an estimate).
 */
export const FACTS = sql.raw(`
  select s.created_at as at, 'pos' as source, s.team_id, s.seller_id as rep_id, s.seller_name as rep_name,
         s.customer_id, c.area_id, si.product_id,
         si.quantity as qty,
         si.quantity * si.unit_price as gross,
         si.line_total * case when s.subtotal - s.line_discount_total > 0 then s.total / (s.subtotal - s.line_discount_total) else 1 end as revenue,
         si.quantity * si.unit_cost as cost,
         s.id as doc_id
    from sale_items si
    join sales s on s.id = si.sale_id
    left join customers c on c.id = s.customer_id
   where s.status = 'completed'
  union all
  select d.completed_at, 'order', d.team_id, d.completed_by_id, d.completed_by_name,
         o.customer_id, o.area_id, di.product_id,
         di.delivered_quantity,
         di.delivered_quantity * oi.unit_price,
         di.delivered_quantity * (oi.line_total / nullif(oi.quantity, 0))
           * case when o.subtotal - o.line_discount_total > 0 then o.total / (o.subtotal - o.line_discount_total) else 1 end,
         di.delivered_quantity * coalesce(nullif(ws.avg_cost, 0), p.cost_price),
         d.id
    from delivery_items di
    join deliveries d on d.id = di.delivery_id
    join orders o on o.id = d.order_id
    join order_items oi on oi.id = di.order_item_id
    join products p on p.id = di.product_id
    left join warehouse_stock ws on ws.product_id = di.product_id
   where d.status in ('delivered', 'partially_delivered') and di.delivered_quantity > 0
`);

/** WHERE for facts (aliased `f`): date range + optional team / area / category. */
export function factsWhere(p: ReportParams): SQL {
  const parts: SQL[] = [sql`(f.at at time zone 'Asia/Colombo')::date between ${p.from}::date and ${p.to}::date`];
  if (p.team) parts.push(sql`f.team_id = ${p.team}`);
  if (p.area === "none") parts.push(sql`f.area_id is null`);
  else if (p.area) parts.push(sql`f.area_id = ${p.area}`);
  if (p.category) parts.push(sql`f.product_id in (select id from products where category_id = ${p.category} or category_id in (select id from categories where parent_id = ${p.category}))`);
  return sql.join(parts, sql` and `);
}
