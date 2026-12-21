import "server-only";
import { sql } from "drizzle-orm";
import { can } from "@/lib/auth/permissions";
import { customerDocuments } from "@/lib/data/payments";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/payment-labels";
import { customerBalance } from "@/lib/payments";
import { formatPhone } from "@/lib/phone";
import { access, FACTS, factsWhere, num, period, periodLabel, periodsInRange, rangeText, round2, rows } from "./core";
import { scopeFilters, type ReportDef } from "./registry-types";
import type { ReportColumn, ReportResult } from "./types";

const dateIn = (expr: string, p: { from: string; to: string }) => sql`(${sql.raw(expr)} at time zone 'Asia/Colombo')::date between ${p.from}::date and ${p.to}::date`;

/* ---------------- Collections ---------------- */

const collections: ReportDef = {
  slug: "collections",
  title: "Collections",
  description: "Money received by day, method or collector — cash, bank transfers, cards and cheques — plus what still awaits verification.",
  section: "Financial",
  allowed: access.financial,
  defaults: { days: 30, group: "day" },
  filters: () => [
    { kind: "range" },
    {
      kind: "select",
      name: "group",
      label: "Show",
      options: [
        { value: "day", label: "By day" },
        { value: "week", label: "By week" },
        { value: "month", label: "By month" },
        { value: "method", label: "By method" },
        { value: "collector", label: "By collector" },
      ],
    },
  ],
  async run(p, ctx) {
    const periodic = ["day", "week", "month"].includes(p.group);
    const key = periodic ? period(sql`p.received_at`, p.group) : p.group === "collector" ? sql`p.collected_by_name` : sql`p.method::text`;
    const data = await rows<{ k: string; method: string; amount: string; n: string }>(sql`
      select ${key} as k, p.method::text as method, sum(p.amount) as amount, count(*) as n
        from payments p where p.status = 'confirmed' and ${dateIn("p.received_at", p)}
       group by 1, 2`);
    const [extra] = await rows<{ pending: string; refunded: string }>(sql`
      select (select coalesce(sum(amount), 0) from payments where status = 'pending') as pending,
             (select coalesce(sum(refund_amount), 0) from refunds r where ${dateIn("r.created_at", p)}) as refunded`);
    const methods = Object.keys(PAYMENT_METHODS) as (keyof typeof PAYMENT_METHODS)[];
    const keys = periodic ? periodsInRange(p.from, p.to, p.group) : [...new Set(data.map((r) => r.k))];
    const table = keys
      .map((k) => {
        const row: Record<string, string | number> = { name: periodic ? periodLabel(k, p.group) : p.group === "method" ? PAYMENT_METHODS[k as keyof typeof PAYMENT_METHODS]?.label ?? k : k };
        let total = 0;
        let count = 0;
        for (const m of methods) {
          const r = data.find((x) => x.k === k && x.method === m);
          row[m] = round2(num(r?.amount));
          total += num(r?.amount);
          count += num(r?.n);
        }
        row.count = count;
        row.total = round2(total);
        return row;
      })
      .sort((a, b) => (periodic ? 0 : Number(b.total) - Number(a.total)));
    const sum = (k: string) => round2(table.reduce((s, r) => s + Number(r[k] ?? 0), 0));
    const columns: ReportColumn[] = [
      { key: "name", label: periodic ? "Period" : p.group === "method" ? "Method" : "Collector", width: 2 },
      ...methods.map((m) => ({ key: m, label: PAYMENT_METHODS[m].label, format: "money" as const })),
      { key: "count", label: "Payments", format: "int" },
      { key: "total", label: "Total", format: "money" },
    ];
    return {
      title: "Collections",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Received (confirmed)", value: formatMoney(sum("total")) },
        { label: "Cash", value: formatMoney(sum("cash")) },
        { label: "Awaiting verification (all dates)", value: formatMoney(num(extra?.pending)) },
        { label: "Refunds paid out", value: formatMoney(num(extra?.refunded)) },
      ],
      chart: { kind: periodic ? "column" : "bar", title: "Money received", labelKey: "name", series: [{ key: "total", label: "Received" }], format: "money" },
      tables: [{ columns, rows: table, totals: { name: "Total", ...Object.fromEntries(methods.map((m) => [m, sum(m)])), count: sum("count"), total: sum("total") }, empty: "No payments received in this period." }],
      notes: ["Confirmed payments only, by the date received. Bank transfers and cheques count once the office verifies them."],
    };
  },
};

