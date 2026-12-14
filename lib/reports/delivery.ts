import "server-only";
import { sql } from "drizzle-orm";
import { FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatMoney } from "@/lib/format";
import { ORDER_STATUS } from "@/lib/order-labels";
import { access, num, periodLabel, rangeText, round2, rows } from "./core";
import { scopeFilters, type ReportDef } from "./registry-types";

const teamFilter = (team: string, column = sql.raw("d.team_id")) => (team ? sql`and ${column} = ${team}` : sql``);
const inRange = (column: string, p: { from: string; to: string }) =>
  sql`(${sql.raw(column)}) between ${p.from}::date and ${p.to}::date`;

/* ---------------- Team performance ---------------- */

const deliveryPerformance: ReportDef = {
  slug: "delivery-performance",
  title: "Delivery performance",
  description: "Deliveries per team (or per day): delivered, partly delivered, failed, success rate, average time and value.",
  section: "Delivery",
  allowed: access.delivery,
  defaults: { days: 30, group: "team" },
  filters: (o, user) => [
    { kind: "range" },
    { kind: "select", name: "group", label: "Show", options: [{ value: "team", label: "Teams" }, { value: "day", label: "Days" }] },
    ...scopeFilters(o, user, ["team"]),
  ],
  async run(p, ctx) {
    const byDay = p.group === "day";
    const key = byDay ? sql`to_char(d.delivery_date, 'YYYY-MM-DD')` : sql`t.name`;
    const data = await rows<Record<string, string>>(sql`
      select ${key} as name,
             count(*) filter (where d.status <> 'cancelled') as assigned,
             count(*) filter (where d.status = 'delivered') as delivered,
             count(*) filter (where d.status = 'partially_delivered') as partial,
             count(*) filter (where d.status = 'failed') as failed,
             count(*) filter (where d.status in ('assigned', 'out_for_delivery')) as open,
             avg(extract(epoch from (d.completed_at - coalesce(d.dispatched_at, d.assigned_at))) / 3600) filter (where d.status in ('delivered', 'partially_delivered')) as hours,
             coalesce(sum(d.delivered_value), 0) as value
        from deliveries d join teams t on t.id = d.team_id
       where ${inRange("d.delivery_date", p)} ${teamFilter(p.team)}
       group by 1 order by 1`);
    const table = data.map((r) => {
      const done = num(r.delivered) + num(r.partial);
      const decided = done + num(r.failed);
      return {
        name: byDay ? periodLabel(r.name, "day") : r.name,
        assigned: num(r.assigned),
        delivered: num(r.delivered),
        partial: num(r.partial),
        failed: num(r.failed),
        open: num(r.open),
        success: decided ? (done / decided) * 100 : null,
        hours: r.hours == null ? null : num(r.hours),
        value: round2(num(r.value)),
      };
    });
    const sum = (k: "assigned" | "delivered" | "partial" | "failed" | "open" | "value") => round2(table.reduce((s, r) => s + r[k], 0));
    const done = sum("delivered") + sum("partial");
    const rate = done + sum("failed") ? (done / (done + sum("failed"))) * 100 : null;
    return {
      title: "Delivery performance",
      subtitle: `${rangeText(p)} (by delivery date)${ctx.subtitle}`,
      figures: [
        { label: "Deliveries", value: String(sum("assigned")) },
        { label: "Success rate", value: rate == null ? "—" : `${rate.toFixed(1)}%` },
        { label: "Not delivered", value: String(sum("failed")) },
        { label: "Value delivered", value: formatMoney(sum("value")) },
      ],
      chart: { kind: byDay ? "column" : "bar", title: "Value delivered", labelKey: "name", series: [{ key: "value", label: "Value delivered" }], format: "money" },
      tables: [
        {
          columns: [
            { key: "name", label: byDay ? "Day" : "Team", width: 2 },
            { key: "assigned", label: "Deliveries", format: "int" },
            { key: "delivered", label: "Delivered", format: "int" },
            { key: "partial", label: "Partly", format: "int" },
            { key: "failed", label: "Failed", format: "int" },
            { key: "open", label: "Still open", format: "int" },
            { key: "success", label: "Success rate", format: "percent" },
            { key: "hours", label: "Avg time", format: "hours" },
            { key: "value", label: "Value delivered", format: "money", width: 1.3 },
          ],
          rows: table,
          totals: { name: "Total", assigned: sum("assigned"), delivered: sum("delivered"), partial: sum("partial"), failed: sum("failed"), open: sum("open"), success: rate, value: sum("value") },
          empty: "No deliveries in this period.",
        },
      ],
      notes: ["Success rate = delivered (fully or partly) ÷ deliveries with an outcome. Average time runs from leaving on the run (or assignment) to the outcome being recorded. Withdrawn deliveries are not counted."],
    };
  },
};

/* ---------------- Failed deliveries ---------------- */

