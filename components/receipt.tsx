import { Fragment } from "react";
import { DocAmountWords, DocFooter, DocHeader, DocPanels, DocStamp, DocTotals, type DocTotalRow } from "@/components/print-document";
import { PrintPage } from "@/components/print-portal";
import { BUSINESS } from "@/lib/business";
import type { ReceiptData } from "@/lib/data/pos";
import { formatDateTime, formatMoney } from "@/lib/format";
import { formatQty, qtyTotal } from "@/lib/products";
import { cn } from "@/lib/utils";

export type ReceiptWidth = "58" | "80" | "a4";

/** @page rule for the chosen paper — rendered inside the print portal only while printing a receipt. */
export function receiptPageCss(width: ReceiptWidth) {
  return width === "a4" ? "@media print { @page { size: A4; margin: 0 } }" : `@media print { @page { size: ${width}mm auto; margin: 0 } }`;
}

const plain = (n: number) => formatMoney(n).replace("Rs ", "");

/** Everything the receipt prints about how the sale was paid, worked out once for both layouts. */
function settle(data: ReceiptData) {
  const discounts = Math.round((data.lineDiscountTotal + data.saleDiscount) * 100) / 100;
  const onAccount = Math.round((data.total - data.paidAtSale) * 100) / 100;
  const due = onAccount > 0.005;
  const cash = data.cashReceived != null;
  const state = data.status === "voided" ? "Voided" : !due ? "Paid in full" : data.paidAtSale > 0.005 ? "Part paid" : "On account";
  const method = due && data.paidAtSale <= 0.005 ? "Credit (on account)" : cash ? "Cash" : "Card";
  const rows: DocTotalRow[] = [];
  if (cash) rows.push({ label: "Cash received", value: formatMoney(data.cashReceived) });
  else if (data.paidAtSale > 0.005) rows.push({ label: "Paid by card", value: formatMoney(data.paidAtSale) });
  if (data.changeGiven != null && data.changeGiven > 0) rows.push({ label: "Change given", value: formatMoney(data.changeGiven) });
  if (due && cash && data.paidAtSale > 0.005) rows.push({ label: "Paid now", value: formatMoney(data.paidAtSale) });
  if (due) rows.push({ label: "Balance on account", value: formatMoney(onAccount), tone: "strong" });
  const totalQty = qtyTotal(data.items, (i) => i.quantity, (i) => i.unit);
  return { discounts, onAccount, due, state, method, paymentRows: rows, totalQty };
}

/**
 * The sales invoice / receipt. Thermal widths use a narrow single column with small type;
 * A4 is a full invoice. Always black on white (it is printed or shown to a customer).
 */