/* ---------------- Receivables aging ---------------- */

const receivablesAging: ReportDef = {
  slug: "receivables-aging",
  title: "Outstanding receivables (aging)",
  description: "What each customer owes today, split by how old the unpaid invoices and deliveries are.",
  section: "Financial",
  allowed: access.financial,
  snapshot: true,
  filters: (o, user) => scopeFilters(o, user, ["area"]),
  async run(p, ctx) {
    const area = p.area === "none" ? sql`and c.area_id is null` : p.area ? sql`and c.area_id = ${p.area}` : sql``;
    const candidates = await rows<{ id: string; name: string; code: string; phone: string; area: string | null; credit_limit: string }>(sql`
      select c.id, coalesce(c.business_name, c.name) as name, c.code, c.phone, a.name as area, c.credit_limit
        from customers c left join areas a on a.id = c.area_id
       where (exists (select 1 from sales s where s.customer_id = c.id and s.status = 'completed')
          or exists (select 1 from orders o join deliveries d on d.order_id = o.id where o.customer_id = c.id and d.status in ('delivered', 'partially_delivered'))) ${area}
       order by name`);
    const today = todayIso();
    const ageOf = (d: Date) => Math.floor((new Date(`${today}T00:00:00+05:30`).getTime() - d.getTime()) / 86_400_000);
    const table: Record<string, string | number | null>[] = [];
    for (const c of candidates) {
      const [all, { balance }] = await Promise.all([customerDocuments(c.id), customerBalance(c.id)]);
      const docs = all.filter((d) => d.due + d.pending > 0.005);
      if (!docs.length && balance <= 0.005) continue;
      const buckets = { b0: 0, b30: 0, b60: 0, b90: 0 };
      let oldest: Date | null = null;
      let pending = 0;
      for (const d of docs) {
        const age = ageOf(d.date);
        const key = age <= 30 ? "b0" : age <= 60 ? "b30" : age <= 90 ? "b60" : "b90";
        // Still owed until a cheque clears or a transfer is verified.
        buckets[key] += d.due + d.pending;
        pending += d.pending;
        if (!oldest || d.date < oldest) oldest = d.date;
      }
      const due = round2(buckets.b0 + buckets.b30 + buckets.b60 + buckets.b90);
      if (due <= 0.005) continue;
      table.push({
        name: c.name,
        code: c.code,
        phone: formatPhone(c.phone),
        area: c.area,
        limit: num(c.credit_limit),
        b0: round2(buckets.b0),
        b30: round2(buckets.b30),
        b60: round2(buckets.b60),
        b90: round2(buckets.b90),
        due,
        pending: round2(pending),
        advance: round2(Math.max(0, due - balance)),
        oldest: oldest ? oldest.toISOString() : null,
      });
    }
    table.sort((a, b) => Number(b.due) - Number(a.due));
    const sum = (k: string) => round2(table.reduce((s, r) => s + Number(r[k] ?? 0), 0));
    const buckets = [
      { bucket: "0–30 days", amount: sum("b0") },
      { bucket: "31–60 days", amount: sum("b30") },
      { bucket: "61–90 days", amount: sum("b60") },
      { bucket: "Over 90 days", amount: sum("b90") },
    ];
    return {
      title: "Outstanding receivables",
      subtitle: `As of ${rangeText({ from: today, to: today })}${ctx.subtitle}`,
      figures: [
        { label: "Customers owing", value: String(table.length) },
        { label: "Total outstanding", value: formatMoney(sum("due")) },
        { label: "Over 60 days", value: formatMoney(round2(sum("b60") + sum("b90"))) },
      ],
      chart: { kind: "column", title: "Outstanding by age", labelKey: "bucket", series: [{ key: "amount", label: "Outstanding" }], format: "money", table: 1 },
      tables: [
        {
          columns: [
            { key: "name", label: "Customer", width: 2.6 },
            { key: "code", label: "Code", width: 1.1 },
            { key: "area", label: "Area", width: 1.3 },
            { key: "phone", label: "Phone", width: 1.3 },
            { key: "limit", label: "Credit limit", format: "money" },
            { key: "b0", label: "0–30 days", format: "money" },
            { key: "b30", label: "31–60", format: "money" },
            { key: "b60", label: "61–90", format: "money" },
            { key: "b90", label: "Over 90", format: "money" },
            { key: "due", label: "Total due", format: "money" },
            { key: "pending", label: "Awaiting verification", format: "money" },
            { key: "advance", label: "Advance held", format: "money" },
          ],
          rows: table,
          totals: { name: "Total", b0: sum("b0"), b30: sum("b30"), b60: sum("b60"), b90: sum("b90"), due: sum("due"), pending: sum("pending"), advance: sum("advance") },
          empty: "No customer owes anything.",
        },
        { title: "By age", columns: [{ key: "bucket", label: "Age", width: 2 }, { key: "amount", label: "Outstanding", format: "money" }], rows: buckets },
      ],
      notes: [
        "Age = days since the invoice or delivery. Payments count against the documents they were allocated to. Cheques and transfers awaiting verification are still owed (shown separately). Advance held = money paid but not yet allocated.",
      ],
    };
  },
};

