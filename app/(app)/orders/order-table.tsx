import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { OrderStatus } from "@/lib/db/schema";
import { formatDate, formatMoney } from "@/lib/format";
import { ORDER_STATUS } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";

export type OrderRow = {
  id: string;
  number: string;
  status: OrderStatus;
  deliveryDate: string;
  total: number;
  customerName: string;
  businessName: string | null;
  phone: string;
  areaName: string | null;
  items: number;
};

export function OrderTable({ rows, showCustomer = true }: { rows: OrderRow[]; showCustomer?: boolean }) {
  return (
    <Table>
      <THead>
        <TR className="hover:bg-transparent">
          <TH>Order</TH>
          {showCustomer && <TH>Customer</TH>}
          <TH>Delivery</TH>
          <TH>Area</TH>
          <TH className="text-right">Items</TH>
          <TH className="text-right">Total</TH>
          <TH>Status</TH>
        </TR>
      </THead>
      <TBody>
        {rows.map((r) => (
          <TR key={r.id} className="relative">
            <TD>
              <Link href={`/orders/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                {r.number}
              </Link>
            </TD>
            {showCustomer && (
              <TD>
                <div className="grid leading-tight">
                  <span className="font-medium">{r.businessName ?? r.customerName}</span>
                  <span className="font-mono text-xs text-subtle">{formatPhone(r.phone)}</span>
                </div>
              </TD>
            )}
            <TD className="text-sm whitespace-nowrap">{formatDate(r.deliveryDate)}</TD>
            <TD className="text-sm text-subtle">{r.areaName ?? "—"}</TD>
            <TD className="text-right tabular-nums">{r.items}</TD>
            <TD className="text-right font-semibold whitespace-nowrap tabular-nums">{formatMoney(r.total)}</TD>
            <TD>
              <Badge variant={ORDER_STATUS[r.status].variant}>{ORDER_STATUS[r.status].label}</Badge>
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
