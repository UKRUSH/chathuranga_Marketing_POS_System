import type { CSSProperties } from "react";
import Link from "next/link";
import { CalendarClock, MapPin, Phone, TriangleAlert, Truck } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { DeliveryRow } from "@/lib/data/delivery";
import type { DeliveryStatus } from "@/lib/db/schema";
import { DELIVERY_STATUS, FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatDate, formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";

/** Colour family per status (dot, row edge and pill via data-tone). */
export const DELIVERY_TONE: Record<DeliveryStatus, "violet" | "warning" | "success" | "danger" | "muted"> = {
  assigned: "violet",
  out_for_delivery: "warning",
  delivered: "success",
  partially_delivered: "warning",
  failed: "danger",
  cancelled: "muted",
};

/** Stable hue per team name, so a team keeps its colour everywhere. */
export function teamHue(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function dayDiff(day: string, today: string) {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/**
 * `compact` (narrow cards, e.g. a vehicle's page): the date goes under the delivery number and
 * the area and address under the customer, instead of their own columns, so everything fits
 * without scrolling sideways.
 */
export function DeliveryTable({ rows, showTeam = true, today, compact = false }: { rows: DeliveryRow[]; showTeam?: boolean; today?: string; compact?: boolean }) {
  return (
    <Table>
      <THead>
        <TR className="hover:bg-transparent">
          <TH>Delivery</TH>
          <TH>Customer</TH>
          {!compact && <TH>Area</TH>}
          {showTeam && <TH>Team</TH>}
          {!compact && <TH>Date</TH>}
          <TH className="text-right">Value</TH>
          <TH>Status</TH>
        </TR>
      </THead>
      <TBody>
        {rows.map((r, i) => {
          const done = r.status === "delivered" || r.status === "partially_delivered";
          const active = r.status === "assigned" || r.status === "out_for_delivery";
          const name = r.businessName ?? r.customerName;
          const diff = today && active ? dayDiff(r.deliveryDate, today) : null;
          const share = r.status === "partially_delivered" && r.orderTotal > 0 ? Math.round((r.deliveredValue / r.orderTotal) * 100) : null;
          return (
            <TR key={r.id} className="dlv-row relative" data-tone={DELIVERY_TONE[r.status]} style={{ "--i": i } as CSSProperties}>
              <TD>
                <div className="grid leading-tight">
                  <Link href={`/deliveries/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                    {r.number}
                  </Link>
                  <span className="font-mono text-xs whitespace-nowrap text-subtle">{r.orderNumber}</span>
                  {compact && <span className="mt-0.5 text-xs font-medium whitespace-nowrap">{formatDate(r.deliveryDate)}</span>}
                </div>
              </TD>
              <TD>
                <div className="flex min-w-44 items-center gap-2.5">
                  <Avatar name={name} className="size-8 text-[11px]" />
                  <div className="grid min-w-0 leading-tight">
                    <span className="truncate font-medium">{name}</span>
                    <a href={`tel:${r.contactPhone}`} className="dlv-phone relative z-10" title={`Call ${name}`}>
                      <Phone className="size-3" aria-hidden />
                      {formatPhone(r.contactPhone)}
                    </a>
                    {compact && (
                      <span className="mt-0.5 inline-flex max-w-64 items-center gap-1 text-[11px] text-subtle" title={r.deliveryAddress ?? undefined}>
                        <MapPin className="size-3 shrink-0 opacity-60" aria-hidden />
                        <span className="truncate">
                          {r.areaName ?? "No area"}
                          {r.deliveryAddress ? ` · ${r.deliveryAddress}` : ""}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              </TD>
              {!compact && (
                <TD className="text-sm text-subtle">
                  <span className="grid max-w-40 leading-tight">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <MapPin className="size-3.5 opacity-60" aria-hidden />
                      {r.areaName ?? "—"}
                    </span>
                    {r.deliveryAddress && (
                      <span className="truncate text-[11px]" title={r.deliveryAddress}>
                        {r.deliveryAddress}
                      </span>
                    )}
                  </span>
                </TD>
              )}
              {showTeam && (
                <TD>
                  <span className="dlv-team" style={{ "--team-hue": teamHue(r.teamName) } as CSSProperties}>
                    <Truck className="size-3.5" aria-hidden />
                    {r.teamName}
                  </span>
                </TD>
              )}
              {!compact && (
                <TD>
                  <span className="grid leading-tight">
                    <span className="text-sm whitespace-nowrap">{formatDate(r.deliveryDate)}</span>
                    {diff != null && diff <= 1 && (
                      <span className="dlv-when" data-when={diff < 0 ? "overdue" : diff === 0 ? "today" : "tomorrow"}>
                        <CalendarClock className="size-3" aria-hidden />
                        {diff < 0 ? `Overdue ${-diff}d` : diff === 0 ? "Today" : "Tomorrow"}
                      </span>
                    )}
                  </span>
                </TD>
              )}
              <TD className="text-right whitespace-nowrap">
                <span className="grid justify-items-end leading-tight">
                  {done ? (
                    <span className="font-semibold tabular-nums">{formatMoney(r.deliveredValue)}</span>
                  ) : (
                    <span className={r.status === "failed" || r.status === "cancelled" ? "text-subtle line-through decoration-1 tabular-nums" : "text-subtle tabular-nums"}>{formatMoney(r.orderTotal)}</span>
                  )}
                  <span className="text-[11px] text-subtle tabular-nums">
                    {share != null ? `${share}% of ${formatMoney(r.orderTotal)}` : `${r.items} item${r.items === 1 ? "" : "s"}`}
                  </span>
                  {done && (
                    <span className="text-[11px] whitespace-nowrap tabular-nums">
                      paid {formatMoney(r.collectedAmount)}
                      {r.deliveredValue - r.collectedAmount > 0.005 && <span className="font-semibold text-destructive"> · left {formatMoney(r.deliveredValue - r.collectedAmount)}</span>}
                    </span>
                  )}
                </span>
              </TD>
              <TD>
                <div className="grid justify-items-start gap-1" title={DELIVERY_STATUS[r.status].hint}>
                  <span className="dlv-status" data-tone={DELIVERY_TONE[r.status]}>
                    <span className="dlv-status-dot" aria-hidden />
                    {DELIVERY_STATUS[r.status].label}
                  </span>
                  {r.status === "failed" && r.failureReason && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-destructive">
                      <TriangleAlert className="size-3" aria-hidden />
                      {FAILURE_REASONS[r.failureReason] ?? r.failureReason}
                    </span>
                  )}
                </div>
              </TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}