/* ---------------- Refunds ---------------- */

const refundsReport: ReportDef = {
  slug: "refunds",
  title: "Returns & refunds",
  description: "Goods customers brought back and money paid back, with the reasons.",
  section: "Financial",
  allowed: access.financial,
  defaults: { days: 90 },
  filters: () => [{ kind: "range" }],
  async run(p, ctx) {
    const data = await rows<{ created_at: string; number: string; customer: string | null; doc: string | null; returned_value: string; refund_amount: string; refund_method: string | null; reason: string; by: string }>(sql`
      select r.created_at, r.number, coalesce(c.business_name, c.name) as customer,
             coalesce(s.number, o.number, py.number || ' (advance)') as doc,
             r.returned_value, r.refund_amount, r.refund_method::text as refund_method, r.reason, r.created_by_name as by
        from refunds r left join customers c on c.id = r.customer_id left join sales s on s.id = r.sale_id
        left join orders o on o.id = r.order_id left join payments py on py.id = r.payment_id
       where ${dateIn("r.created_at", p)}
       order by r.created_at desc`);
    const table = data.map((r) => ({
      date: new Date(r.created_at).toISOString(),
      number: r.number,
      customer: r.customer ?? "Walk-in",
      doc: r.doc,
      returned: num(r.returned_value),
      refunded: num(r.refund_amount),
      method: r.refund_method ? PAYMENT_METHODS[r.refund_method as keyof typeof PAYMENT_METHODS]?.label : null,
      reason: r.reason,
      by: r.by,
    }));
    const byDay = periodsInRange(p.from, p.to, "day").map((d) => ({
      day: periodLabel(d, "day"),
      refunded: round2(table.filter((r) => r.date && new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date(r.date)) === d).reduce((s, r) => s + r.refunded, 0)),
    }));
    const sum = (k: "returned" | "refunded") => round2(table.reduce((s, r) => s + r[k], 0));
    return {
      title: "Returns & refunds",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Returns / refunds", value: String(table.length) },
        { label: "Goods returned", value: formatMoney(sum("returned")) },
        { label: "Money paid back", value: formatMoney(sum("refunded")) },
      ],
      chart: { kind: "column", title: "Money paid back", labelKey: "day", series: [{ key: "refunded", label: "Paid back" }], format: "money", table: 1 },
      tables: [
        {
          columns: [
            { key: "date", label: "Date", format: "date", width: 1.2 },
            { key: "number", label: "Number", width: 1.1 },
            { key: "customer", label: "Customer", width: 2.2 },
            { key: "doc", label: "From", width: 1.6 },
            { key: "returned", label: "Goods returned", format: "money" },
            { key: "refunded", label: "Paid back", format: "money" },
            { key: "method", label: "By", width: 1.1 },
            { key: "reason", label: "Reason", width: 2.6 },
            { key: "by", label: "Recorded by", width: 1.4 },
          ],
          rows: table,
          totals: { number: "Total", returned: sum("returned"), refunded: sum("refunded") },
          empty: "No returns or refunds in this period.",
        },
        { title: "By day", columns: [{ key: "day", label: "Day", width: 2 }, { key: "refunded", label: "Paid back", format: "money" }], rows: byDay },
      ],
    };
  },
};

/* ---------------- Cash hand-over differences ---------------- */

