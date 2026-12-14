import type { ReceiptData } from "@/lib/data/pos";
import { formatDateTime, formatMoney } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";

export type ReceiptWidth = "58" | "80" | "a4";

const BUSINESS = { name: "Chathuranga Marketing Service", line: "Marketing & Distribution" };

/** @page rule for the chosen paper — rendered inside the print portal only while printing a receipt. */
export function receiptPageCss(width: ReceiptWidth) {
  return width === "a4" ? "@media print { @page { size: A4; margin: 0 } }" : `@media print { @page { size: ${width}mm auto; margin: 0 } }`;
}

/**
 * The sales invoice / receipt. Thermal widths use a narrow single column with small type;
 * A4 is a full invoice. Always black on white (it is printed or shown to a customer).
 */
export function Receipt({ data, width }: { data: ReceiptData; width: ReceiptWidth }) {
  const voided = data.status === "voided";
  const discounts = data.lineDiscountTotal + data.saleDiscount;
  const onAccount = Math.round((data.total - data.paidAtSale) * 100) / 100;
  const payment = (
    <>
      {data.cashReceived != null && <Row label="Cash received" value={formatMoney(data.cashReceived)} />}
      {data.cashReceived == null && data.paidAtSale > 0 && <Row label="Paid by card" value={formatMoney(data.paidAtSale)} />}
      {data.changeGiven != null && data.changeGiven > 0 && <Row label="Change" value={formatMoney(data.changeGiven)} />}
      {onAccount > 0.005 && (
        <>
          {data.paidAtSale > 0 && data.cashReceived != null && <Row label="Paid now" value={formatMoney(data.paidAtSale)} />}
          <Row label="On your account" value={formatMoney(onAccount)} strong />
        </>
      )}
    </>
  );


  if (width === "a4") {
    return (
      <div className="relative bg-white p-[14mm] font-sans text-[10pt] text-black">
        {voided && <VoidStamp />}
        <div className="mb-5 flex items-start justify-between border-b-2 border-black pb-3">
          <div>
            <p className="text-[14pt] font-bold">{BUSINESS.name}</p>
            <p>{BUSINESS.line}</p>
          </div>
          <div className="text-right">
            <p className="text-[9pt] tracking-wider uppercase">Invoice</p>
            <p className="font-mono text-[14pt] font-bold">{data.number}</p>
            <p>{formatDateTime(data.createdAt)}</p>
          </div>
        </div>
        <div className="mb-5 grid grid-cols-2 gap-6">
          <div>
            <p className="font-bold">Bill to</p>
            <p>{data.customerName}</p>
          </div>
          <div className="text-right">
            <p>Sold by {data.sellerName}</p>
            <p>Vehicle {data.registrationNo}</p>
            <p>{onAccount > 0.005 ? (data.paidAtSale > 0 ? "Part paid, rest on account" : "On account") : data.cashReceived != null ? "Paid in cash" : "Paid by card"}</p>
          </div>
        </div>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-y border-black text-left">
              <th className="py-1.5">#</th>
              <th>Product</th>
              <th className="text-right">Qty</th>
              <th className="text-right">Price</th>
              <th className="text-right">Discount</th>
              <th className="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item, i) => (
              <tr key={item.id} className="border-b border-black/20">
                <td className="py-1">{i + 1}</td>
                <td>{item.productName}</td>
                <td className="text-right">{formatQty(item.quantity, item.unit)}</td>
                <td className="text-right">{formatMoney(item.unitPrice)}</td>
                <td className="text-right">{item.discount ? formatMoney(item.discount) : "—"}</td>
                <td className="text-right">{formatMoney(item.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 ml-auto grid w-72 gap-1">
          <Row label="Subtotal" value={formatMoney(data.subtotal)} />
          {discounts > 0 && <Row label="Discounts" value={`−${formatMoney(discounts)}`} />}
          <Row label="Total" value={formatMoney(data.total)} strong />
          {payment}
        </div>
        <p className="mt-12 text-center text-[9pt]">Thank you for your business.</p>
      </div>
    );
  }

  return (
    <div className={cn("relative bg-white font-mono text-black", width === "58" ? "w-[58mm] px-[2mm] py-[3mm] text-[7.5pt]" : "w-[80mm] px-[4mm] py-[4mm] text-[9pt]")}>
      {voided && <VoidStamp />}
      <div className="text-center">
        <p className="font-sans text-[1.25em] font-bold">{BUSINESS.name}</p>
        <p>{BUSINESS.line}</p>
      </div>
      <Dash />
      <p className="font-bold">{data.number}</p>
      <p>{formatDateTime(data.createdAt)}</p>
      <p>Customer: {data.customerName}</p>
      <p>
        Sold by: {data.sellerName} · {data.registrationNo}
      </p>
      <Dash />
      {data.items.map((item) => (
        <div key={item.id} className="mb-1">
          <p className="font-sans font-semibold">{item.productName}</p>
          <p className="flex justify-between">
            <span>
              {formatQty(item.quantity)} × {formatMoney(item.unitPrice).replace("Rs ", "")}
            </span>
            <span>{formatMoney(item.lineTotal).replace("Rs ", "")}</span>
          </p>
          {item.discount > 0 && <p className="text-right">disc −{formatMoney(item.discount).replace("Rs ", "")}</p>}
        </div>
      ))}
      <Dash />
      <Row label="Subtotal" value={formatMoney(data.subtotal)} />
      {discounts > 0 && <Row label="Discounts" value={`−${formatMoney(discounts)}`} />}
      <Row label="TOTAL" value={formatMoney(data.total)} strong />
      {payment}
      <Dash />
      <p className="text-center">Thank you! Please come again.</p>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <p className={cn("flex justify-between gap-3", strong && "border-t border-black pt-0.5 text-[1.15em] font-bold")}>
      <span>{label}</span>
      <span>{value}</span>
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
