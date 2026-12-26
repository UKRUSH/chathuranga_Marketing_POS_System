import "server-only";
import { sql } from "drizzle-orm";
import { formatDate, formatMoney } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { access, FACTS, num, rangeText, round2, rows } from "./core";
import { scopeFilters, type ReportDef } from "./registry-types";
import type { ReportColumn } from "./types";

const categoryFilter = (category: string) =>
  category ? sql`and p.category_id in (select id from categories where id = ${category} or parent_id = ${category})` : sql``;

/* ---------------- Stock on hand & value ---------------- */

const stockOnHand: ReportDef = {
  slug: "stock-on-hand",
  title: "Stock on hand & value",
  description: "Every product's warehouse stock, what is reserved, on vehicles and damaged — with low and out-of-stock flags.",
  section: "Inventory",
  allowed: access.inventory,
  snapshot: true,
  defaults: { stock: "" },
  filters: (o, user) => [
    ...scopeFilters(o, user, ["category"]),
    {
      kind: "select",
      name: "stock",
      label: "Show",
      options: [
        { value: "", label: "All products" },
        { value: "low", label: "Low & out of stock" },
        { value: "out", label: "Out of stock" },
        { value: "damaged", label: "With damaged stock" },
      ],
    },
  ],
  async run(p, ctx) {
    const data = await rows<{ name: string; sku: string; unit: string; category: string; on_hand: string; reserved: string; damaged: string; on_vehicles: string; reorder: string; cost: string }>(sql`
      select p.name, p.sku, p.unit, c.name as category,
             coalesce(ws.on_hand, 0) as on_hand, coalesce(ws.reserved, 0) as reserved, coalesce(ws.damaged, 0) as damaged,
             coalesce((select sum(vs.on_hand) from vehicle_stock vs where vs.product_id = p.id), 0) as on_vehicles,
             p.reorder_level as reorder, coalesce(nullif(ws.avg_cost, 0), p.cost_price) as cost
        from products p join categories c on c.id = p.category_id left join warehouse_stock ws on ws.product_id = p.id
       where p.is_active ${categoryFilter(p.category)}
       order by p.name`);
    let table = data.map((r) => {
      const available = round2(num(r.on_hand) - num(r.reserved));
      const status = available <= 0 ? "Out of stock" : available <= num(r.reorder) ? "Low" : "OK";
      const cost = num(r.cost);
      return {
        name: r.name,
        sku: r.sku,
        category: r.category,
        unit: r.unit,
        on_hand: num(r.on_hand),
        reserved: num(r.reserved),
        available,
        on_vehicles: num(r.on_vehicles),
        damaged: num(r.damaged),
        reorder: num(r.reorder),
        status,
        cost,
        value: round2((num(r.on_hand) + num(r.on_vehicles)) * cost),
      };
    });
    if (p.stock === "low") table = table.filter((r) => r.status !== "OK");
    else if (p.stock === "out") table = table.filter((r) => r.status === "Out of stock");
    else if (p.stock === "damaged") table = table.filter((r) => r.damaged > 0);
    const value = round2(table.reduce((s, r) => s + r.value, 0));
    const columns: ReportColumn[] = [
      { key: "name", label: "Product", width: 2.6 },
      { key: "sku", label: "SKU", width: 1.3 },
      { key: "category", label: "Category", width: 1.5 },
      { key: "on_hand", label: "On hand", format: "qty" },
      { key: "reserved", label: "Reserved", format: "qty" },
      { key: "available", label: "Available", format: "qty" },
      { key: "on_vehicles", label: "On vehicles", format: "qty" },
      { key: "damaged", label: "Damaged", format: "qty" },
      { key: "reorder", label: "Alert level", format: "qty" },
      { key: "status", label: "Status", width: 1.1 },
      ...(ctx.canSeeCost ? [{ key: "cost", label: "Avg cost", format: "money" as const }, { key: "value", label: "Stock value", format: "money" as const, width: 1.3 }] : []),
    ];
    return {
      title: "Stock on hand & value",
      subtitle: `As of ${formatDate(new Date())}${ctx.subtitle}`,
      figures: [
        { label: "Products", value: String(table.length) },
        { label: "Low stock", value: String(table.filter((r) => r.status === "Low").length) },
        { label: "Out of stock", value: String(table.filter((r) => r.status === "Out of stock").length) },
        ...(ctx.canSeeCost ? [{ label: "Stock value (at cost)", value: formatMoney(value) }] : []),
      ],
      chart: ctx.canSeeCost
        ? { kind: "bar", title: "Where the stock value is", labelKey: "name", series: [{ key: "value", label: "Stock value" }], format: "money", limit: 10 }
        : { kind: "bar", title: "Most stock available", labelKey: "name", series: [{ key: "available", label: "Available" }], format: "qty", limit: 10 },
      tables: [{ columns, rows: table, totals: ctx.canSeeCost ? { name: "Total", value } : undefined, empty: "No products match." }],
      notes: ["Available = on hand − reserved for confirmed orders. Stock value covers the warehouse and the vehicles, at average cost."],
    };
  },
};