const handovers: ReportDef = {
  slug: "cash-handovers",
  title: "Cash hand-overs",
  description: "Field cash handed to the office: expected, counted and every difference, by collector.",
  section: "Financial",
  allowed: access.financial,
  defaults: { days: 30 },
  filters: () => [{ kind: "range" }],
  async run(p, ctx) {
    const data = await rows<{ created_at: string; number: string; collector: string; status: string; expected: string; declared: string; counted: string | null; difference: string | null; confirmed_by: string | null; note: string | null }>(sql`
      select h.created_at, h.number, h.collector_name as collector, h.status::text as status, h.expected_amount as expected, h.declared_amount as declared,
             h.counted_amount as counted, h.difference, h.confirmed_by_name as confirmed_by, coalesce(h.confirm_note, h.note) as note
        from cash_handovers h where h.status <> 'cancelled' and ${dateIn("h.created_at", p)}
       order by h.created_at desc`);
    const table = data.map((r) => ({
      date: new Date(r.created_at).toISOString(),
      number: r.number,
      collector: r.collector,
      status: r.status === "confirmed" ? "Received" : "Waiting",
      expected: num(r.expected),
      counted: r.counted == null ? null : num(r.counted),
      difference: r.difference == null ? null : num(r.difference),
      confirmedBy: r.confirmed_by,
      note: r.note,
    }));
    const people = new Map<string, { collector: string; expected: number; counted: number; difference: number; count: number }>();
    for (const r of table) {
      const x = people.get(r.collector) ?? { collector: r.collector, expected: 0, counted: 0, difference: 0, count: 0 };
      x.expected += r.expected;
      x.counted += r.counted ?? 0;
      x.difference += r.difference ?? 0;
      x.count++;
      people.set(r.collector, x);
    }
    const byCollector = [...people.values()].map((x) => ({ ...x, expected: round2(x.expected), counted: round2(x.counted), difference: round2(x.difference) })).sort((a, b) => b.expected - a.expected);
    const short = round2(table.reduce((s, r) => s + Math.min(0, r.difference ?? 0), 0));
    return {
      title: "Cash hand-overs",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Hand-overs", value: String(table.length) },
        { label: "Cash expected", value: formatMoney(table.reduce((s, r) => s + r.expected, 0)) },
        { label: "Total short", value: formatMoney(-short) },
        { label: "Waiting to be counted", value: String(table.filter((r) => r.status === "Waiting").length) },
      ],
      chart: { kind: "bar", title: "Cash handed over by collector", labelKey: "collector", series: [{ key: "expected", label: "Cash" }], format: "money", table: 1 },
      tables: [
        {
          columns: [
            { key: "date", label: "Date", format: "date", width: 1.2 },
            { key: "number", label: "Number", width: 1.1 },
            { key: "collector", label: "Collector", width: 1.8 },
            { key: "status", label: "Status", width: 1 },
            { key: "expected", label: "Expected", format: "money" },
            { key: "counted", label: "Counted", format: "money" },
            { key: "difference", label: "Difference", format: "money" },
            { key: "confirmedBy", label: "Counted by", width: 1.5 },
            { key: "note", label: "Note", width: 2.4 },
          ],
          rows: table,
          empty: "No cash hand-overs in this period.",
        },
        {
          title: "By collector",
          columns: [
            { key: "collector", label: "Collector", width: 2 },
            { key: "count", label: "Hand-overs", format: "int" },
            { key: "expected", label: "Expected", format: "money" },
            { key: "counted", label: "Counted", format: "money" },
            { key: "difference", label: "Difference", format: "money" },
          ],
          rows: byCollector,
        },
      ],
      notes: ["Difference = counted − expected (negative = short)."],
    };
  },
};

/* ---------------- Profit estimate ---------------- */

