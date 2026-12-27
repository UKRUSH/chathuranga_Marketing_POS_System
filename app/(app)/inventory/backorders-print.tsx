import { DocFacts, DocFooter, DocHeader, DocNote, DocSignatures } from "@/components/print-document";
import { PrintPage, PrintPortal } from "@/components/print-portal";
import type { backorderLines, backorderProducts } from "@/lib/data/inventory";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatQty, roundQty } from "@/lib/products";

type Products = Awaited<ReturnType<typeof backorderProducts>>;
type Lines = Awaited<ReturnType<typeof backorderLines>>;

/**
 * "Stock needed for orders" — an A4 portrait sheet on the letterhead, printed from the Inventory
 * page: what each product still needs (to order from suppliers).
 */
export function BackordersPrint({ dates, products, lines, preparedBy }: { dates: { from: string; to: string }; products: Products; lines: Lines; preparedBy: string }) {
  const orders = new Set(lines.map((l) => l.orderId)).size;
  const oldest = lines[0]?.since;
  const now = new Date();
  return (
    <PrintPortal>
      <PrintPage>
        <DocHeader title="Stock needed for orders" lines={[`As of ${formatDateTime(now)}`, ...(dates.from || dates.to ? [`Confirmed ${dates.from ? "from " + formatDate(dates.from) : ""} ${dates.to ? "through " + formatDate(dates.to) : ""}`] : []), "Products confirmed orders are waiting for — what to order or receive"]} />
        <DocFacts
          columns={3}
          facts={[
            ["Products short", String(products.length)],
            ["Orders waiting", String(orders)],
            ["Waiting since", oldest ? formatDate(oldest) : "—"],
          ]}
        />

        <table className="doc-table mb-4">
          <thead>
            <tr>
              <th className="idx">#</th>
              <th>Product ID</th>
              <th>Product name</th>
              <th className="num">Still needed</th>
              <th className="num">Free now</th>
              <th className="num">Orders</th>
              <th className="wrap">Waiting since</th>
              <th className="wrap">First delivery</th>
            </tr>
          </thead>
          <tbody>
            {products.map((r, i) => (
              <tr key={r.productId}>
                <td className="idx">{i + 1}</td>
                <td className="font-mono whitespace-nowrap">{r.sku}</td>
                <td className="font-semibold">{r.name}</td>
                <td className="num text-[11pt] font-extrabold">{formatQty(r.toFill, r.unit)}</td>
                <td className="num">{formatQty(Math.max(0, roundQty(r.onHand - r.reserved)), r.unit)}</td>
                <td className="num">{r.orders}</td>
                <td className="whitespace-nowrap">{formatDate(r.oldest)}</td>
                <td className="whitespace-nowrap">{formatDate(r.earliestDelivery)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <DocNote label="How it fills">Stock received from now on goes to these orders automatically, oldest order first. An order goes to a delivery team once fully filled.</DocNote>
        <DocSignatures items={[{ label: "Prepared by", name: preparedBy }, { label: "Checked by (inventory)" }]} />
        <DocFooter />
      </PrintPage>
    </PrintPortal>
  );
}