/* ---------------- Movement summary ---------------- */

const stockMovements: ReportDef = {
  slug: "stock-movements",
  title: "Stock movement summary",
  description: "For each product: opening stock, what came in and went out by reason, and closing stock.",
  section: "Inventory",
  allowed: access.inventory,
  defaults: { days: 30 },
  filters: (o, user) => [{ kind: "range" }, ...scopeFilters(o, user, ["category"])],
  async run(p, ctx) {
    const data = await rows<Record<string, string>>(sql`
      with m as (
        select sm.* from stock_movements sm join products p on p.id = sm.product_id
         where (sm.created_at at time zone 'Asia/Colombo')::date between ${p.from}::date and ${p.to}::date ${categoryFilter(p.category)}
      ), opening as (
        select distinct on (sm.product_id) sm.product_id, sm.balance_after
          from stock_movements sm where (sm.created_at at time zone 'Asia/Colombo')::date < ${p.from}::date
         order by sm.product_id, sm.created_at desc, sm.id desc
      )
      select p.name, p.sku, p.unit,
             coalesce(o.balance_after, 0) as opening,
             coalesce(sum(m.quantity) filter (where m.type = 'receipt'), 0) as received,
             coalesce(sum(m.quantity) filter (where m.type = 'adjustment'), 0) as adjusted,
             coalesce(sum(m.quantity) filter (where m.type in ('damage', 'damage_restore')), 0) as damaged,
             coalesce(sum(m.quantity) filter (where m.type = 'transfer_out'), 0) as to_vehicles,
             coalesce(sum(m.quantity) filter (where m.type = 'transfer_in'), 0) as from_vehicles,
             coalesce(sum(m.quantity) filter (where m.type = 'order_delivery'), 0) as delivered,
             coalesce(sum(m.quantity) filter (where m.type in ('customer_return', 'sale', 'sale_void')), 0) as returns,
             coalesce(sum(m.quantity) filter (where m.quantity > 0), 0) as stock_in,
             coalesce(-sum(m.quantity) filter (where m.quantity < 0), 0) as stock_out,
             coalesce(sum(m.quantity), 0) as net
        from products p
        left join m on m.product_id = p.id
        left join opening o on o.product_id = p.id
       where (m.id is not null or coalesce(o.balance_after, 0) <> 0) ${categoryFilter(p.category)}
       group by p.id, p.name, p.sku, p.unit, o.balance_after
       order by p.name`);
    const keys = ["opening", "received", "adjusted", "damaged", "to_vehicles", "from_vehicles", "delivered", "returns", "stock_in", "stock_out", "net"];
    const table = data.map((r) => {
      const row: Record<string, string | number> = { name: r.name, sku: r.sku };
      for (const k of keys) row[k] = num(r[k]);
      row.closing = round2(num(r.opening) + num(r.net));
      return row;
    });
    const q = (key: string, label: string): ReportColumn => ({ key, label, format: "qty" });
    return {
      title: "Stock movement summary",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Products moved", value: String(table.filter((r) => Number(r.stock_in) || Number(r.stock_out)).length) },
        { label: "Units in", value: formatQty(table.reduce((s, r) => s + Number(r.stock_in), 0)) },
        { label: "Units out", value: formatQty(table.reduce((s, r) => s + Number(r.stock_out), 0)) },
      ],
      chart: { kind: "bar", title: "Busiest products (units in and out)", labelKey: "name", series: [{ key: "stock_in", label: "In" }, { key: "stock_out", label: "Out" }], format: "qty", limit: 10 },
      tables: [
        {
          columns: [
            { key: "name", label: "Product", width: 2.6 },
            { key: "sku", label: "SKU", width: 1.3 },
            q("opening", "Opening"),
            q("received", "Received"),
            q("adjusted", "Adjusted"),
            q("damaged", "Damaged"),
            q("to_vehicles", "To vehicles"),
            q("from_vehicles", "From vehicles"),
            q("delivered", "Delivered"),
            q("returns", "Cust. returns"),
            q("closing", "Closing"),
          ],
          rows: table,
          empty: "No stock moved in this period.",
        },
      ],
      notes: ["Sellable warehouse stock only. Negative numbers are stock going out. Damaged = moved to damaged stock (restored stock counts back in)."],
    };
  },
};