export function Receipt({ data, width }: { data: ReceiptData; width: ReceiptWidth }) {
  const voided = data.status === "voided";
  const s = settle(data);

  if (width === "a4") {
    return (
      <PrintPage>
        {voided && <DocStamp label="Void" />}
        <DocHeader title="Invoice / Receipt" number={data.number} status={s.state} lines={[formatDateTime(data.createdAt)]} />
        <DocPanels
          panels={[
            { title: "Bill to", lines: [data.customerName] },
            { title: "Sale details", lines: [`Sold by ${data.sellerName}`, `Vehicle ${data.registrationNo}`, `Payment: ${s.method}`] },
          ]}
        />
        <table className="doc-table">
          <thead>
            <tr>
              <th className="idx">#</th>
              <th>Product</th>
              <th className="num">Qty</th>
              <th className="num">Unit price</th>
              <th className="num">Discount</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item, i) => (
              <tr key={item.id}>
                <td className="idx">{i + 1}</td>
                <td className="font-semibold">{item.productName}</td>
                <td className="num">{formatQty(item.quantity, item.unit)}</td>
                <td className="num">{formatMoney(item.unitPrice)}</td>
                <td className="num">{item.discount ? `−${formatMoney(item.discount)}` : "—"}</td>
                <td className="num font-semibold">{formatMoney(item.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td>
                {data.items.length} item{data.items.length === 1 ? "" : "s"}
              </td>
              <td className="num">{s.totalQty}</td>
              <td colSpan={3} />
            </tr>
          </tfoot>
        </table>
        <DocTotals
          rows={[
            { label: "Subtotal", value: formatMoney(data.subtotal) },
            ...(data.lineDiscountTotal > 0 ? [{ label: "Item discounts", value: `−${formatMoney(data.lineDiscountTotal)}` }] : []),
            ...(data.saleDiscount > 0 ? [{ label: "Bill discount", value: `−${formatMoney(data.saleDiscount)}` }] : []),
            { label: "Total", value: formatMoney(data.total), tone: "grand" as const },
            ...s.paymentRows,
          ]}
        >
          <DocAmountWords amount={data.total} />
          {s.discounts > 0 && <p className="mt-2 text-[9pt] font-semibold">You saved {formatMoney(s.discounts)} on this bill.</p>}
          {s.due && <p className="mt-2 text-[9pt]">{formatMoney(s.onAccount)} has been added to your account balance.</p>}
        </DocTotals>
        <DocFooter message="Thank you for your business!" printed={false} />
      </PrintPage>
    );
  }

  return (
    <div className={cn("relative bg-white font-mono leading-snug text-black", width === "58" ? "w-[58mm] px-[2mm] py-[3mm] text-[7.5pt]" : "w-[80mm] px-[4mm] py-[4mm] text-[9pt]")}>
      {voided && <VoidStamp />}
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
        {BUSINESS.email && <p className="text-[0.9em]">{BUSINESS.email}</p>}
        <p className="text-[0.85em]">Reg No: {BUSINESS.regNo}</p>
        <p className="mt-1.5 border-y border-black py-0.5 font-sans font-bold tracking-widest uppercase">Invoice</p>
      </div>
      <div className="mt-1.5 grid gap-px">
        <Row label="No." value={data.number} bold />
        <Row label="Date" value={formatDateTime(data.createdAt)} />
        <Row label="Customer" value={data.customerName} />
        <Row label="Sold by" value={data.sellerName} />
        <Row label="Vehicle" value={data.registrationNo} />
      </div>
      <Dash />
      <p className="flex justify-between font-bold">
        <span>Item</span>
        <span>Amount</span>
      </p>
      <Dash />
      {data.items.map((item, i) => (
        <div key={item.id} className="mb-1.5">
          <p className="font-sans font-semibold">
            {i + 1}. {item.productName}
          </p>
          <p className="flex justify-between gap-2 pl-[1.2em]">
            <span>
              {formatQty(item.quantity, item.unit)} × {plain(item.unitPrice)}
            </span>
            <span className="font-semibold">{plain(item.lineTotal)}</span>
          </p>
          {item.discount > 0 && <p className="pl-[1.2em]">less discount −{plain(item.discount)}</p>}
        </div>
      ))}
      <Dash />
      <Row label="Items" value={s.totalQty ? `${data.items.length} · ${s.totalQty}` : `${data.items.length}`} />
      <Row label="Subtotal" value={formatMoney(data.subtotal)} />
      {data.lineDiscountTotal > 0 && <Row label="Item discounts" value={`−${formatMoney(data.lineDiscountTotal)}`} />}
      {data.saleDiscount > 0 && <Row label="Bill discount" value={`−${formatMoney(data.saleDiscount)}`} />}
      <p className="my-1 flex justify-between gap-2 border-y-2 border-black py-1 font-sans text-[1.35em] font-extrabold">
        <span>TOTAL</span>
        <span>{formatMoney(data.total)}</span>
      </p>
      {s.paymentRows.map((r) => (
        <Row key={r.label} label={r.label} value={r.value} bold={r.tone === "strong"} />
      ))}
      <p className="mt-1.5 text-center font-sans font-bold tracking-wide uppercase">** {s.state} **</p>
      {s.discounts > 0 && <p className="text-center">You saved {formatMoney(s.discounts)}</p>}
      <Dash />
      <p className="text-center font-sans font-semibold">Thank you! Please come again.</p>
      <p className="text-center text-[0.85em]">Keep this receipt for your records.</p>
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

function VoidStamp() {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-label="Voided">
      <span className="-rotate-20 rounded border-4 border-red-600 px-4 py-1 font-sans text-[2em] font-black tracking-widest text-red-600 opacity-70">VOID</span>
    </div>
  );
}
