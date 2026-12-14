import "server-only";
import { sql } from "drizzle-orm";
import { formatMoney } from "@/lib/format";
import { access, FACTS, factsWhere, num, period, periodLabel, periodsInRange, rangeText, round2, rows } from "./core";
import { groupByPeriod, scopeFilters, type ReportDef } from "./registry-types";

/* ---------------- Sales summary (POS vs orders over time) ---------------- */

const salesSummary: ReportDef = {
  slug: "sales-summary",
  title: "Sales summary",
  description: "Sales by day, week or month — POS invoices and delivered orders side by side, with discounts.",
  section: "Sales",
  allowed: access.sales,
  defaults: { days: 30, group: "day" },
  filters: (o, user) => [{ kind: "range" }, groupByPeriod, ...scopeFilters(o, user, ["team", "area"])],
  async run(p, ctx) {
    const data = await rows<{ bucket: string; source: string; revenue: string; gross: string; docs: string }>(sql`
      select ${period(sql`f.at`, p.group)} as bucket, f.source, sum(f.revenue) as revenue, sum(f.gross) as gross, count(distinct f.doc_id) as docs
        from (${FACTS}) f where ${factsWhere(p)}
       group by 1, 2`);
    const table = periodsInRange(p.from, p.to, p.group).map((b) => {
      const pos = data.find((r) => r.bucket === b && r.source === "pos");
      const ord = data.find((r) => r.bucket === b && r.source === "order");
      const posRev = round2(num(pos?.revenue));
      const ordRev = round2(num(ord?.revenue));
      return {
        period: periodLabel(b, p.group),
        pos: posRev,
        invoices: num(pos?.docs),
        orders: ordRev,
        deliveries: num(ord?.docs),
        total: round2(posRev + ordRev),
        discounts: round2(num(pos?.gross) + num(ord?.gross) - posRev - ordRev),
      };
    });
    const sum = (k: keyof (typeof table)[number]) => round2(table.reduce((s, r) => s + Number(r[k]), 0));
    return {
      title: "Sales summary",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Total sales", value: formatMoney(sum("total")) },
        { label: "POS invoices", value: `${formatMoney(sum("pos"))} · ${sum("invoices")}` },
        { label: "Delivered orders", value: `${formatMoney(sum("orders"))} · ${sum("deliveries")}` },
        { label: "Discounts given", value: formatMoney(sum("discounts")) },
      ],
      chart: { kind: "column", title: "Sales by channel", labelKey: "period", series: [{ key: "pos", label: "POS" }, { key: "orders", label: "Delivered orders" }], format: "money" },
      tables: [
        {
          columns: [
            { key: "period", label: p.group === "month" ? "Month" : p.group === "week" ? "Week" : "Day", width: 2 },
            { key: "pos", label: "POS sales", format: "money" },
            { key: "invoices", label: "Invoices", format: "int" },
            { key: "orders", label: "Delivered orders", format: "money" },
            { key: "deliveries", label: "Deliveries", format: "int" },
            { key: "total", label: "Total", format: "money" },
            { key: "discounts", label: "Discounts", format: "money" },
          ],
          rows: table,
          totals: { period: "Total", pos: sum("pos"), invoices: sum("invoices"), orders: sum("orders"), deliveries: sum("deliveries"), total: sum("total"), discounts: sum("discounts") },
        },
      ],
      notes: ["Delivered orders count when the goods are handed over, at the value delivered. Discounts = line discounts plus invoice/order discounts (a price typed below the list price isn't counted as a discount)."],
    };
  },
};

/* ---------------- By product / category ---------------- */