/* ---------------- Damaged stock ---------------- */

const damagedStock: ReportDef = {
  slug: "damaged-stock",
  title: "Damaged stock",
  description: "The damage register for the period, with quantities and their cost.",
  section: "Inventory",
  allowed: access.inventory,
  defaults: { days: 90 },
  filters: (o, user) => [{ kind: "range" }, ...scopeFilters(o, user, ["category"])],
  async run(p, ctx) {
    const data = await rows<{ created_at: string; number: string; name: string; unit: string; quantity: string; reason: string; by: string | null; cost: string }>(sql`
      select ds.created_at, ds.number, p.name, p.unit, ds.quantity, ds.reason, ds.created_by_name as by, coalesce(nullif(ws.avg_cost, 0), p.cost_price) as cost
        from damaged_stock ds join products p on p.id = ds.product_id left join warehouse_stock ws on ws.product_id = p.id
       where (ds.created_at at time zone 'Asia/Colombo')::date between ${p.from}::date and ${p.to}::date ${categoryFilter(p.category)}
       order by ds.created_at desc`);
    const returned = await rows<{ created_at: string; number: string; name: string; quantity: string; reason: string; by: string; cost: string }>(sql`
      select r.created_at, r.number, ri.product_name as name, ri.quantity, r.reason, r.created_by_name as by, coalesce(nullif(ws.avg_cost, 0), p.cost_price) as cost
        from refund_items ri join refunds r on r.id = ri.refund_id join products p on p.id = ri.product_id left join warehouse_stock ws on ws.product_id = p.id
       where ri.damaged and (r.created_at at time zone 'Asia/Colombo')::date between ${p.from}::date and ${p.to}::date ${categoryFilter(p.category)}`);
    const table = [
      ...data.map((r) => ({ date: new Date(r.created_at).toISOString(), number: r.number, name: r.name, source: "Warehouse", quantity: num(r.quantity), reason: r.reason, by: r.by, value: round2(num(r.quantity) * num(r.cost)) })),
      ...returned.map((r) => ({ date: new Date(r.created_at).toISOString(), number: r.number, name: r.name, source: "Customer return", quantity: num(r.quantity), reason: r.reason, by: r.by, value: round2(num(r.quantity) * num(r.cost)) })),
    ].sort((a, b) => b.date.localeCompare(a.date));
    const byProduct = new Map<string, number>();
    for (const r of table) byProduct.set(r.name, (byProduct.get(r.name) ?? 0) + r.quantity);
    const chartRows = [...byProduct.entries()].map(([name, quantity]) => ({ name, quantity })).sort((a, b) => b.quantity - a.quantity);
    const value = round2(table.reduce((s, r) => s + r.value, 0));
    return {
      title: "Damaged stock",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [{ label: "Damage records", value: String(table.length) }, ...(ctx.canSeeCost ? [{ label: "Cost of damaged goods", value: formatMoney(value) }] : [])],
      chart: { kind: "bar", title: "Damaged units by product", labelKey: "name", series: [{ key: "quantity", label: "Units" }], format: "qty", table: 1, limit: 10 },
      tables: [
        {
          columns: [
            { key: "date", label: "Date", format: "date", width: 1.2 },
            { key: "number", label: "Number", width: 1.1 },
            { key: "name", label: "Product", width: 2.4 },
            { key: "source", label: "Where", width: 1.3 },
            { key: "quantity", label: "Qty", format: "qty" },
            { key: "reason", label: "Reason", width: 3 },
            { key: "by", label: "Recorded by", width: 1.5 },
            ...(ctx.canSeeCost ? [{ key: "value", label: "Cost", format: "money" as const }] : []),
          ],
          rows: table,
          totals: ctx.canSeeCost ? { number: "Total", value } : undefined,
          empty: "Nothing was damaged in this period.",
        },
        { title: "By product", columns: [{ key: "name", label: "Product", width: 3 }, { key: "quantity", label: "Units damaged", format: "qty" }], rows: chartRows },
      ],
    };
  },
};

/* ---------------- Slow-moving stock ---------------- */