const failedDeliveries: ReportDef = {
  slug: "failed-deliveries",
  title: "Failed deliveries",
  description: "Why deliveries failed — counts by reason and the list of failed attempts.",
  section: "Delivery",
  allowed: access.delivery,
  defaults: { days: 30 },
  filters: (o, user) => [{ kind: "range" }, ...scopeFilters(o, user, ["team"])],
  async run(p, ctx) {
    const list = await rows<{ completed_at: string; number: string; order_number: string; customer: string; team: string; reason: string | null; note: string | null; total: string }>(sql`
      select d.completed_at, d.number, o.number as order_number, coalesce(c.business_name, c.name) as customer, t.name as team, d.failure_reason as reason, d.note, o.total
        from deliveries d join orders o on o.id = d.order_id join customers c on c.id = o.customer_id join teams t on t.id = d.team_id
       where d.status = 'failed' and ${inRange("(d.completed_at at time zone 'Asia/Colombo')::date", p)} ${teamFilter(p.team)}
       order by d.completed_at desc`);
    const counts = new Map<string, number>();
    for (const r of list) counts.set(r.reason ?? "other", (counts.get(r.reason ?? "other") ?? 0) + 1);
    const byReason = [...counts.entries()]
      .map(([reason, count]) => ({ reason: FAILURE_REASONS[reason] ?? reason, count, share: list.length ? (count / list.length) * 100 : 0 }))
      .sort((a, b) => b.count - a.count);
    return {
      title: "Failed deliveries",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Failed deliveries", value: String(list.length) },
        ...(byReason[0] ? [{ label: "Most common reason", value: byReason[0].reason }] : []),
        { label: "Order value affected", value: formatMoney(list.reduce((s, r) => s + num(r.total), 0)) },
      ],
      chart: { kind: "bar", title: "Failures by reason", labelKey: "reason", series: [{ key: "count", label: "Failures" }], format: "int" },
      tables: [
        {
          title: "By reason",
          columns: [
            { key: "reason", label: "Reason", width: 3 },
            { key: "count", label: "Failures", format: "int" },
            { key: "share", label: "Share", format: "percent" },
          ],
          rows: byReason,
          totals: { reason: "Total", count: list.length, share: list.length ? 100 : null },
          empty: "No failed deliveries in this period.",
        },
        {
          title: "Failed attempts",
          columns: [
            { key: "date", label: "Date", format: "date", width: 1.2 },
            { key: "number", label: "Delivery", width: 1.1 },
            { key: "order", label: "Order", width: 1.5 },
            { key: "customer", label: "Customer", width: 2.2 },
            { key: "team", label: "Team", width: 1.6 },
            { key: "reason", label: "Reason", width: 2 },
            { key: "note", label: "Note", width: 2.4 },
            { key: "total", label: "Order value", format: "money" },
          ],
          rows: list.map((r) => ({
            date: new Date(r.completed_at).toISOString(),
            number: r.number,
            order: r.order_number,
            customer: r.customer,
            team: r.team,
            reason: FAILURE_REASONS[r.reason ?? ""] ?? r.reason,
            note: r.note,
            total: num(r.total),
          })),
          empty: "No failed deliveries in this period.",
        },
      ],
    };
  },
};

/* ---------------- Orders by status ---------------- */

const ordersByStatus: ReportDef = {
  slug: "orders-by-status",
  title: "Orders by status",
  description: "Call-center orders taken in the period, by where they are now: draft, confirmed, with a team, delivered, failed, cancelled.",
  section: "Delivery",
  allowed: access.delivery,
  defaults: { days: 30 },
  filters: (o, user) => [{ kind: "range" }, ...scopeFilters(o, user, ["area", "team"])],
  async run(p, ctx) {
    const areaFilter = p.area === "none" ? sql`and o.area_id is null` : p.area ? sql`and o.area_id = ${p.area}` : sql``;
    const team = p.team ? sql`and exists (select 1 from deliveries d where d.order_id = o.id and d.team_id = ${p.team})` : sql``;
    const data = await rows<{ status: string; count: string; value: string }>(sql`
      select o.status, count(*) as count, coalesce(sum(o.total), 0) as value
        from orders o
       where ${inRange("(o.created_at at time zone 'Asia/Colombo')::date", p)} ${areaFilter} ${team}
       group by o.status`);
    const total = data.reduce((s, r) => s + num(r.count), 0);
    const table = (Object.keys(ORDER_STATUS) as (keyof typeof ORDER_STATUS)[])
      .map((status) => {
        const r = data.find((x) => x.status === status);
        return { status: ORDER_STATUS[status].label, count: num(r?.count), value: round2(num(r?.value)), share: total ? (num(r?.count) / total) * 100 : 0 };
      })
      .filter((r) => r.count > 0);
    return {
      title: "Orders by status",
      subtitle: `Orders taken ${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Orders taken", value: String(total) },
        { label: "Order value", value: formatMoney(table.reduce((s, r) => s + r.value, 0)) },
      ],
      chart: { kind: "bar", title: "Orders by status", labelKey: "status", series: [{ key: "count", label: "Orders" }], format: "int" },
      tables: [
        {
          columns: [
            { key: "status", label: "Status", width: 2.2 },
            { key: "count", label: "Orders", format: "int" },
            { key: "share", label: "Share", format: "percent" },
            { key: "value", label: "Order value", format: "money" },
          ],
          rows: table,
          totals: { status: "Total", count: total, share: total ? 100 : null, value: round2(table.reduce((s, r) => s + r.value, 0)) },
          empty: "No orders taken in this period.",
        },
      ],
      notes: ["Order value is the value taken on the phone; for delivered value see Delivery performance or Sales."],
    };
  },
};

export const DELIVERY_REPORTS = [deliveryPerformance, failedDeliveries, ordersByStatus];