const profit: ReportDef = {
  slug: "profit",
  title: "Profit estimate",
  description: "Sales less returns and cost of goods (average cost), with discounts given — by period, product, category or team.",
  section: "Financial",
  allowed: access.financial,
  defaults: { days: 90, group: "month" },
  filters: (o, user) => [
    { kind: "range" },
    {
      kind: "select",
      name: "group",
      label: "Show",
      options: [
        { value: "month", label: "By month" },
        { value: "week", label: "By week" },
        { value: "day", label: "By day" },
        { value: "product", label: "By product" },
        { value: "category", label: "By category" },
        { value: "team", label: "By team" },
      ],
    },
    ...scopeFilters(o, user, ["team", "category"]),
  ],
  async run(p, ctx) {
    const periodic = ["day", "week", "month"].includes(p.group);
    const salesKey = periodic
      ? period(sql`f.at`, p.group)
      : p.group === "product"
        ? sql`pr.name`
        : p.group === "category"
          ? sql`cat.name`
          : sql`coalesce(t.name, '—')`;
    const sales = await rows<{ k: string; revenue: string; gross: string; cost: string }>(sql`
      select ${salesKey} as k, sum(f.revenue) as revenue, sum(f.gross) as gross, sum(f.cost) as cost
        from (${FACTS}) f join products pr on pr.id = f.product_id join categories cat on cat.id = pr.category_id left join teams t on t.id = f.team_id
       where ${factsWhere(p)} group by 1`);
    // Returned goods: value comes off sales; sellable items come back into stock, so their cost comes off too.
    const returnsKey = periodic
      ? period(sql`r.created_at`, p.group)
      : p.group === "product"
        ? sql`pr.name`
        : p.group === "category"
          ? sql`cat.name`
          : sql`coalesce(t.name, '—')`;
    const teamOfRefund = sql`coalesce(s.team_id, (select d.team_id from deliveries d where d.order_id = r.order_id and d.status in ('delivered', 'partially_delivered') order by d.completed_at desc limit 1))`;
    const returns = await rows<{ k: string; value: string; cost: string }>(sql`
      select ${returnsKey} as k, sum(ri.value) as value,
             sum(case when ri.damaged then 0 else ri.quantity * coalesce(nullif(ws.avg_cost, 0), pr.cost_price) end) as cost
        from refund_items ri join refunds r on r.id = ri.refund_id join products pr on pr.id = ri.product_id join categories cat on cat.id = pr.category_id
        left join warehouse_stock ws on ws.product_id = pr.id left join sales s on s.id = r.sale_id left join teams t on t.id = ${teamOfRefund}
       where ${dateIn("r.created_at", p)}
         ${p.team ? sql`and ${teamOfRefund} = ${p.team}` : sql``}
         ${p.category ? sql`and pr.category_id in (select id from categories where id = ${p.category} or parent_id = ${p.category})` : sql``}
       group by 1`);
    const keys = periodic ? periodsInRange(p.from, p.to, p.group) : [...new Set([...sales.map((r) => r.k), ...returns.map((r) => r.k)])];
    const table = keys
      .map((k) => {
        const s = sales.find((x) => x.k === k);
        const r = returns.find((x) => x.k === k);
        const revenue = num(s?.revenue);
        const returned = num(r?.value);
        const net = revenue - returned;
        const cost = num(s?.cost) - num(r?.cost);
        const profitValue = net - cost;
        return {
          name: periodic ? periodLabel(k, p.group) : k,
          revenue: round2(revenue),
          discounts: round2(num(s?.gross) - revenue),
          returns: round2(returned),
          net: round2(net),
          cost: round2(cost),
          profit: round2(profitValue),
          margin: net > 0 ? (profitValue / net) * 100 : null,
        };
      })
      .sort((a, b) => (periodic ? 0 : b.profit - a.profit));
    const sum = (k: "revenue" | "discounts" | "returns" | "net" | "cost" | "profit") => round2(table.reduce((s, r) => s + r[k], 0));
    const label = periodic ? "Period" : p.group === "product" ? "Product" : p.group === "category" ? "Category" : "Team";
    return {
      title: "Profit estimate",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Net sales", value: formatMoney(sum("net")) },
        { label: "Cost of goods", value: formatMoney(sum("cost")) },
        { label: "Gross profit", value: formatMoney(sum("profit")) },
        { label: "Margin", value: sum("net") > 0 ? `${((sum("profit") / sum("net")) * 100).toFixed(1)}%` : "—" },
      ],
      chart: { kind: periodic ? "column" : "bar", title: "Gross profit", labelKey: "name", series: [{ key: "profit", label: "Gross profit" }], format: "money", limit: 12 },
      tables: [
        {
          columns: [
            { key: "name", label, width: 2.4 },
            { key: "revenue", label: "Sales", format: "money" },
            { key: "discounts", label: "Discounts given", format: "money" },
            { key: "returns", label: "Returns", format: "money" },
            { key: "net", label: "Net sales", format: "money" },
            { key: "cost", label: "Cost of goods", format: "money" },
            { key: "profit", label: "Gross profit", format: "money" },
            { key: "margin", label: "Margin", format: "percent", width: 0.8 },
          ],
          rows: table,
          totals: { name: "Total", revenue: sum("revenue"), discounts: sum("discounts"), returns: sum("returns"), net: sum("net"), cost: sum("cost"), profit: sum("profit"), margin: sum("net") > 0 ? (sum("profit") / sum("net")) * 100 : null },
          empty: "No sales in this period.",
        },
      ],
      notes: [
        "An estimate: POS sales use the average cost when sold; delivered orders use the product's current average cost.",
        "Sales are already net of discounts — the Discounts column shows line and invoice/order discounts given (a price typed below the list price isn't counted there). Returned goods come off sales; those that can be sold again come off cost too.",
      ],
    };
  },
};

