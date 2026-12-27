import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleCheck, Gift, Clock3, MapPin, Pencil, Phone, StickyNote, Store, Truck, Undo2 } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { DocAmountWords, DocFooter, DocHeader, DocNote, DocPanels, DocSignatures, DocStamp, DocTotals } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { orderDeliveries } from "@/lib/data/delivery";
import { sampleLabels } from "@/lib/sample-labels";
import { getOrder } from "@/lib/data/orders";
import { firstParam } from "@/lib/data/search";
import { DELIVERY_STATUS, FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { ASSIGNABLE_STATUSES, CANCELLABLE_STATUSES, EDITABLE_STATUSES, ORDER_STATUS, RESERVING_STATUSES } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";
import { formatQty, qtyTotal, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { unassignDelivery } from "../../deliveries/actions";
import { routeAssignOptions } from "@/lib/data/routes";
import { AssignRouteButton } from "./assign-route-dialog";
import { DocumentPayments } from "@/components/document-payments";
import { MonthlyOrders } from "./monthly-orders";
import { FreePackageForm } from "./free-package";
import { freePackageState } from "@/lib/free-package";
import { confirmOrder } from "../actions";
import { CancelOrderButton, ShareOrderButton } from "./order-actions";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Order" };

type Props = PageProps<"/orders/[id]">;

export default function OrderPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <BackLink href="/orders" />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-32 rounded-xl" />
            <CardSkeleton className="min-h-80" />
          </div>
        }
      >
        <OrderDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function OrderDetail({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("orders.view");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getOrder(id, user);
  if (!data) notFound();
  const { order: o, customer: c, areaName, items, history } = data;
  const manage = can(user.role, "orders.manage");
  const assign = can(user.role, "delivery.manage");
  const status = ORDER_STATUS[o.status];
  const today = todayIso();
  const [deliveries, routes] = await Promise.all([
    orderDeliveries(o.id),
    assign && (ASSIGNABLE_STATUSES.includes(o.status) || o.status === "assigned") ? routeAssignOptions(today) : Promise.resolve([]),
  ]);
  const current = deliveries.find((d) => d.status === "assigned" || d.status === "out_for_delivery");
  const lastFailed = o.status === "failed" ? deliveries.find((d) => d.status === "failed") : undefined;
  const canSeeDeliveries = can(user.role, "delivery.view") || can(user.role, "delivery.update");
  const customerLabel = c.businessName ?? c.name;
  // A confirmed order can be short: what's missing is filled as stock arrives (backorder).
  const toFill = o.status === "confirmed" ? items.filter(({ item }) => item.quantity > item.reservedQuantity + 0.0005) : [];

  const shareText = [
    `Order ${o.number} — ${status.label}`,
    `Customer: ${customerLabel} (${formatPhone(o.contactPhone)})`,
    `Delivery: ${formatDate(o.deliveryDate)}, ${o.deliveryAddress}`,
    "",
    ...items.map(({ item }) => `• ${item.productName} × ${formatQty(item.quantity, item.unit)} = ${formatMoney(item.lineTotal)}`),
    "",
    o.orderDiscount ? `Order discount: −${formatMoney(o.orderDiscount)}` : null,
    `Total: ${formatMoney(o.total)}`,
    "Chathuranga Marketing Service",
  ]
    .filter((l) => l !== null)
    .join("\n");

  return (
    <>
      {firstParam(sp.confirmed) && (
        <Alert variant="success" title={`Order ${o.number} confirmed`}>
          {toFill.length ? "What is in stock is reserved." : "The stock is reserved."}{" "}
          {o.status === "assigned" ? <>It is already on the delivery of {formatDate(o.deliveryDate)} — see <Link href="/deliveries" className="font-semibold underline">Deliveries</Link>.</> : "It goes onto a delivery when its route visit, vehicle and stock are ready (or assign it below)."}{" "}
          Read the order back to the customer, then print or share the confirmation.
        </Alert>
      )}
      {toFill.length > 0 && (
        <Alert variant="warning" title={`Waiting for stock — ${toFill.length} product${toFill.length === 1 ? "" : "s"} still to fill`}>
          {toFill.map(({ item }) => `${item.productName}: ${formatQty(roundQty(item.quantity - item.reservedQuantity), item.unit)}`).join(" · ")}. It is reserved
          automatically when stock arrives (oldest orders first). The order can go to a delivery team once it is fully filled.
        </Alert>
      )}
      {firstParam(sp.saved) && <Alert variant="info" title="Draft saved">Stock isn&apos;t reserved until the order is confirmed.</Alert>}
      {lastFailed && (
        <Alert variant="error" title={`Delivery failed — ${FAILURE_REASONS[lastFailed.failureReason ?? ""] ?? "no reason"}`}>
          {lastFailed.note ? `${lastFailed.note}. ` : ""}
          {lastFailed.teamName} on {formatDate(lastFailed.deliveryDate)}. The stock is still reserved — assign it to a team again or cancel the order.
        </Alert>
      )}
      {o.status === "cancelled" && o.cancelReason && (
        <Alert variant="warning" title="Cancelled">
          {o.cancelReason}
        </Alert>
      )}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-1">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Call-center order</p>
            <h1 className="flex flex-wrap items-center gap-3 font-mono text-2xl font-extrabold tracking-tight">
              {o.number} <Badge variant={status.variant}>{status.label}</Badge>
              {data.sample && (
                <Badge className="font-sans" variant={data.sample.status==="returned"?"muted":"success"}>
                  Sample {data.sample.status==="issued"?"not used yet":sampleLabels[data.sample.status]}
                </Badge>
              )}
            </h1>
            {data.sample && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                {can(user.role,"samples.manage") ? (
                  <Link className="font-semibold text-primary hover:underline" href={"/samples?id="+data.sample.id}>
                    SMP-{data.sample.number}
                  </Link>
                ) : <strong>SMP-{data.sample.number}</strong>}
                <span>{data.sample.packageName}</span>
                <span className="text-subtle">Issued {formatDateTime(data.sample.issuedAt)}</span>
                {data.sample.usedMonth && <a href={"#month-"+data.sample.usedMonth.slice(0,7)} className="font-semibold text-success">
                  Used for {new Date(data.sample.usedMonth+"T00:00:00Z").toLocaleDateString("en-GB",{month:"long",year:"numeric",timeZone:"UTC"})}
                </a>}
              </div>
            )}
            <p className="text-sm text-subtle">
              {toFill.length ? "Confirmed — waiting for stock before it can go to a delivery team" : status.hint} · taken by {o.createdByName ?? "—"} on {formatDateTime(o.createdAt)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {manage && !data.monthlyChild && EDITABLE_STATUSES.includes(o.status) && (
              <Link href={`/orders/${o.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Pencil /> Edit
              </Link>
            )}
            {manage && o.status === "draft" && (
              <ActionButton
                variant="primary"
                action={confirmOrder.bind(null, o.id)}
                confirm={{ title: `Confirm ${o.number}?`, description: "The stock will be reserved for this order.", confirmLabel: "Confirm order" }}
              >
                <CircleCheck /> Confirm
              </ActionButton>
            )}
            {assign && (o.peopleCount===1 || o.status!=="confirmed") && ASSIGNABLE_STATUSES.includes(o.status) && !toFill.length && (
              <AssignRouteButton
                orderId={o.id}
                orderNumber={o.number}
                routes={o.planRouteId?routes.filter(r=>r.id===o.planRouteId).map(r=>({...r,days:r.days.filter(d=>d.date.slice(0,7)===o.deliveryDate.slice(0,7))})):routes}
                defaultRouteId={o.planRouteId??c.routeId}
                preferredDate={o.deliveryDate}
                today={today}
                label={o.status === "failed" ? "Send again" : "Assign to route"}
              />
            )}
            {manage && CANCELLABLE_STATUSES.includes(o.status) && (
              <CancelOrderButton id={o.id} number={o.number} releasesStock={RESERVING_STATUSES.includes(o.status)} />
            )}
            <ShareOrderButton text={shareText} title={`Order ${o.number}`} />
            <PrintButton label="Print" />
          </div>
        </CardContent>
      </Card>

      <MonthlyOrders order={o} user={user}/>
      {data.sample && <FreePackageCard orderId={o.id} manage={can(user.role,"samples.manage")}/>}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid content-start gap-6 lg:col-span-2">
          <Card className="animate-in overflow-hidden">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Product</TH>
                  <TH className="text-right">Qty</TH>
                  {toFill.length > 0 && <TH className="text-right">To fill</TH>}
                  <TH className="text-right">Price</TH>
                  <TH className="text-right">Discount</TH>
                  <TH className="text-right">Total</TH>
                </TR>
              </THead>
              <TBody>
                {items.map(({ item }) => (
                  <TR key={item.id}>
                    <TD>
                      <Link href={`/products/${item.productId}`} className="grid leading-tight hover:text-primary">
                        <span className="font-semibold">{item.productName}</span>
                        <span className="font-mono text-xs text-subtle">{item.sku}</span>
                      </Link>
                    </TD>
                    <TD className="text-right font-semibold tabular-nums">{formatQty(item.quantity, item.unit)}</TD>
                    {toFill.length > 0 && (
                      <TD className="text-right tabular-nums">
                        {item.quantity > item.reservedQuantity + 0.0005 ? (
                          <span className="font-semibold text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]">{formatQty(roundQty(item.quantity - item.reservedQuantity), item.unit)}</span>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </TD>
                    )}
                    <TD className="text-right tabular-nums">{formatMoney(item.unitPrice)}</TD>
                    <TD className={cn("text-right tabular-nums", item.discount ? "text-destructive" : "text-subtle")}>{item.discount ? `−${formatMoney(item.discount)}` : "—"}</TD>
                    <TD className="text-right font-bold tabular-nums">{formatMoney(item.lineTotal)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <dl className="grid gap-2 border-t border-border px-5 py-4 text-sm sm:px-6">
              <div className="flex justify-between">
                <dt className="text-subtle">Months</dt><dd>{o.peopleCount} &times; {formatMoney(o.total/o.peopleCount)}</dd>
              </div><div className="flex justify-between">
                <dt className="text-subtle">Subtotal</dt>
                <dd className="tabular-nums">{formatMoney(o.subtotal)}</dd>
              </div>
              {o.lineDiscountTotal > 0 && (
                <div className="flex justify-between">
                  <dt className="text-subtle">Line discounts</dt>
                  <dd className="text-destructive tabular-nums">−{formatMoney(o.lineDiscountTotal)}</dd>
                </div>
              )}
              {o.orderDiscount > 0 && (
                <div className="flex justify-between">
                  <dt className="text-subtle">Order discount</dt>
                  <dd className="text-destructive tabular-nums">−{formatMoney(o.orderDiscount)}</dd>
                </div>
              )}
              <div className="flex items-baseline justify-between pt-1">
                <dt className="font-semibold">Total</dt>
                <dd className="text-2xl font-extrabold tabular-nums">{formatMoney(o.total)}</dd>
              </div>
              {data.remaining!==undefined && <div className="flex justify-between font-semibold"><dt>Remaining</dt><dd>{formatMoney(data.remaining)}</dd></div>}
            </dl>
          </Card>

          <DocumentPayments kind="order" id={o.id} number={o.number} customerId={o.customerId} user={user} returnable={o.status === "delivered" || o.status === "partially_delivered" || o.status === "closed"} />

          <Card className="animate-in">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock3 className="size-4 text-primary" aria-hidden /> Timeline
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="relative grid gap-5 border-l-2 border-border pl-6">
                {history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute top-1 -left-[31px] size-3.5 rounded-full border-2 border-background bg-primary" aria-hidden />
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      <Badge variant={ORDER_STATUS[h.toStatus].variant}>{ORDER_STATUS[h.toStatus].label}</Badge>
                      {h.fromStatus === h.toStatus ? "Updated" : h.fromStatus ? `from ${ORDER_STATUS[h.fromStatus].label}` : "Created"}
                    </p>
                    <p className="text-xs text-subtle">
                      {h.byName ?? "—"} · {formatDateTime(h.createdAt)}
                    </p>
                    {h.note && <p className="mt-1 text-sm">{h.note}</p>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
        <Card className="animate-in">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Truck className="size-4 text-primary" aria-hidden /> Delivery team
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {deliveries.length === 0 ? (
              <p className="text-sm text-subtle">
                {o.status === "confirmed" ? (toFill.length ? "Waiting for stock — it can be given to a team once everything is reserved." : "Waiting to be given to a delivery team.") : o.status === "draft" ? "Confirm the order before assigning a team." : "Not sent with a team."}
              </p>
            ) : (
              <ol className="grid gap-3">
                {deliveries.map((d) => (
                  <li key={d.id} className={d === current ? "surface-muted rounded-lg p-3" : "px-3"}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {canSeeDeliveries ? (
                        <Link href={`/deliveries/${d.id}`} className="font-mono text-sm font-semibold hover:text-primary">
                          {d.number}
                        </Link>
                      ) : (
                        <span className="font-mono text-sm font-semibold">{d.number}</span>
                      )}
                      <Badge variant={DELIVERY_STATUS[d.status].variant}>{DELIVERY_STATUS[d.status].label}</Badge>
                    </div>
                    <p className="text-sm">
                      {d.teamName}
                      {d.registrationNo ? ` · ${d.registrationNo}` : ""} · {formatDate(d.deliveryDate)}
                    </p>
                    {d.receiverName && <p className="text-xs text-subtle">Received by {d.receiverName} · {formatMoney(d.deliveredValue)}</p>}
                    {d.status === "failed" && d.failureReason && <p className="text-xs text-destructive">{FAILURE_REASONS[d.failureReason] ?? d.failureReason}</p>}
                  </li>
                ))}
              </ol>
            )}
            {current?.onVehicle && <p className="text-xs text-subtle">The goods are loaded on the vehicle.</p>}
            {assign && current?.status === "assigned" && !current.onVehicle && (
              <div className="flex flex-wrap gap-2">
                <AssignRouteButton
                  orderId={o.id}
                  orderNumber={o.number}
                  routes={o.planRouteId?routes.filter(r=>r.id===o.planRouteId).map(r=>({...r,days:r.days.filter(d=>d.date.slice(0,7)===o.deliveryDate.slice(0,7))})):routes}
                  defaultRouteId={o.planRouteId??c.routeId}
                  preferredDate={current.deliveryDate}
                  today={today}
                  label="Change route"
                  variant="outline"
                />
                <ActionButton
                  action={unassignDelivery.bind(null, current.id)}
                  confirm={{ title: `Take ${o.number} back from ${current.teamName}?`, description: "The order goes back to Confirmed with its stock still reserved.", confirmLabel: "Take back" }}
                >
                  <Undo2 /> Take back
                </ActionButton>
              </div>
            )}
          </CardContent>
        </Card>
        <Card className="animate-in content-start">
          <CardHeader>
            <CardTitle>Delivery</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 text-sm">
              <div className="flex gap-3">
                <Store className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Customer</dt>
                  <dd>
                    <Link href={`/customers/${c.id}`} className="font-semibold hover:text-primary hover:underline">
                      {customerLabel}
                    </Link>
                    {c.businessName && <span className="block text-xs text-subtle">{c.name}</span>}
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <Phone className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Contact</dt>
                  <dd>
                    <a href={`tel:${o.contactPhone}`} className="font-mono text-primary hover:underline">
                      {formatPhone(o.contactPhone)}
                    </a>
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Deliver on {formatDate(o.deliveryDate)}</dt>
                  <dd>
                    {o.deliveryAddress}
                    {areaName && <span className="block text-xs text-subtle">Area: {areaName}</span>}
                  </dd>
                </div>
              </div>
              {o.notes && (
                <div className="flex gap-3">
                  <StickyNote className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <div>
                    <dt className="text-xs font-semibold text-subtle">Notes</dt>
                    <dd className="whitespace-pre-line">{o.notes}</dd>
                  </div>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>
        </div>
      </div>

      <PrintPortal>
        <PrintPage>
          {o.status === "cancelled" && <DocStamp label="Cancelled" />}
          {o.status === "draft" && <DocStamp label="Draft" tone="grey" />}
          <DocHeader title="Order confirmation" number={o.number} status={status.label} lines={[`Ordered ${formatDateTime(o.createdAt)}`]} />
          <DocPanels
            panels={[
              { title: "Customer", lines: [customerLabel, c.businessName ? c.name : null, `Customer ${c.code}`, formatPhone(o.contactPhone)] },
              { title: "Deliver to", lines: [<span key="d">Delivery on {formatDate(o.deliveryDate)}</span>, <span key="a" className="whitespace-pre-line">{o.deliveryAddress}</span>, areaName ? `Area: ${areaName}` : null] },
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
              {items.map(({ item }, i) => (
                <tr key={item.id}>
                  <td className="idx">{i + 1}</td>
                  <td>
                    <span className="font-semibold">{item.productName}</span>
                    <span className="sub font-mono">{item.sku}</span>
                  </td>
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
                  {items.length} product{items.length === 1 ? "" : "s"}
                </td>
                <td className="num">{qtyTotal(items, ({ item }) => item.quantity, ({ item }) => item.unit)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
          <DocTotals
            rows={[
              { label: "Months", value: String(o.peopleCount) },
              { label: "Subtotal", value: formatMoney(o.subtotal) },
              ...(o.lineDiscountTotal > 0 ? [{ label: "Item discounts", value: `−${formatMoney(o.lineDiscountTotal)}` }] : []),
              ...(o.orderDiscount > 0 ? [{ label: "Order discount", value: `−${formatMoney(o.orderDiscount)}` }] : []),
              { label: "Order total", value: formatMoney(o.total), tone: "grand" as const },
            ]}
          >
            <DocAmountWords amount={o.total} />
          </DocTotals>
          {o.notes && <DocNote label="Order notes">{o.notes}</DocNote>}
          <DocSignatures items={[{ label: "Order taken by", name: o.createdByName }, { label: "Customer", name: customerLabel }]} />
          <DocFooter message="Thank you for your order." />
        </PrintPage>
      </PrintPortal>
    </>
  );
}

/* ---------------- Free package at the end of the plan ---------------- */

async function FreePackageCard({ orderId, manage }: { orderId: string; manage: boolean }) {
  const state = await freePackageState(orderId);
  if (!state) return null;
  const { sample } = state;
  return (
    <Card id="free-package" className="animate-in">
      <CardHeader className="pb-3 sm:pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2">
          <Gift className="size-4 text-primary" aria-hidden /> Free package
          <Badge variant={state.stage === "done" ? "success" : state.stage === "ready" ? "default" : "muted"}>
            {state.stage === "done" ? "Given" : state.stage === "ready" ? "Available now" : "Not yet"}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p className="text-subtle">
          Sample SMP-{sample.number} / {sample.packageName} · {sample.status === "issued" ? "not used yet" : sampleLabels[sample.status].toLowerCase()}
        </p>
        {state.stage === "waiting" && (
          <div className="grid gap-1">
            <span>Available when the outstanding is zero.</span>
            <span className="flex flex-wrap gap-x-4 gap-y-1">
              <span>Outstanding <strong className={state.outstanding > 0 ? "text-destructive" : undefined}>{formatMoney(state.outstanding)}</strong></span>
              {state.pending > 0 && <span>Unverified payments <strong>{formatMoney(state.pending)}</strong></span>}
            </span>
          </div>
        )}
        {state.stage === "done" && (
          state.freeOrder ? (
            <p>
              Sent as <Link className="font-semibold text-primary" href={"/orders/" + state.freeOrder.id}>{state.freeOrder.number}</Link>
              {state.freeOrder.packageName ? ` · ${state.freeOrder.packageName}` : ""} · {state.freeOrder.total > 0 ? `customer pays ${formatMoney(state.freeOrder.total)}` : "no charge"} · {ORDER_STATUS[state.freeOrder.status].label}
            </p>
          ) : <p>The customer kept SMP-{sample.number} as the free package.</p>
        )}
        {state.stage === "ready" && (manage
          ? <FreePackageForm orderId={orderId} sample={sample} sampleValue={state.sampleValue} packages={state.packages} />
          : <p>Ask someone who manages samples to give the free package.</p>)}
      </CardContent>
    </Card>
  );
}