const slowMoving: ReportDef = {
  slug: "slow-moving",
  title: "Slow-moving stock",
  description: "Products with stock but few or no sales lately — how many days the stock would last at the current pace.",
  section: "Inventory",
  allowed: (u) => access.inventory(u),
  snapshot: true,
  defaults: { daysParam: "60" },
  filters: (o, user) => [
    { kind: "select", name: "days", label: "Sales over the last", options: [{ value: "30", label: "30 days" }, { value: "60", label: "60 days" }, { value: "90", label: "90 days" }, { value: "180", label: "180 days" }] },
    ...scopeFilters(o, user, ["category"]),
  ],
  async run(p, ctx) {
    const days = Math.min(365, Math.max(7, Number(p.days) || 60));
    const data = await rows<{ name: string; sku: string; unit: string; stock: string; sold: string; last_at: string | null; cost: string }>(sql`
      with f as (select * from (${FACTS}) x)
      select p.name, p.sku, p.unit,
             coalesce(ws.on_hand, 0) + coalesce((select sum(vs.on_hand) from vehicle_stock vs where vs.product_id = p.id), 0) as stock,
             coalesce((select sum(f.qty) from f where f.product_id = p.id and f.at >= now() - make_interval(days => ${days}::int)), 0) as sold,
             (select max(f.at) from f where f.product_id = p.id) as last_at,
             coalesce(nullif(ws.avg_cost, 0), p.cost_price) as cost
        from products p left join warehouse_stock ws on ws.product_id = p.id
       where p.is_active ${categoryFilter(p.category)}`);
    const now = Date.now();
    const table = data
      .map((r) => {
        const stock = num(r.stock);
        const sold = num(r.sold);
        const perDay = sold / days;
        return {
          name: r.name,
          sku: r.sku,
          unit: r.unit,
          stock,
          sold,
          last: r.last_at ? new Date(r.last_at).toISOString() : null,
          idle: r.last_at ? Math.floor((now - new Date(r.last_at).getTime()) / 86_400_000) : null,
          cover: perDay > 0 ? Math.round(stock / perDay) : null,
          value: round2(stock * num(r.cost)),
        };
      })
      .filter((r) => r.stock > 0)
      .sort((a, b) => (a.cover ?? Infinity) === (b.cover ?? Infinity) ? b.value - a.value : (b.cover ?? Infinity) - (a.cover ?? Infinity));
    const idleValue = round2(table.filter((r) => r.sold === 0).reduce((s, r) => s + r.value, 0));
    return {
      title: "Slow-moving stock",
      subtitle: `Sales over the last ${days} days, stock as of ${formatDate(new Date())}${ctx.subtitle}`,
      figures: [
        { label: `No sales in ${days} days`, value: String(table.filter((r) => r.sold === 0).length) },
        ...(ctx.canSeeCost ? [{ label: "Value sitting unsold", value: formatMoney(idleValue) }] : []),
      ],
      chart: ctx.canSeeCost
        ? { kind: "bar", title: "Stock value of the slowest products", labelKey: "name", series: [{ key: "value", label: "Stock value" }], format: "money", limit: 10 }
        : { kind: "bar", title: "Stock of the slowest products", labelKey: "name", series: [{ key: "stock", label: "In stock" }], format: "qty", limit: 10 },
      tables: [
        {
          columns: [
            { key: "name", label: "Product", width: 2.6 },
            { key: "sku", label: "SKU", width: 1.3 },
            { key: "stock", label: "In stock", format: "qty" },
            { key: "sold", label: `Sold (${days} d)`, format: "qty" },
            { key: "cover", label: "Days of stock", format: "int" },
            { key: "last", label: "Last sold", format: "date", width: 1.2 },
            { key: "idle", label: "Days since", format: "int" },
            ...(ctx.canSeeCost ? [{ key: "value", label: "Stock value", format: "money" as const }] : []),
          ],
          rows: table,
          empty: "No products in stock.",
        },
      ],
      notes: ["In stock = warehouse + vehicles. Days of stock = stock ÷ average daily sales over the period (blank when nothing sold). Slowest first."],
    };
  },
};

/* ---------------- Orders waiting for stock (backorders) ---------------- */