/* ---------------- Daily vehicle sales summary ---------------- */

const vehicleDaily: ReportDef = {
  slug: "vehicle-daily",
  title: "Daily vehicle summary",
  description: "Each vehicle, each day: stock loaded and returned, POS sales, deliveries, money collected and count differences.",
  section: "Sales",
  allowed: access.delivery,
  defaults: { days: 7 },
  filters: (o, user) => [{ kind: "range" }, ...scopeFilters(o, user, ["vehicle"])],
  async run(p, ctx) {
    const vehicleFilter = p.team
      ? sql`and v.id = (select vehicle_id from teams where id = ${p.team})`
      : p.vehicle
        ? sql`and v.id = ${p.vehicle}`
        : sql``;
    const d = (expr: string) => sql.raw(`(${expr} at time zone 'Asia/Colombo')::date`);
    const data = await rows<Record<string, string>>(sql`
      with days as (select generate_series(${p.from}::date, ${p.to}::date, interval '1 day')::date as day),
      vs as (select v.id, v.registration_no, t.name as team from vehicles v left join teams t on t.vehicle_id = v.id where v.is_active ${vehicleFilter})
      select to_char(days.day, 'YYYY-MM-DD') as day, vs.registration_no, vs.team,
        (select coalesce(sum(m.quantity), 0) from vehicle_stock_movements m where m.vehicle_id = vs.id and m.type = 'load' and ${d("m.created_at")} = days.day) as loaded,
        (select coalesce(-sum(m.quantity), 0) from vehicle_stock_movements m where m.vehicle_id = vs.id and m.type in ('return', 'damaged_return') and ${d("m.created_at")} = days.day) as returned,
        (select count(*) from sales s where s.vehicle_id = vs.id and s.status = 'completed' and ${d("s.created_at")} = days.day) as invoices,
        (select coalesce(sum(s.total), 0) from sales s where s.vehicle_id = vs.id and s.status = 'completed' and ${d("s.created_at")} = days.day) as pos,
        (select count(*) from deliveries x where x.vehicle_id = vs.id and x.status in ('delivered', 'partially_delivered') and ${d("x.completed_at")} = days.day) as deliveries,
        (select coalesce(sum(x.delivered_value), 0) from deliveries x where x.vehicle_id = vs.id and x.status in ('delivered', 'partially_delivered') and ${d("x.completed_at")} = days.day) as delivered,
        (select count(*) from deliveries x where x.vehicle_id = vs.id and x.status = 'failed' and ${d("x.completed_at")} = days.day) as failed,
        (select coalesce(sum(py.amount), 0) from payments py where py.vehicle_id = vs.id and py.method = 'cash' and py.status in ('confirmed', 'pending') and ${d("py.received_at")} = days.day) as cash,
        (select coalesce(sum(py.amount), 0) from payments py where py.vehicle_id = vs.id and py.method <> 'cash' and py.status in ('confirmed', 'pending') and ${d("py.received_at")} = days.day) as other,
        (select coalesce(sum(sd.value), 0) from stock_discrepancies sd where sd.vehicle_id = vs.id and ${d("sd.created_at")} = days.day) as discrepancy
      from days cross join vs
      order by days.day desc, vs.registration_no`);
    const table = data
      .map((r) => ({
        day: periodLabel(r.day, "day"),
        vehicle: r.registration_no,
        team: r.team,
        loaded: num(r.loaded),
        invoices: num(r.invoices),
        pos: round2(num(r.pos)),
        deliveries: num(r.deliveries),
        failed: num(r.failed),
        delivered: round2(num(r.delivered)),
        total: round2(num(r.pos) + num(r.delivered)),
        cash: round2(num(r.cash)),
        other: round2(num(r.other)),
        returned: num(r.returned),
        discrepancy: round2(num(r.discrepancy)),
      }))
      .filter((r) => r.loaded || r.invoices || r.deliveries || r.failed || r.cash || r.other || r.returned || r.discrepancy);
    const perDay = periodsInRange(p.from, p.to, "day").map((day) => {
      const label = periodLabel(day, "day");
      const its = table.filter((r) => r.day === label);
      return { day: label, pos: round2(its.reduce((s, r) => s + r.pos, 0)), delivered: round2(its.reduce((s, r) => s + r.delivered, 0)) };
    });
    const sum = (k: "pos" | "delivered" | "total" | "cash" | "other" | "invoices" | "deliveries" | "failed" | "discrepancy") => round2(table.reduce((s, r) => s + r[k], 0));
    return {
      title: "Daily vehicle summary",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "POS sales", value: formatMoney(sum("pos")) },
        { label: "Delivered", value: formatMoney(sum("delivered")) },
        { label: "Cash collected", value: formatMoney(sum("cash")) },
        { label: "Count differences", value: formatMoney(sum("discrepancy")) },
      ],
      chart: { kind: "column", title: "Sales from the vehicles", labelKey: "day", series: [{ key: "pos", label: "POS" }, { key: "delivered", label: "Delivered orders" }], format: "money", table: 1 },
      tables: [
        {
          columns: [
            { key: "day", label: "Day", width: 1.3 },
            { key: "vehicle", label: "Vehicle", width: 1.3 },
            { key: "team", label: "Team", width: 1.6 },
            { key: "loaded", label: "Loaded", format: "qty" },
            { key: "invoices", label: "Invoices", format: "int" },
            { key: "pos", label: "POS sales", format: "money" },
            { key: "deliveries", label: "Delivered", format: "int" },
            { key: "failed", label: "Failed", format: "int" },
            { key: "delivered", label: "Delivered value", format: "money" },
            { key: "cash", label: "Cash", format: "money" },
            { key: "other", label: "Card / chq / bank", format: "money" },
            { key: "returned", label: "Returned", format: "qty" },
            { key: "discrepancy", label: "Count diff.", format: "money" },
          ],
          rows: table,
          totals: { day: "Total", invoices: sum("invoices"), pos: sum("pos"), deliveries: sum("deliveries"), failed: sum("failed"), delivered: sum("delivered"), cash: sum("cash"), other: sum("other"), discrepancy: sum("discrepancy") },
          empty: "No vehicle activity in this period.",
        },
        { title: "By day", columns: [{ key: "day", label: "Day", width: 2 }, { key: "pos", label: "POS", format: "money" }, { key: "delivered", label: "Delivered orders", format: "money" }], rows: perDay },
      ],
      notes: ["Loaded and returned are units. Money collected includes cheques and transfers still awaiting verification. Count differences are at cost (negative = missing). For one vehicle's product-by-product day, open the vehicle's daily report."],
    };
  },
};

