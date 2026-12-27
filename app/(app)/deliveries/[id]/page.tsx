import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, CalendarRange, ClipboardList, ExternalLink, MapPin, Phone, Printer, StickyNote, Store, Truck, Undo2, UserCheck, Users } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { DocFooter, DocHeader, DocNote, DocPanels, DocSignatures, DocStamp, DocTotals } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { canWorkOnTeam, getDelivery, teamOptions } from "@/lib/data/delivery";
import { availableCredit } from "@/lib/payments";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { DELIVERY_STATUS, FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty, qtyTotal, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { unassignDelivery } from "../actions";
import { AssignDialogButton } from "../assign-dialog";
import { OutcomeForm } from "./outcome-form";
import { PlanPayments } from "./plan-payments";
import { deliveryInstallment, planMonths, planRootOf, type MonthlyPlan } from "@/lib/data/plan-months";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Delivery" };

type Props = PageProps<"/deliveries/[id]">;

export default function DeliveryPage({ params }: Props) {
  return (
    <div className="grid gap-6">
      <BackLink href="/deliveries/today" />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-32 rounded-xl" />
            <CardSkeleton className="min-h-80" />
          </div>
        }
      >
        <DeliveryDetail params={params} />
      </Suspense>
    </div>
  );
}

