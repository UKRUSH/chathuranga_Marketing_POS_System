import { PrintPage, PrintedAt } from "@/components/print-portal";
import { DocSignatures } from "@/components/print-document";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import type { outletEvents } from "@/lib/db/schema";
import { productIncome, type outletProfit, type outletTotals } from "@/lib/outlet-finance";

type Props = {
  outlet: { name: string; address: string };
  from: string;
  to: string;
  events: (typeof outletEvents.$inferSelect)[];
  totals: ReturnType<typeof outletTotals>;
  printed?: Date;
  activity?: Activity;
  profit?: ReturnType<typeof outletProfit>;
};

const amount = (value:number|null) => value===null ? "Unavailable" : formatMoney(value);

export function FinancePrint({ outlet, from, to, events, totals, printed, activity, profit }: Props) {
  const expenses = events.filter(e => e.kind === "expense");
  const products = activity || profit ? [] : productIncome(events);
  const period = from && to ? formatDate(from) + " to " + formatDate(to)
    : from ? "From " + formatDate(from) : to ? "Through " + formatDate(to) : "All dates";
  const net = profit ? profit.summary[4][1] : totals.net;
  const figures = profit ? profit.summary.slice(0,4) : [
    ["Gross sales", totals.income + totals.discounts],
    ["Discounts", totals.discounts],
    ["Sales after discounts", totals.income],
    ["Expenses", totals.expenses],
  ] as const;

  return <PrintPage>
    <article className="text-[9pt] leading-snug text-[#15314a] [overflow-wrap:anywhere]">
      <header className="mb-5 flex items-start justify-between gap-5 border-b-2 border-[#167e82] pb-3">
        <div>
          <p className="text-[8pt] font-bold tracking-[0.15em] text-[#086d70] uppercase">{activity?"Outlet operations":"Outlet financial report"}</p>
          <h1 className="my-1 text-[19pt] leading-tight font-extrabold">{activity?"Activity report":profit?"Net profit":"Income and expenses"}</h1>
          <p className="text-[11pt] font-semibold">{outlet.name}</p>
          {outlet.address && <p className="text-slate-600">{outlet.address}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[8pt] text-slate-600">Reporting period</p>
          <p className="font-bold">{period}</p>
          <p className="mt-3 text-[8pt] text-slate-600">Printed in Sri Lanka time</p>
          <p>{printed?formatDateTime(printed):<PrintedAt/>}</p>
        </div>
      </header>

      <section className="mb-6 grid break-inside-avoid grid-cols-3 overflow-hidden rounded-lg border border-[#b8ced4] tabular-nums">
        <dl className="col-span-2 grid grid-cols-2 gap-x-3 gap-y-4 p-4">
          {figures.map(([label, value]) => <div key={label}>
            <dt className="text-[8.5pt] text-slate-600">{label}</dt>
            <dd className="mt-0.5 text-[11pt] font-bold">{amount(value)}</dd>
          </div>)}
        </dl>
        <div className="flex flex-col justify-center border-l border-[#b8ced4] bg-[#eaf6f5] p-4">
          <p className="font-semibold">{profit?"Net profit":"Net cash flow"}</p>
          <p className={"mt-1 text-[14pt] font-extrabold "+(net!==null && net<0?"text-[#a32626]":"text-[#066868]")}>{amount(net)}</p>
          <p className="mt-2 text-[8pt] text-slate-600">{totals.bills} cash {totals.bills===1?"sale":"sales"}</p>
        </div>
      </section>

      {activity ? <ActivityTables activity={activity} events={events}/> : <>
      {profit ? <>
        {profit.notes && <p className="mb-3 text-[8pt] font-semibold">{profit.notes}</p>}
        <table className="w-full table-fixed border-collapse text-right text-[8pt] tabular-nums">
          <colgroup><col className="w-[23%]"/><col className="w-[11%]"/><col/><col/><col/><col/><col/></colgroup>
          <thead>
            <tr><th colSpan={7} className="pb-2 text-left text-[12pt]">Gross profit by product · LKR</th></tr>
            <tr className="border-y border-[#8ba9b8] bg-[#ecf2f6] [&>th]:p-1">
              <th className="text-left">Product</th><th>Qty sold</th><th>Gross sales</th><th>Discount</th>
              <th>Net sales</th><th>Actual cost</th><th>Gross profit</th>
            </tr>
          </thead>
          <tbody>
            {!profit.rows.length && <tr><td colSpan={7} className="py-4 text-center">No sales recorded for this period.</td></tr>}
            {profit.rows.map(p=><tr key={p.id} className="break-inside-avoid border-b border-slate-200 align-top [&>td]:p-1">
              <td className="text-left">{p.name}</td><td>{p.qty.toLocaleString("en-US")} {p.unit}</td>
              <td>{amount(p.gross)}</td><td>{amount(p.discount)}</td><td>{amount(p.income)}</td>
              <td>{amount(p.cost)}</td><td className="font-bold">{amount(p.profit)}</td>
            </tr>)}
          </tbody>
        </table>
      </> :
      <table className="w-full table-fixed border-collapse text-right text-[8.5pt] tabular-nums">
        <colgroup><col className="w-[30%]"/><col className="w-[13%]"/><col/><col/><col/></colgroup>
        <thead>
          <tr><th colSpan={5} className="pb-2 text-left text-[12pt]">Income by product</th></tr>
          <tr className="border-y border-[#8ba9b8] bg-[#ecf2f6] [&>th]:p-2">
            <th className="text-left">Product</th><th>Qty sold</th><th>Gross sales</th><th>Discount</th><th>Income</th>
          </tr>
        </thead>
        <tbody>
          {!products.length && <tr><td colSpan={5} className="py-4 text-center text-slate-600">No sales recorded for this period.</td></tr>}
          {products.map(p => <tr key={p.id} className="break-inside-avoid border-b border-slate-200 align-top [&>td]:px-2 [&>td]:py-1">
            <td className="text-left">{p.name}</td><td>{p.qty.toLocaleString("en-US")} {p.unit}</td>
            <td>{formatMoney(p.gross)}</td><td>{formatMoney(p.discount)}</td>
            <td className="font-bold text-[#066868]">{formatMoney(p.income)}</td>
          </tr>)}
          <tr className="break-inside-avoid border-y border-[#8ba9b8] bg-[#ecf2f6] font-bold [&>td]:p-2">
            <td colSpan={2} className="text-left">Total sales</td><td>{formatMoney(totals.income + totals.discounts)}</td>
            <td>{formatMoney(totals.discounts)}</td><td>{formatMoney(totals.income)}</td>
          </tr>
        </tbody>
      </table>}
      <p className="mt-1 mb-5 text-[8pt] text-slate-600">Income is sales after discounts. Each bill’s discount is split by product sales value.</p>
      <div className="mb-2 flex break-after-avoid items-baseline justify-between">
        <h2 className="text-[12pt] font-bold">Expense details</h2>
        <span className="text-[8pt] text-slate-600">{expenses.length} {expenses.length===1?"entry":"entries"} &middot; LKR</span>
      </div>
      <table className="w-full table-fixed border-collapse text-left text-[8.5pt] tabular-nums">
        <colgroup><col className="w-[24%]"/><col className="w-[37%]"/><col className="w-[19%]"/><col className="w-[20%]"/></colgroup>
        <thead className="border-y border-[#8ba9b8] bg-[#ecf2f6]">
          <tr className="[&>th]:p-2">
            <th>Date / reference</th><th>Description</th><th>Recorded by</th><th className="text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {!expenses.length && <tr><td colSpan={4} className="py-6 text-center text-slate-600">No expenses recorded for this period.</td></tr>}
          {expenses.map(e => <tr key={e.id} className="break-inside-avoid border-b border-slate-200 align-top [&>td]:px-2 [&>td]:py-1">
            <td>{formatDateTime(e.created)}<div className="text-[8pt] text-slate-600">Expense #{e.number}</div></td>
            <td className="whitespace-pre-wrap">{e.note || "Expense"}</td><td>{e.actor}</td>
            <td className="text-right font-semibold">{formatMoney(e.total)}</td>
          </tr>)}
        </tbody>
      </table>
      <div className="break-inside-avoid">
        <div className="flex justify-between border-y border-[#8ba9b8] bg-[#ecf2f6] p-2 font-bold tabular-nums">
          <span>Total expenses</span><span>{formatMoney(totals.expenses)}</span>
        </div>
        <p className="mt-3 text-[8pt] text-slate-600">{profit
          ? "Net profit equals sales after discounts less cost of goods sold and recorded outlet expenses."
          : "Net cash flow equals sales after discounts less recorded expenses. Stock transfers and asset usage are excluded."}</p>
        <DocSignatures items={["Prepared by","Approved by"]}/>
      </div>
      </>}
    </article>
  </PrintPage>;
}

type Activity = {
  filter: string;
  labels: Record<Props["events"][number]["kind"], string>;
  stock: {id:string; name:string; balance:number; unit:string}[];
  assets: {id:string; name:string; balance:number; fixed:boolean}[];
};

function ActivityTables({activity,events}:{activity:Activity;events:Props["events"]}) {
  const balances = [
    ...activity.stock.map(p=>({id:p.id,name:p.name,type:"Product",qty:p.balance,unit:p.unit})),
    ...activity.assets.map(a=>({id:a.id,name:a.name,type:a.fixed?"Fixed asset":"Consumable",qty:a.balance,unit:a.fixed?"owned":"left"})),
  ];
  const head="border-y border-[#8ba9b8] bg-[#ecf2f6] [&>th]:px-2 [&>th]:py-1.5";
  const row="break-inside-avoid border-b border-slate-200 align-top [&>td]:px-2 [&>td]:py-1";
  return <>
    <table className="w-full table-fixed border-collapse text-left text-[8.5pt]">
      <colgroup><col className="w-[24%]"/><col className="w-[22%]"/><col className="w-[54%]"/></colgroup>
      <thead>
        <tr><th colSpan={3} className="pb-2 text-[11pt]">{activity.filter}
          <span className="float-right text-[8pt] font-medium text-slate-600">{events.length} {events.length===1?"entry":"entries"}</span>
        </th></tr>
        <tr className={head}><th>Date / recorded by</th><th>Activity</th><th>Details</th></tr>
      </thead>
      <tbody>
        {!events.length && <tr><td colSpan={3} className="py-4 text-center text-slate-600">No matching activity.</td></tr>}
        {events.map(e=><tr className={row} key={e.id}>
          <td>{formatDateTime(e.created)}<div className="text-slate-600">{e.actor}</div></td>
          <td><strong>{activity.labels[e.kind]}</strong><div className="text-slate-600">#{e.number}</div></td>
          <td>
            {(e.kind==="expense" || e.kind==="sale") && <strong>{formatMoney(e.total)}</strong>}
            {e.lines.map((line,i)=><div key={i} className="flex justify-between gap-2 break-inside-avoid">
              <span>{line.name}</span><strong className="shrink-0 tabular-nums">{line.qty} {line.unit}</strong>
            </div>)}
            {e.note && <p className="whitespace-pre-wrap text-slate-600">{e.note}</p>}
          </td>
        </tr>)}
      </tbody>
    </table>
    <table className="mt-4 w-full table-fixed border-collapse text-left text-[8.5pt] tabular-nums">
      <colgroup><col className="w-[52%]"/><col className="w-[25%]"/><col className="w-[23%]"/></colgroup>
      <thead>
        <tr><th colSpan={3} className="pb-2 text-[11pt]">Current balances
          <span className="float-right text-[8pt] font-medium text-slate-600">At time of printing</span>
        </th></tr>
        <tr className={head}><th>Item</th><th>Type</th><th className="text-right">Balance</th></tr>
      </thead>
      <tbody>
        {!balances.length && <tr><td colSpan={3} className="py-3 text-center">No products or assets recorded.</td></tr>}
        {balances.map(b=><tr className={row} key={b.id}>
          <td>{b.name}</td><td>{b.type}</td>
          <td className={"text-right font-semibold "+(b.qty===0?"text-[#a32626]":"")}>{b.qty} {b.unit}</td>
        </tr>)}
      </tbody>
    </table>
    <DocSignatures items={["Prepared by","Approved by"]}/>
  </>;
}