/* ---------------- Vehicle loading summary ---------------- */

/**
 * What went onto the lorries: every product loaded (orders' goods + extra stock for van sales)
 * on loadings Inventory approved, added up — no customer breakdown. The delivery team (team
 * leaders and reps) sees their own team's loadings only.
 */
const vehicleLoading: ReportDef = {
  slug: "vehicle-loading",
  title: "Vehicle loading summary",
  description: "Items loaded onto the vehicles: quantity and value per product for a day or a period — no customer breakdown.",
  section: "Sales",
  allowed: (u) => access.delivery(u) || can(u.role, "delivery.update"),
  defaults: { days: 1 },
  filters: (o, user) => [{ kind: "range" }, ...scopeFilters(o, user, ["vehicle", "category"])],
  async run(p, ctx) {
    const where = sql`st.status = 'posted' and st.load_date between ${p.from}::date and ${p.to}::date
      ${p.team ? sql`and st.team_id = ${p.team}` : sql``}
      ${p.vehicle ? sql`and st.vehicle_id = ${p.vehicle}` : sql``}
      ${p.category ? sql`and (pr.category_id = ${p.category} or pr.category_id in (select id from categories where parent_id = ${p.category}))` : sql``}`;
    // Selling price when the vehicle was loaded (price history), else today's price.
    const lines = sql`
      select st.id as transfer_id, st.number, st.load_date, v.registration_no, t.name as team, pr.id as product_id, pr.name, pr.sku, pr.unit,
             (sti.order_quantity + coalesce(sti.approved_extra, 0)) as qty, sti.order_quantity as for_orders, coalesce(sti.approved_extra, 0) as extra,
             coalesce((select ph.selling_price from product_price_history ph where ph.product_id = pr.id and ph.created_at <= coalesce(st.decided_at, now()) order by ph.created_at desc limit 1), pr.selling_price) as price
        from stock_transfers st
        join stock_transfer_items sti on sti.transfer_id = st.id
        join products pr on pr.id = sti.product_id
        join vehicles v on v.id = st.vehicle_id
        join teams t on t.id = st.team_id
       where ${where}`;
    const [byProduct, byLoading] = await Promise.all([
      rows<{ name: string; sku: string; unit: string; qty: string; for_orders: string; extra: string; value: string }>(sql`
        select name, sku, unit, sum(qty) as qty, sum(for_orders) as for_orders, sum(extra) as extra, sum(qty * price) as value
          from (${lines}) l where qty > 0 group by product_id, name, sku, unit order by name`),
      rows<{ number: string; load_date: string; registration_no: string; team: string; products: string; qty: string; value: string }>(sql`
        select number, to_char(load_date, 'YYYY-MM-DD') as load_date, registration_no, team, count(*) filter (where qty > 0) as products, sum(qty) as qty, sum(qty * price) as value
          from (${lines}) l group by transfer_id, number, load_date, registration_no, team order by load_date desc, number desc`),
    ]);
    const table = byProduct.map((r) => {
      const qty = num(r.qty);
      const value = round2(num(r.value));
      return { name: r.name, sku: r.sku, unit: r.unit, forOrders: num(r.for_orders), extra: num(r.extra), qty, price: qty ? round2(value / qty) : 0, value };
    });
    const loadings = byLoading.map((r) => ({ number: r.number, date: formatDate(r.load_date), vehicle: r.registration_no, team: r.team, products: num(r.products), qty: num(r.qty), value: round2(num(r.value)) }));
    const totalValue = round2(table.reduce((s, r) => s + r.value, 0));
    const result: ReportResult = {
      title: "Vehicle loading summary",
      subtitle: `${rangeText(p)}${ctx.subtitle}`,
      figures: [
        { label: "Total value loaded", value: formatMoney(totalValue) },
        { label: "Products", value: String(table.length) },
        { label: "Loadings", value: String(loadings.length) },
      ],
      tables: [
        {
          title: "Items loaded",
          columns: [
            { key: "name", label: "Item", width: 3 },
            { key: "sku", label: "SKU", width: 1.3 },
            { key: "unit", label: "Unit", width: 0.7 },
            { key: "forOrders", label: "For orders", format: "qty" },
            { key: "extra", label: "Extra stock", format: "qty" },
            { key: "qty", label: "Quantity", format: "qty" },
            { key: "price", label: "Unit price", format: "money" },
            { key: "value", label: "Total price", format: "money" },
          ],
          rows: table,
          totals: { name: "Total", value: totalValue },
          empty: "Nothing was loaded onto the vehicles in this period.",
        },
        {
          title: "Loadings included",
          columns: [
            { key: "number", label: "Loading", width: 1.3 },
            { key: "date", label: "Load date", width: 1.2 },
            { key: "vehicle", label: "Vehicle", width: 1.3 },
            { key: "team", label: "Team", width: 1.8 },
            { key: "products", label: "Products", format: "int" },
            { key: "qty", label: "Units", format: "qty" },
            { key: "value", label: "Value", format: "money" },
          ],
          rows: loadings,
          totals: { number: "Total", products: table.length, value: totalValue },
          empty: "No loadings.",
        },
      ],
      notes: [
        "Only loadings Inventory approved (loaded). Quantity = goods for the orders on the loading + extra stock for van sales.",
        "Value at the selling price when the vehicle was loaded (before any discount given to customers).",
      ],
    };
    return result;
  },
};

export const FINANCIAL_REPORTS = [collections, receivablesAging, refundsReport, handovers, profit];
export const VEHICLE_REPORTS = [vehicleLoading, vehicleDaily];