async function DeliveryDetail({ params }: Pick<Props, "params">) {
  const user = await requireUser();
  if (!can(user.role, "delivery.view") && !can(user.role, "delivery.update")) return <AccessDenied />;
  const { id } = await params;
  const data = await getDelivery(id, user);
  if (!data) notFound();
  const { delivery: d, order: o, customer: c, areaName, team, vehicle, items } = data;
  const status = DELIVERY_STATUS[d.status];
  const open = d.status === "assigned" || d.status === "out_for_delivery";
  const manage = can(user.role, "delivery.manage");
  const canRecord = open && (await canWorkOnTeam(user, d.teamId));
  const account = canRecord ? await availableCredit(c.id) : null;
  const factor = o.subtotal - o.lineDiscountTotal > 0 ? o.total / (o.subtotal - o.lineDiscountTotal) : 1;
  const completed = d.status === "delivered" || d.status === "partially_delivered";
  const { orderTotal, months, packagePrice } = data.pricing;
  const rootId = await planRootOf(o.id);
  const plan = rootId ? await planMonths(rootId) : null;
  const installment = plan ? deliveryInstallment(plan, d.id, d.deliveryDate) : null;
  const partial = d.status === "partially_delivered";
  const billTotal = partial ? d.deliveredValue : orderTotal;
  const remaining = d.planRemaining ?? Math.max(0, Math.round((billTotal - d.collectedAmount) * 100) / 100);
  const customerLabel = c.businessName ?? c.name;
  const today = todayIso();
  const teams = manage && d.status === "assigned" ? await teamOptions() : [];
  const shortTotal = roundQty(items.reduce((sum, { item }) => sum + Math.max(0, item.quantity - item.deliveredQuantity), 0));
  const [service] = await (await getDb()).select({ lines: schema.inquiries.lines, stage: schema.inquiries.stage }).from(schema.inquiries).where(eq(schema.inquiries.replacementOrderId, o.id));
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.deliveryAddress)}`;

  return (
    <>
      {d.status === "failed" && (
        <Alert variant="error" title={`Not delivered — ${FAILURE_REASONS[d.failureReason ?? ""] ?? d.failureReason}`}>
          {d.note ? `${d.note}. ` : ""}Recorded by {d.completedByName ?? "—"} on {formatDateTime(d.completedAt)}. The order keeps its stock until the office re-sends or cancels it.
        </Alert>
      )}
      {d.status === "cancelled" && <Alert variant="info" title="Withdrawn from the team">{d.note ?? "This delivery was taken back before it left."}</Alert>}
      {service && (
        <Alert variant={service.stage === "done" ? "success" : "warning"} title={service.stage === "done" ? "Replacement done — old product back at the warehouse" : service.stage === "return_old" ? "Old product taken — return it to the warehouse" : "Replacement: take the old product"}>
          Hand over the new {(service.lines ?? []).map((l) => `${l.name} × ${formatQty(l.quantity, l.unit)}`).join(", ")} and take the damaged one. Then press “Returned to warehouse” (Today&apos;s run or Inquiries → Damage) when it is handed in — that puts it in damaged stock.
        </Alert>
      )}
      {open && d.deliveryDate < today && <Alert variant="warning" title="Overdue">This was due on {formatDate(d.deliveryDate)}.</Alert>}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-1">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Delivery</p>
            <h1 className="flex flex-wrap items-center gap-3 font-mono text-2xl font-extrabold tracking-tight">
              {d.number} <Badge variant={status.variant}>{status.label}</Badge>
              {d.onVehicle && <Badge variant="solid">On the vehicle</Badge>}
            </h1>
            <p className="text-sm text-subtle">
              {status.hint} · order{" "}
              {can(user.role, "orders.view") ? (
                <Link href={`/orders/${o.id}`} className="font-mono font-semibold text-primary hover:underline">
                  {o.number}
                </Link>
              ) : (
                <span className="font-mono">{o.number}</span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {manage && d.status === "assigned" && !d.onVehicle && (
              <>
                <AssignDialogButton
                  orderId={o.id}
                  orderNumber={o.number}
                  areaId={o.areaId}
                  teams={teams}
                  currentTeamId={d.teamId}
                  defaultDate={d.deliveryDate}
                  minDate={today}
                  label="Change team"
                  variant="outline"
                />
                <ActionButton
                  action={unassignDelivery.bind(null, d.id)}
                  confirm={{ title: `Take ${o.number} back from ${team.name}?`, description: "The order goes back to Confirmed with its stock still reserved.", confirmLabel: "Take back" }}
                >
                  <Undo2 /> Take back
                </ActionButton>
              </>
            )}
            <PrintButton label="Delivery note" />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid content-start gap-6 lg:col-span-2">
          {canRecord ? (
            months > 1 && !installment ? (
              <Card><CardContent>Check the monthly schedule before recording this delivery.</CardContent></Card>
            ) : <OutcomeForm key={d.id}
              installment={installment} followUp={!!data.plan} months={months} packagePrice={packagePrice} paidAhead={data.paidAhead}
              deliveryId={d.id}
              lines={items.map(({ item, sku, lineTotal, orderQuantity }) => ({
                id: item.id,
                productName: item.productName,
                sku,
                unit: item.unit,
                quantity: item.quantity,
                unitValue: lineTotal != null && orderQuantity ? (lineTotal / orderQuantity) * factor : 0,
              }))}
              account={{ balance: account?.balance ?? 0, creditLimit: account?.creditLimit ?? 0 }}
            />
          ) : (
            <Card className="animate-in overflow-hidden">
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Product</TH>
                    <TH className="text-right">Sent</TH>
                    {completed && <TH className="text-right">Delivered</TH>}
                  </TR>
                </THead>
                <TBody>
                  {items.map(({ item, sku }) => (
                    <TR key={item.id}>
                      <TD>
                        <div className="grid leading-tight">
                          <span className="font-semibold">{item.productName}</span>
                          <span className="font-mono text-xs text-subtle">{sku}</span>
                        </div>
                      </TD>
                      <TD className="text-right tabular-nums">{formatQty(item.quantity, item.unit)}</TD>
                      {completed && (
                        <TD className={cn("text-right font-semibold tabular-nums", item.deliveredQuantity < item.quantity && "text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]")}>
                          {formatQty(item.deliveredQuantity, item.unit)}
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
              {completed && (
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border px-5 py-4 text-sm sm:px-6">
                  <span className="flex items-center gap-2">
                    <UserCheck className="size-4 text-success" aria-hidden /> Received by <strong>{d.receiverName}</strong> · {formatDateTime(d.completedAt)} · recorded by {d.completedByName}
                  </span>
                  <span className="font-semibold tabular-nums">Monthly package price {formatMoney(packagePrice)}</span>
                </div>
              )}
              {completed && (
                <div className="grid grid-cols-1 gap-3 border-t border-border px-5 py-4 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-center sm:px-6">
                  {[
                    { label: partial ? "Delivered value" : "Order total", value: billTotal, tone: "" },
                    { label: "Paid on delivery", value: d.collectedAmount, tone: "" },
                    { label: "Remaining", value: remaining, tone: remaining > 0.005 ? "text-destructive" : "" },
                  ].map((x) => (
                    <span key={x.label} className="surface-muted grid rounded-lg px-3 py-2">
                      <span className="text-[11px] text-subtle">{x.label}</span>
                      <span className={`text-base font-extrabold tabular-nums ${x.tone}`}>{formatMoney(x.value)}</span>
                    </span>
                  ))}
                  <Link href={`/deliveries/${d.id}/bill`} className={buttonVariants()}>
                    <Printer /> Print bill
                  </Link>
                </div>
              )}
              {completed && d.note && <p className="border-t border-border px-5 py-3 text-sm text-subtle sm:px-6">Note: {d.note}</p>}
            </Card>
          )}
          <PlanPaymentsCard plan={plan} current={installment?.month ?? d.deliveryDate.slice(0, 7)} canPay={can(user.role, "payments.manage") || can(user.role, "payments.collect")} linkPayments={can(user.role, "payments.view") || can(user.role, "payments.manage")} />
        </div>

        <Card className="animate-in content-start">
          <CardHeader>
            <CardTitle>Where & who</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 text-sm">
              <div className="flex gap-3">
                <Store className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Customer</dt>
                  <dd className="font-semibold">{customerLabel}</dd>
                  {c.businessName && <dd className="text-xs text-subtle">{c.name}</dd>}
                </div>
              </div>
              <div className="flex gap-3">
                <Phone className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Call</dt>
                  <dd>
                    <a href={`tel:${o.contactPhone}`} className={buttonVariants({ variant: "outline", size: "sm", className: "mt-1 font-mono" })}>
                      <Phone /> {formatPhone(o.contactPhone)}
                    </a>
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div className="grid gap-1">
                  <dt className="text-xs font-semibold text-subtle">Address</dt>
                  <dd className="whitespace-pre-line">{o.deliveryAddress}</dd>
                  {areaName && <dd className="text-xs text-subtle">Area: {areaName}</dd>}
                  <dd>
                    <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                      Open in Maps <ExternalLink className="size-3" aria-hidden />
                    </a>
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Delivery date</dt>
                  <dd>{formatDate(d.deliveryDate)}</dd>
                </div>
              </div>
              <div className="flex gap-3">
                <Users className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Team</dt>
                  <dd>
                    {can(user.role, "delivery.view") ? (
                      <Link href={vehicle ? `/vehicles/${vehicle.id}` : "/vehicles"} className="font-semibold hover:text-primary hover:underline">
                        {team.name}
                      </Link>
                    ) : (
                      team.name
                    )}
                  </dd>
                  <dd className="text-xs text-subtle">
                    Assigned by {d.assignedByName ?? "—"} · {formatDateTime(d.assignedAt)}
                  </dd>
                </div>
              </div>
              {vehicle && (
                <div className="flex gap-3">
                  <Truck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <div>
                    <dt className="text-xs font-semibold text-subtle">Vehicle</dt>
                    <dd className="font-mono">{vehicle.registrationNo}</dd>
                    {d.dispatchedAt && <dd className="text-xs text-subtle">Left at {formatDateTime(d.dispatchedAt)}</dd>}
                  </div>
                </div>
              )}
              <div className="flex gap-3">
                <ClipboardList className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Monthly package price</dt>
                  <dd className="font-semibold tabular-nums">{formatMoney(packagePrice)}</dd>
                  <dt className="mt-2 text-xs font-semibold text-subtle">Order total ({months} {months === 1 ? "month" : "months"})</dt>
                  <dd className="font-semibold tabular-nums">{formatMoney(orderTotal)}</dd>
                  {completed && (
                    <dd className="text-xs">
                      <Link href={`/orders/${o.id}#payments`} className="text-primary hover:underline">
                        Payments for this order
                      </Link>
                    </dd>
                  )}
                </div>
              </div>
              {o.notes && (
                <div className="flex gap-3">
                  <StickyNote className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <div>
                    <dt className="text-xs font-semibold text-subtle">Order notes</dt>
                    <dd className="whitespace-pre-line">{o.notes}</dd>
                  </div>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>
      </div>

      <PrintPortal>
        <PrintPage>
          {d.status === "cancelled" && <DocStamp label="Cancelled" tone="grey" />}
          {d.status === "failed" && <DocStamp label="Not delivered" />}
          <DocHeader title="Delivery note" number={d.number} status={status.label} lines={[`Order ${o.number}`, `Delivery date ${formatDate(d.deliveryDate)}`]} />
          <DocPanels
            panels={[
              {
                title: "Deliver to",
                lines: [customerLabel, c.businessName ? c.name : null, <span key="a" className="whitespace-pre-line">{o.deliveryAddress}</span>, areaName ? `Area: ${areaName}` : null, `Tel ${formatPhone(o.contactPhone)}`],
              },
              { title: "Delivered by", lines: [team.name, vehicle ? `Vehicle ${vehicle.registrationNo}` : null, completed && d.completedAt ? `Delivered ${formatDateTime(d.completedAt)}` : null] },
            ]}
          />
          <table className="doc-table">
            <thead>
              <tr>
                <th className="idx">#</th>
                <th>Product</th>
                <th className="num">Sent</th>
                <th className="num w-28">Received</th>
                {completed && <th className="num">Short</th>}
              </tr>
            </thead>
            <tbody>
              {items.map(({ item, sku }, i) => {
                const short = roundQty(item.quantity - item.deliveredQuantity);
                return (
                  <tr key={item.id}>
                    <td className="idx">{i + 1}</td>
                    <td>
                      <span className="font-semibold">{item.productName}</span>
                      <span className="sub font-mono">{sku}</span>
                    </td>
                    <td className="num">{formatQty(item.quantity, item.unit)}</td>
                    <td className={completed ? "num font-semibold" : "num box"}>{completed ? formatQty(item.deliveredQuantity, item.unit) : ""}</td>
                    {completed && <td className="num">{short > 0 ? formatQty(short, item.unit) : "—"}</td>}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td>
                  {items.length} product{items.length === 1 ? "" : "s"}
                </td>
                <td className="num">{qtyTotal(items, ({ item }) => item.quantity, ({ item }) => item.unit)}</td>
                <td className="num">{completed ? qtyTotal(items, ({ item }) => item.deliveredQuantity, ({ item }) => item.unit) : ""}</td>
                {completed && <td className="num">{shortTotal > 0 ? qtyTotal(items, ({ item }) => Math.max(0, item.quantity - item.deliveredQuantity), ({ item }) => item.unit) : "—"}</td>}
              </tr>
            </tfoot>
          </table>
          <DocTotals
            rows={[
              { label: "Monthly package price", value: formatMoney(packagePrice) },
              { label: "Months", value: String(months) },
              { label: "Order total", value: formatMoney(orderTotal), tone: partial ? undefined : ("grand" as const) },
              ...(partial ? [{ label: "Delivered value", value: formatMoney(d.deliveredValue), tone: "grand" as const }] : []),
            ]}
          >
            {!completed && <p className="text-[9pt] text-neutral-700">Please check every item and write the quantity received. Note any damaged or missing items before signing.</p>}
          </DocTotals>
          {(o.notes || d.note) && <DocNote label="Notes">{[o.notes, d.note].filter(Boolean).join("\n")}</DocNote>}
          <DocSignatures items={[{ label: "Received by (name & signature)", name: completed ? d.receiverName : null }, { label: "Delivered by", name: team.name }]} />
          <DocFooter message="Thank you for your business." />
        </PrintPage>
      </PrintPortal>
    </>
  );
}

/* ---------------- Monthly plan: months and their payments ---------------- */

function PlanPaymentsCard({ plan, current, canPay, linkPayments }: { plan: MonthlyPlan | null; current: string; canPay: boolean; linkPayments: boolean }) {
  if (!plan) return null;
  return (
    <Card className="animate-in overflow-hidden" id="plan-payments">
      <CardHeader className="pb-3 sm:pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2">
          <CalendarRange className="size-4 text-primary" aria-hidden /> Monthly payments
          <span className="font-mono text-sm font-semibold text-subtle">{plan.number} · {plan.months} months</span>
        </CardTitle>
      </CardHeader>
      <PlanPayments plan={plan} currentMonth={current} canPay={canPay} linkPayments={linkPayments} />
    </Card>
  );
}