const backorders: ReportDef = {
  slug: "backorders",
  title: "Orders waiting for stock",
  description: "Confirmed orders that need more than the warehouse had: what is still to fill, by product and by order.",
  section: "Inventory",
  allowed: access.inventory,
  snapshot: true,
  defaults: {},
  filters: (o, user) => scopeFilters(o, user, ["category"]),
  async run(p, ctx) {
    const lines = await rows<{
      number: string; customer: string; phone: string; confirmed_at: string | null; created_at: string; delivery_date: string;
      name: string; sku: string; unit: string; quantity: string; reserved: string; on_hand: string; ws_reserved: string;
    }>(sql`
      select o.number, coalesce(c.business_name, c.name) as customer, o.contact_phone as phone, o.confirmed_at, o.created_at, o.delivery_date::text as delivery_date,
             p.name, p.sku, p.unit, oi.quantity, oi.reserved_quantity as reserved,
             coalesce(ws.on_hand, 0) as on_hand, coalesce(ws.reserved, 0) as ws_reserved
        from order_items oi
        join orders o on o.id = oi.order_id
        join customers c on c.id = o.customer_id
        join products p on p.id = oi.product_id
        left join warehouse_stock ws on ws.product_id = p.id
       where o.status = 'confirmed' and oi.quantity > oi.reserved_quantity ${categoryFilter(p.category)}
       order by coalesce(o.confirmed_at, o.created_at), o.number, p.name`);
    const orderRows = lines.map((r) => ({
      since: new Date(r.confirmed_at ?? r.created_at).toISOString(),
      number: r.number,
      customer: r.customer,
      phone: r.phone,
      delivery: r.delivery_date,
      name: r.name,
      sku: r.sku,
      ordered: num(r.quantity),
      reserved: num(r.reserved),
      to_fill: round2(num(r.quantity) - num(r.reserved)),
    }));
    const byProduct = new Map<string, { name: string; sku: string; unit: string; to_fill: number; orders: Set<string>; free: number; since: string }>();
    for (const r of lines) {
      const k = r.sku;
      const e = byProduct.get(k) ?? { name: r.name, sku: r.sku, unit: r.unit, to_fill: 0, orders: new Set<string>(), free: Math.max(0, round2(num(r.on_hand) - num(r.ws_reserved))), since: new Date(r.confirmed_at ?? r.created_at).toISOString() };
      e.to_fill = round2(e.to_fill + num(r.quantity) - num(r.reserved));
      e.orders.add(r.number);
      byProduct.set(k, e);
    }
    const productRows = [...byProduct.values()]
      .map((e) => ({ name: e.name, sku: e.sku, to_fill: e.to_fill, free: e.free, orders: e.orders.size, since: e.since }))
      .sort((a, b) => a.since.localeCompare(b.since));
    const orderCount = new Set(orderRows.map((r) => r.number)).size;
    return {
      title: "Orders waiting for stock",
      subtitle: `As of ${formatDate(new Date())}${ctx.subtitle}`,
      figures: [
        { label: "Orders waiting", value: String(orderCount) },
        { label: "Products to fill", value: String(productRows.length) },
        { label: "Order lines short", value: String(orderRows.length) },
      ],
      chart: { kind: "bar", title: "Most still to fill", labelKey: "name", series: [{ key: "to_fill", label: "Still to fill" }], format: "qty", limit: 10 },
      tables: [
        {
          title: "By product",
          columns: [
            { key: "name", label: "Product", width: 2.6 },
            { key: "sku", label: "SKU", width: 1.3 },
            { key: "to_fill", label: "Still to fill", format: "qty" },
            { key: "free", label: "Free in warehouse", format: "qty" },
            { key: "orders", label: "Orders", format: "qty" },
            { key: "since", label: "Oldest order", format: "date", width: 1.2 },
          ],
          rows: productRows,
          empty: "No order is waiting for stock.",
        },
        {
          title: "By order",
          columns: [
            { key: "since", label: "Confirmed", format: "date", width: 1.2 },
            { key: "number", label: "Order", width: 1.5 },
            { key: "customer", label: "Customer", width: 2 },
            { key: "phone", label: "Phone", width: 1.3 },
            { key: "delivery", label: "Delivery date", format: "date", width: 1.2 },
            { key: "name", label: "Product", width: 2.2 },
            { key: "ordered", label: "Ordered", format: "qty" },
            { key: "reserved", label: "Reserved", format: "qty" },
            { key: "to_fill", label: "Still to fill", format: "qty" },
          ],
          rows: orderRows,
          empty: "No order is waiting for stock.",
        },
      ],
      notes: [
        "An order can be confirmed with too little stock. What is in the warehouse is reserved for it; the rest is reserved automatically when stock arrives, oldest order first.",
        "An order goes to a delivery team only once everything is reserved.",
      ],
    };
  },
};

export const INVENTORY_REPORTS = [stockOnHand, backorders, stockMovements, damagedStock, slowMoving];
