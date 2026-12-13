import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { DeliveryRow } from "@/lib/data/delivery";
import { DELIVERY_STATUS, FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatDate, formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";

export function DeliveryTable({ rows, showTeam = true }: { rows: DeliveryRow[]; showTeam?: boolean }) {
  return (
    <Table>
      <THead>
        <TR className="hover:bg-transparent">
          <TH>Delivery</TH>
          <TH>Customer</TH>
          <TH>Area</TH>
          {showTeam && <TH>Team</TH>}
          <TH>Date</TH>
          <TH className="text-right">Value</TH>
          <TH>Status</TH>
        </TR>
      </THead>
      <TBody>
        {rows.map((r) => {
          const done = r.status === "delivered" || r.status === "partially_delivered";
          return (
            <TR key={r.id} className="relative">
              <TD>
                <div className="grid leading-tight">
                  <Link href={`/deliveries/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                    {r.number}
                  </Link>
                  <span className="font-mono text-xs text-subtle">{r.orderNumber}</span>
                </div>
              </TD>
              <TD>
                <div className="grid leading-tight">
                  <span className="font-medium">{r.businessName ?? r.customerName}</span>
                  <span className="font-mono text-xs text-subtle">{formatPhone(r.contactPhone)}</span>
                </div>
              </TD>
              <TD className="text-sm text-subtle">{r.areaName ?? "—"}</TD>
              {showTeam && <TD className="text-sm whitespace-nowrap">{r.teamName}</TD>}
              <TD className="text-sm whitespace-nowrap">{formatDate(r.deliveryDate)}</TD>
              <TD className="text-right font-semibold whitespace-nowrap tabular-nums">
                {done ? formatMoney(r.deliveredValue) : <span className="font-normal text-subtle">{formatMoney(r.orderTotal)}</span>}
              </TD>
              <TD>
                <div className="grid justify-items-start gap-0.5">
                  <Badge variant={DELIVERY_STATUS[r.status].variant}>{DELIVERY_STATUS[r.status].label}</Badge>
                  {r.status === "failed" && r.failureReason && <span className="text-[11px] text-subtle">{FAILURE_REASONS[r.failureReason] ?? r.failureReason}</span>}
                </div>
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
