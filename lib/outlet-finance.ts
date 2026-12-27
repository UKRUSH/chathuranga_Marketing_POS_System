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