const salesByProduct: ReportDef = {
  slug: "sales-by-product",
  title: "Sales by product",
  description: "Quantity and value sold per product or category, from the vehicles and on delivered orders.",
  section: "Sales",
  allowed: access.sales,
  defaults: { days: 30, group: "product" },
  filters: (o, user) => [
    { kind: "range" },
    { kind: "select", name: "group", label: "Show", options: [{ value: "product", label: "Products" }, { value: "category", label: "Categories" }] },
    ...scopeFilters(o, user, ["team", "category"]),
  ],
  async run(p, ctx) {
    const byCategory = p.group === "category";
    const data = await rows<{ name: string; sku: string | null; unit: string | null; qty: string; revenue: string; pos: string; orders: string; docs: string }>(
      byCategory
        ? sql`select coalesce(parent.name || ' › ', '') || c.name as name, null as sku, null as unit, sum(f.qty) as qty, sum(f.revenue) as revenue,
                     sum(f.revenue) filter (where f.source = 'pos') as pos, sum(f.revenue) filter (where f.source = 'order') as orders, count(distinct f.doc_id) as docs
                from (${FACTS}) f join products pr on pr.id = f.product_id join categories c on c.id = pr.category_id left join categories parent on parent.id = c.parent_id
               where ${factsWhere(p)} group by 1 order by sum(f.revenue) desc`
        : sql`select pr.name, pr.sku, pr.unit, sum(f.qty) as qty, sum(f.revenue) as revenue,
                     sum(f.revenue) filter (where f.source = 'pos') as pos, sum(f.revenue) filter (where f.source = 'order') as orders, count(distinct f.doc_id) as docs
                from (${FACTS}) f join products pr on pr.id = f.product_id
               where ${factsWhere(p)} group by pr.id, pr.name, pr.sku, pr.unit order by sum(f.revenue) desc`,
    );
    const total = data.reduce((s, r) => s + num(r.revenue), 0);
    const table = data.map((r) => ({
      name: r.name,
      sku: r.sku,
      qty: num(r.qty),
      unit: r.unit,
      pos: round2(num(r.pos)),
      orders: round2(num(r.orders)),
      revenue: round2(num(r.revenue)),
      share: total ? (num(r.revenue) / total) * 100 : 0,
      docs: num(r.docs),
    }));
    return {
      title: byCategory ? "Sales by category" : "Sales by product",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Total sales", value: formatMoney(total) },
        { label: byCategory ? "Categories sold" : "Products sold", value: String(table.length) },
        ...(table[0] ? [{ label: "Best seller", value: `${table[0].name}` }] : []),
      ],
      chart: { kind: "bar", title: `Top ${byCategory ? "categories" : "products"} by sales`, labelKey: "name", series: [{ key: "revenue", label: "Sales" }], format: "money", limit: 10 },
      tables: [
        {
          columns: [
            { key: "name", label: byCategory ? "Category" : "Product", width: 3 },
            ...(byCategory ? [] : [{ key: "sku", label: "SKU", width: 1.4 }, { key: "unit", label: "Unit", width: 0.7 }]),
            { key: "qty", label: "Qty sold", format: "qty" as const },
            { key: "pos", label: "POS", format: "money" as const },
            { key: "orders", label: "Orders", format: "money" as const },
            { key: "revenue", label: "Total", format: "money" as const },
            { key: "share", label: "Share", format: "percent" as const, width: 0.8 },
          ],
          rows: table,
          totals: { name: "Total", pos: round2(table.reduce((s, r) => s + r.pos, 0)), orders: round2(table.reduce((s, r) => s + r.orders, 0)), revenue: round2(total), share: total ? 100 : 0 },
          empty: "Nothing was sold in this period.",
        },
      ],
    };
  },
};

/* ---------------- By customer ---------------- */

const salesByCustomer: ReportDef = {
  slug: "sales-by-customer",
  title: "Sales by customer",
  description: "Who buys the most: value, number of invoices and deliveries, and last purchase per customer.",
  section: "Sales",
  allowed: access.sales,
  defaults: { days: 90 },
  filters: (o, user) => [{ kind: "range" }, ...scopeFilters(o, user, ["team", "area"])],
  async run(p, ctx) {
    const data = await rows<{ customer_id: string | null; name: string | null; code: string | null; area: string | null; revenue: string; docs: string; last_at: string }>(sql`
      select f.customer_id, coalesce(c.business_name, c.name) as name, c.code, a.name as area,
             sum(f.revenue) as revenue, count(distinct f.doc_id) as docs, max(f.at) as last_at
        from (${FACTS}) f left join customers c on c.id = f.customer_id left join areas a on a.id = c.area_id
       where ${factsWhere(p)}
       group by f.customer_id, c.business_name, c.name, c.code, a.name
       order by sum(f.revenue) desc`);
    const total = data.reduce((s, r) => s + num(r.revenue), 0);
    const table = data.map((r) => ({
      name: r.customer_id ? r.name : "Walk-in customers",
      code: r.code,
      area: r.area,
      docs: num(r.docs),
      revenue: round2(num(r.revenue)),
      average: num(r.docs) ? round2(num(r.revenue) / num(r.docs)) : 0,
      share: total ? (num(r.revenue) / total) * 100 : 0,
      last: r.last_at ? new Date(r.last_at).toISOString() : null,
    }));
    return {
      title: "Sales by customer",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Total sales", value: formatMoney(total) },
        { label: "Customers who bought", value: String(table.filter((r) => r.code).length) },
      ],
      chart: { kind: "bar", title: "Top customers", labelKey: "name", series: [{ key: "revenue", label: "Sales" }], format: "money", limit: 10 },
      tables: [
        {
          columns: [
            { key: "name", label: "Customer", width: 3 },
            { key: "code", label: "Code", width: 1.2 },
            { key: "area", label: "Area", width: 1.4 },
            { key: "docs", label: "Invoices + deliveries", format: "int" },
            { key: "average", label: "Average", format: "money" },
            { key: "revenue", label: "Sales", format: "money" },
            { key: "share", label: "Share", format: "percent", width: 0.8 },
            { key: "last", label: "Last purchase", format: "date", width: 1.3 },
          ],
          rows: table,
          totals: { name: "Total", docs: table.reduce((s, r) => s + r.docs, 0), revenue: round2(total), share: total ? 100 : 0 },
          empty: "No sales in this period.",
        },
      ],
    };
  },
};

