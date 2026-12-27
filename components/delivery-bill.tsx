import { Fragment } from "react";
import { DocAmountWords, DocFooter, DocHeader, DocPanels, DocTotals } from "@/components/print-document";
import { PrintPage } from "@/components/print-portal";
import type { ReceiptWidth } from "@/components/receipt";
import { BUSINESS } from "@/lib/business";
import type { DeliveryBill } from "@/lib/data/delivery-bill";
import { formatDateTime, formatMoney } from "@/lib/format";
import { formatQty, qtyTotal } from "@/lib/products";
import { cn } from "@/lib/utils";

const plain = (n: number) => formatMoney(n).replace("Rs ", "");
const METHOD: Record<string, string> = { cash: "Cash", card: "Card", cheque: "Cheque", bank_transfer: "Bank transfer" };

/** The delivery bill: goods handed over, total, paid now, remaining — printed for the customer. */
export function DeliveryBillDoc({ data, width }: { data: DeliveryBill; width: ReceiptWidth }) {
  const paidHow = data.payments.length ? [...new Set(data.payments.map((p) => METHOD[p.method] ?? p.method))].join(" + ") : null;
  const state = data.remaining <= 0.005 ? "Paid in full" : data.paid > 0.005 ? "Part paid" : "On account";
  const totalQty = qtyTotal(data.lines, (l) => l.quantity, (l) => l.unit);

  if (width === "a4") {
    return (
      <PrintPage>
        <DocHeader title="Delivery bill" number={data.number} status={state} lines={[formatDateTime(data.date), `Order ${data.orderNumber}`]} />
        <DocPanels
          panels={[
            { title: "Bill to", lines: [data.customer.name, ...(data.customer.contact ? [data.customer.contact] : []), data.customer.phone, data.customer.address] },
            { title: "Delivered", lines: [`By ${data.deliveredBy ?? data.team}`, `Vehicle ${data.vehicle ?? "—"}`, `Received by ${data.receivedBy ?? "—"}`] },
          ]}
        />
        <table className="doc-table">
          <thead>
            <tr>
              <th className="idx">#</th>
              <th>Product</th>
              <th className="num">Qty</th>
              <th className="num">Price</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {data.lines.map((l, i) => (
              <tr key={l.id}>
                <td className="idx">{i + 1}</td>
                <td className="font-semibold">
                  {l.productName}
                  <span className="sub font-mono">{l.sku}</span>
                </td>
                <td className="num">{formatQty(l.quantity, l.unit)}</td>
                <td className="num">{formatMoney(l.unitPrice)}</td>
                <td className="num font-semibold">{formatMoney(l.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td>
                {data.lines.length} item{data.lines.length === 1 ? "" : "s"}
              </td>
              <td className="num">{totalQty}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
        <DocTotals
          rows={[
            ...(data.orderDiscount > 0 ? [{ label: "Order discount", value: `−${formatMoney(data.orderDiscount)}` }] : []),
            { label: data.monthly?"Order total":"Total", value: formatMoney(data.total), tone: "grand" as const },
            { label: `Paid now${paidHow ? ` (${paidHow})` : ""}`, value: formatMoney(data.paid) },
            { label: data.monthly?"Order remaining":"Remaining on this bill", value: formatMoney(data.remaining), tone: "strong" as const },
            { label: "Your total balance", value: formatMoney(Math.max(0, data.accountBalance)), tone: "muted" as const },
          ]}
        >
          <DocAmountWords amount={data.total} />
        </DocTotals>
        <DocFooter message="Thank you for your business!" printed={false} />
      </PrintPage>
    );
  }

  return (
    <div className={cn("relative bg-white font-mono leading-snug text-black", width === "58" ? "w-[58mm] px-[2mm] py-[3mm] text-[7.5pt]" : "w-[80mm] px-[4mm] py-[4mm] text-[9pt]")}>
      <div className="text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- plain, eager <img> so it is loaded before the print dialog opens */}
        <img src={BUSINESS.logo} alt="" width={64} height={64} className={cn("mx-auto mb-1", width === "58" ? "size-[12mm]" : "size-[16mm]")} />
        <p className="font-sans text-[1.15em] leading-tight font-extrabold">{BUSINESS.nameSi}</p>
        <p className="font-sans text-[1.15em] leading-tight font-extrabold">{BUSINESS.name}</p>
        {BUSINESS.address && <p className="text-[0.9em]">{BUSINESS.address}</p>}
        {BUSINESS.phone && (
          <p className="text-[0.9em]">
            Tel{" "}
            {BUSINESS.phone.split("/").map((n, i) => (
              <Fragment key={i}>
                {i > 0 && " / "}
                <span className="whitespace-nowrap">{n.trim()}</span>
              </Fragment>
            ))}
          </p>
        )}
        <p className="mt-1.5 border-y border-black py-0.5 font-sans font-bold tracking-widest uppercase">Delivery bill</p>
      </div>
      <div className="mt-1.5 grid gap-px">
        <Row label="No." value={data.number} bold />
        <Row label="Order" value={data.orderNumber} />
        <Row label="Date" value={formatDateTime(data.date)} />
        <Row label="Customer" value={data.customer.name} />
        <Row label="Phone" value={data.customer.phone} />
        {data.vehicle && <Row label="Vehicle" value={data.vehicle} />}
        {data.deliveredBy && <Row label="By" value={data.deliveredBy} />}
      </div>
      <Dash />
      <p className="flex justify-between font-bold">
        <span>Item</span>
        <span>Amount</span>
      </p>
      <Dash />
      {data.lines.map((l, i) => (
        <div key={l.id} className="mb-1.5">
          <p className="font-sans font-semibold">
            {i + 1}. {l.productName}
          </p>
          <p className="flex justify-between gap-2 pl-[1.2em]">
            <span>
              {formatQty(l.quantity, l.unit)} × {plain(l.unitPrice)}
            </span>
            <span className="font-semibold">{plain(l.amount)}</span>
          </p>
        </div>
      ))}
      <Dash />
      <Row label="Items" value={totalQty ? `${data.lines.length} · ${totalQty}` : `${data.lines.length}`} />
      {data.orderDiscount > 0 && <Row label="Order discount" value={`−${formatMoney(data.orderDiscount)}`} />}
      <p className="my-1 flex justify-between gap-2 border-y-2 border-black py-1 font-sans text-[1.35em] font-extrabold">
        <span>{data.monthly?"ORDER TOTAL":"TOTAL"}</span>
        <span>{formatMoney(data.total)}</span>
      </p>
      <Row label={`Paid now${paidHow ? ` (${paidHow})` : ""}`} value={formatMoney(data.paid)} bold />
      <p className="mt-0.5 flex justify-between gap-2 font-sans text-[1.15em] font-extrabold">
        <span>REMAINING</span>
        <span>{formatMoney(data.remaining)}</span>
      </p>
      <Row label="Total balance" value={formatMoney(Math.max(0, data.accountBalance))} />
      <p className="mt-1.5 text-center font-sans font-bold tracking-wide uppercase">** {state} **</p>
      {data.receivedBy && <p className="text-center">Received by {data.receivedBy}</p>}
      <Dash />
      <p className="text-center font-sans font-semibold">Thank you!</p>
      <p className="text-center text-[0.85em]">Keep this bill for your records.</p>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <p className={cn("flex justify-between gap-3", bold && "font-bold")}>
      <span className="shrink-0">{label}</span>
      <span className="text-right">{value}</span>
    </p>
  );
}

function Dash() {
  return <div className="my-1.5 border-t border-dashed border-black" aria-hidden />;
}
