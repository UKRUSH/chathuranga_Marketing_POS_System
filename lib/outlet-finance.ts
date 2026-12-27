import type { outletEvents } from "./db/schema";
import { formatMoney } from "./format";
import type { ReportResult } from "./reports/types";

type Entry = typeof outletEvents.$inferSelect;

export function productIncome(events: Entry[]) {
  const products = new Map<string, {
    id: string; name: string; unit: string; qty: number; gross: number; discount: number;
  }>();
  for (const sale of events) {
    if (sale.kind !== "sale") continue;
    const cents = sale.lines.map(l => Math.round(Math.round(l.price * 100) * l.qty));
    const gross = cents.reduce((a,b) => a + b, 0);
    const discount = Math.round(sale.discount * 100);
    // Round cumulative shares so even a one-cent discount reconciles to the bill.
    let running = 0, allocated = 0;
    sale.lines.forEach(({id,name,unit,qty}, i) => {
      running += cents[i];
      const share = gross ? Math.round(discount * (running / gross)) : 0;
      const row = products.get(id) ?? {id,name,unit,qty:0,gross:0,discount:0};
      row.qty += qty;
      row.gross += cents[i];
      row.discount += share - allocated;
      allocated = share;
      products.set(id, row);
    });
  }
  return Array.from(products.values(), row => ({
    ...row, gross: row.gross / 100, discount: row.discount / 100,
    income: (row.gross - row.discount) / 100,
  })).sort((a,b) => b.income - a.income || a.name.localeCompare(b.name));
}

export function outletTotals(events: Entry[]) {
  let income = 0, expenses = 0, discounts = 0, bills = 0;
  for (const event of events) {
    if (event.kind === "sale") {
      bills++;
      income += Math.round(event.total * 100);
      discounts += Math.round(event.discount * 100);
    } else if (event.kind === "expense") {
      expenses += Math.round(event.total * 100);
    }
  }
  return { bills, income: income/100, expenses: expenses/100, discounts: discounts/100, net: (income-expenses)/100 };
}

export function outletProfit(events: Entry[], legacyCosts: Record<string,number>) {
  const costs = new Map<string,number | null>();
  let estimated = false, zeroCost = false;
  for (const event of events) {
    if (event.kind !== "sale") continue;
    for (const line of event.lines) {
      const price = line.costPrice ?? legacyCosts[line.id];
      if (line.costPrice == null && price != null) estimated = true;
      if (price === 0) zeroCost = true;
      const previous = costs.get(line.id);
      costs.set(line.id, price == null || previous === null ? null :
        (previous ?? 0) + Math.round(Math.round(price * 100) * line.qty));
    }
  }
  const rows = productIncome(events).map(row => {
    const cents = costs.get(row.id);
    return {...row, cost:cents == null ? null : cents/100,
      profit:cents == null ? null : (Math.round(row.income*100)-cents)/100};
  });
  const {income, expenses} = outletTotals(events);
  const missing = rows.some(row=>row.cost === null);
  const cost = [...costs.values()].reduce<number>((sum,c)=>sum+(c ?? 0),0);
  const gross = Math.round(income*100)-cost;
  const summary = [
    ["Sales after discounts",income],["Cost of goods sold",missing ? null : cost/100],
    ["Gross profit",missing ? null : gross/100],["Outlet expenses",expenses],
    ["Net profit",missing ? null : (gross-Math.round(expenses*100))/100],
  ] as const;
  const notes = [
    estimated && "Estimated using current product costs for older sales without a saved cost.",
    zeroCost && "Some sales have a zero cost. Check product costs before relying on these totals.",
    missing && "Missing product costs prevent a complete profit calculation.",
  ].filter(Boolean).join(" ");
  return {rows,summary,notes};
}

export function profitReport(name:string, from:string, to:string, events:Entry[], legacyCosts:Record<string,number>): ReportResult {
  const {rows,summary,notes} = outletProfit(events,legacyCosts);
  return {
    title:"Outlet net profit",
    subtitle:`${name} · ${from || "Beginning"} to ${to || "Latest"} · Sri Lanka time · LKR`,
    figures:summary.map(([label,value])=>({label,value:value===null ? "Unavailable" : formatMoney(value)})),
    tables:[{
      title:"Gross profit by product",
      columns:[
        {key:"name",label:"Product",width:2.3},
        {key:"qty",label:"Qty",format:"qty",width:0.7},
        {key:"unit",label:"Unit",width:0.6},
        {key:"gross",label:"Selling total",format:"money",width:1.4},
        {key:"discount",label:"Discount",format:"money",width:1.2},
        {key:"income",label:"Net sales",format:"money",width:1.4},
        {key:"cost",label:"Actual cost",format:"money",width:1.4},
        {key:"profit",label:"Gross profit",format:"money",width:1.4},
      ],
      rows, empty:"No sales in this period.",
    },{
      title:"Outlet expenses",
      columns:[{key:"date",label:"Date",format:"date"},{key:"note",label:"Description",width:3},{key:"total",label:"Amount",format:"money"}],
      rows:events.filter(e=>e.kind==="expense").map(e=>({date:e.created.toISOString(),note:e.note,total:e.total})),
      empty:"No expenses in this period.",
    }],
    notes:[notes,"Net profit = sales after discounts less cost of goods sold and recorded outlet expenses."].filter(Boolean),
  };
}

export function outletReport(name: string, from: string, to: string, events: Entry[]): ReportResult {
  const totals = outletTotals(events);
  return {
    title: "Outlet income and expenses",
    subtitle: `${name} · ${from || "Beginning"} to ${to || "Latest"} · Sri Lanka time`,
    figures: [
      { label: "Cash sales after discounts", value: formatMoney(totals.income) },
      { label: "Expenses", value: formatMoney(totals.expenses) },
      { label: "Net cash flow", value: formatMoney(totals.net) },
      { label: "Discounts", value: formatMoney(totals.discounts) },
    ],
    tables: [{
      title: "Expense details",
      columns: [
        { key:"date", label:"Date and time", format:"datetime", width:2 },
        { key:"ref", label:"Reference", width:1.4 },
        { key:"actor", label:"Recorded by", width:1.8 },
        { key:"details", label:"Details", width:3 },
        { key:"expense", label:"Expenses", format:"money", width:1.6 },
      ],
      rows: events.filter(e=>e.kind==="expense").map(e=>({
        date:e.created.toISOString(), ref:"Expense #"+e.number, actor:e.actor,
        details:e.note, expense:e.total,
      })),
      totals: { date:"Total expenses", expense:totals.expenses },
      empty:"No expenses in this period.",
    }],
    notes:["Net cash flow is discounted cash sales less recorded expenses. Stock transfers and asset usage are excluded."],
  };
}
