import { Badge } from "@/components/ui/badge";
import type { CSSProperties } from "react";
import Link from "next/link";
import { CalendarClock, Truck } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { OrderStatus } from "@/lib/db/schema";
import { formatDate, formatMoney, formatRelative } from "@/lib/format";
import { sampleLabels } from "@/lib/sample-labels";
import { ORDER_STATUS } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";

export type OrderRow = {
  id: string;
  number: string;
  sample: { number: number; status: keyof typeof sampleLabels } | null;
  status: OrderStatus;
  deliveryDate: string;
  total: number;
  peopleCount?: number;
  remaining?: number;
  customerName: string;
  businessName: string | null;
  phone: string;
  areaName: string | null;
  items: number;
  /** Lines still waiting for stock (confirmed orders). */
  shortLines?: number;
  createdAt?: Date | string;
  teamName?: string | null;
};

/** Colour family per status (drives the dot, row edge and pill via data-tone). */
export const STATUS_TONE: Record<OrderStatus, "muted" | "primary" | "violet" | "warning" | "success" | "danger"> = {
  draft: "muted",
  confirmed: "primary",
  assigned: "violet",
  out_for_delivery: "warning",
  delivered: "success",
  partially_delivered: "warning",
  failed: "danger",
  closed: "success",
  cancelled: "muted",
};

const OPEN: OrderStatus[] = ["draft", "confirmed", "assigned", "out_for_delivery", "failed"];

/** How far along draft → confirmed → assigned → on the road → delivered (0–4); null = cancelled. */
function progressStep(status: OrderStatus): number | null {
  switch (status) {
    case "draft":
      return 0;
    case "confirmed":
      return 1;
    case "assigned":
      return 2;
    case "out_for_delivery":
    case "failed":
      return 3;
    case "cancelled":
      return null;
    default:
      return 4;
  }
}

/** Whole days from `today` to `day` (both YYYY-MM-DD). */
function dayDiff(day: string, today: string) {
  return Math.round((Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) - Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))) / 86_400_000);
}

function DeliveryWhen({ date, status, today }: { date: string; status: OrderStatus; today?: string }) {
  if (!today || !OPEN.includes(status)) return <span className="text-sm whitespace-nowrap">{formatDate(date)}</span>;
  const diff = dayDiff(date, today);
  const kind = diff < 0 ? "overdue" : diff === 0 ? "today" : diff === 1 ? "tomorrow" : "later";
  return (
    <span className="grid leading-tight">
      <span className="text-sm whitespace-nowrap">{formatDate(date)}</span>
      {kind !== "later" && (
        <span className="ord-when" data-when={kind}>
          <CalendarClock className="size-3" aria-hidden />
          {kind === "overdue" ? `Overdue ${-diff}d` : kind === "today" ? "Today" : "Tomorrow"}
        </span>
      )}
    </span>
  );
}

export function OrderTable({ rows, showCustomer = true, today, now }: { rows: OrderRow[]; showCustomer?: boolean; today?: string; now?: number }) {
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
        {rows.map((r, i) => {
          const tone = STATUS_TONE[r.status];
          const step = progressStep(r.status);
          const name = r.businessName ?? r.customerName;
          return (
            <TR key={r.id} className="ord-row relative" data-tone={tone} style={{ "--i": i } as CSSProperties}>
              <TD>
                <div className="grid leading-tight">
                  <Link href={`/orders/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                    {r.number}
                  </Link>
                  {r.sample ? (
                    <Badge className="my-1 w-fit" variant={r.sample.status === "returned" ? "warning" : "success"}>
                      Sample {sampleLabels[r.sample.status]} / SMP-{r.sample.number}
                    </Badge>
                  ) : <span className="my-1 text-xs text-subtle">No sample</span>}
                  {r.createdAt && now != null && <span className="text-[11px] whitespace-nowrap text-subtle">taken {formatRelative(r.createdAt, now)}</span>}
                </div>
              </TD>
              {showCustomer && (
                <TD>
                  <div className="flex min-w-48 items-center gap-2.5">
                    <Avatar name={name} className="size-8 text-[11px]" />
                    <div className="grid min-w-0 leading-tight">
                      <span className="truncate font-medium">{name}</span>
                      <span className="font-mono text-xs text-subtle">{formatPhone(r.phone)}</span>
                    </div>
                  </div>
                </TD>
              )}
              <TD>
                <DeliveryWhen date={r.deliveryDate} status={r.status} today={today} />
              </TD>
              <TD className="text-sm text-subtle">
                <span className="grid leading-tight">
                  <span className="whitespace-nowrap">{r.areaName ?? "—"}</span>
                  {r.teamName && (
                    <span className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap">
                      <Truck className="size-3" aria-hidden />
                      {r.teamName}
                    </span>
                  )}
                </span>
              </TD>
              <TD className="text-right tabular-nums">{r.items}</TD>
              <TD className="text-right font-semibold whitespace-nowrap tabular-nums">{formatMoney(r.total)}
                {(r.peopleCount??1)>1 && <div className="text-xs text-subtle">{r.peopleCount} months</div>}
                {r.remaining!==undefined && <div className="text-xs text-subtle">Remaining {formatMoney(r.remaining)}</div>}
              </TD>
              <TD>
                <span className="grid gap-1.5" title={ORDER_STATUS[r.status].hint}>
                  <span className="ord-status" data-tone={tone}>
                    <span className="ord-status-dot" aria-hidden />
                    {ORDER_STATUS[r.status].label}
                  </span>
                  {!!r.shortLines && (
                    <Badge variant="warning" title="Confirmed with too little stock — filled automatically when stock arrives">
                      Waiting for stock
                    </Badge>
                  )}
                  {step != null && (
                    <span className="ord-steps" aria-hidden>
                      {[0, 1, 2, 3].map((s) => (
                        <span key={s} data-on={s < step ? "" : undefined} />
                      ))}
                    </span>
                  )}
                </span>
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