/* ---------------- By team / rep / area ---------------- */

const salesByTeam: ReportDef = {
  slug: "sales-by-team",
  title: "Sales by team, rep or area",
  description: "Compare delivery teams, the people who sold or delivered, and the areas they cover.",
  section: "Sales",
  allowed: access.sales,
  defaults: { days: 30, group: "team" },
  filters: (o, user) => [
    { kind: "range" },
    { kind: "select", name: "group", label: "Show", options: [{ value: "team", label: "Teams" }, { value: "rep", label: "Sales reps / leaders" }, { value: "area", label: "Areas" }] },
    ...scopeFilters(o, user, ["team"]),
  ],
  async run(p, ctx) {
    const key = p.group === "rep" ? sql`coalesce(f.rep_name, '—')` : p.group === "area" ? sql`coalesce(a.name, 'No area')` : sql`coalesce(t.name, '—')`;
    const data = await rows<{ name: string; pos: string; orders: string; invoices: string; deliveries: string; customers: string }>(sql`
      select ${key} as name,
             coalesce(sum(f.revenue) filter (where f.source = 'pos'), 0) as pos,
             coalesce(sum(f.revenue) filter (where f.source = 'order'), 0) as orders,
             count(distinct f.doc_id) filter (where f.source = 'pos') as invoices,
             count(distinct f.doc_id) filter (where f.source = 'order') as deliveries,
             count(distinct f.customer_id) as customers
        from (${FACTS}) f left join teams t on t.id = f.team_id left join areas a on a.id = f.area_id
       where ${factsWhere(p)}
       group by 1 order by sum(f.revenue) desc`);
    const table = data.map((r) => ({
      name: r.name,
      pos: round2(num(r.pos)),
      invoices: num(r.invoices),
      orders: round2(num(r.orders)),
      deliveries: num(r.deliveries),
      customers: num(r.customers),
      total: round2(num(r.pos) + num(r.orders)),
    }));
    const label = p.group === "rep" ? "Person" : p.group === "area" ? "Area" : "Team";
    const sum = (k: "pos" | "orders" | "total" | "invoices" | "deliveries") => round2(table.reduce((s, r) => s + r[k], 0));
    return {
      title: `Sales by ${label.toLowerCase()}`,
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      chart: { kind: "bar", title: `Sales by ${label.toLowerCase()}`, labelKey: "name", series: [{ key: "pos", label: "POS" }, { key: "orders", label: "Delivered orders" }], format: "money", limit: 12 },
      tables: [
        {
          columns: [
            { key: "name", label, width: 2.5 },
            { key: "pos", label: "POS sales", format: "money" },
            { key: "invoices", label: "Invoices", format: "int" },
            { key: "orders", label: "Delivered orders", format: "money" },
            { key: "deliveries", label: "Deliveries", format: "int" },
            { key: "customers", label: "Customers", format: "int" },
            { key: "total", label: "Total", format: "money" },
          ],
          rows: table,
          totals: { name: "Total", pos: sum("pos"), invoices: sum("invoices"), orders: sum("orders"), deliveries: sum("deliveries"), total: sum("total") },
          empty: "No sales in this period.",
        },
      ],
      notes:
        p.group === "rep"
          ? ["POS sales count for the person who rang up the invoice; delivered orders for the person who recorded the delivery."]
          : p.group === "area"
            ? ["POS sales to walk-in customers have no area."]
            : undefined,
    };
  },
};

export const SALES_REPORTS = [salesSummary, salesByProduct, salesByCustomer, salesByTeam];

