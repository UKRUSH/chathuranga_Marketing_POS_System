import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleCheck, Clock3, MapPin, Pencil, Phone, StickyNote, Store, Truck, Undo2 } from "lucide-react";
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
import { orderDeliveries, teamOptions } from "@/lib/data/delivery";
import { getOrder } from "@/lib/data/orders";
import { firstParam } from "@/lib/data/search";
import { DELIVERY_STATUS, FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { ASSIGNABLE_STATUSES, CANCELLABLE_STATUSES, EDITABLE_STATUSES, ORDER_STATUS, RESERVING_STATUSES } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";
import { formatQty, qtyTotal } from "@/lib/products";
import { cn } from "@/lib/utils";
import { unassignDelivery } from "../../deliveries/actions";
import { AssignDialogButton } from "../../deliveries/assign-dialog";
import { DocumentPayments } from "@/components/document-payments";
import { confirmOrder } from "../actions";
import { CancelOrderButton, ShareOrderButton } from "./order-actions";

export const metadata: Metadata = { title: "Order" };

type Props = PageProps<"/orders/[id]">;

export default function OrderPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/orders" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Orders
      </Link>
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
  const [deliveries, teams] = await Promise.all([
    orderDeliveries(o.id),
    assign && (ASSIGNABLE_STATUSES.includes(o.status) || o.status === "assigned") ? teamOptions() : Promise.resolve([]),
  ]);
  const current = deliveries.find((d) => d.status === "assigned" || d.status === "out_for_delivery");
  const lastFailed = o.status === "failed" ? deliveries.find((d) => d.status === "failed") : undefined;
  const canSeeDeliveries = can(user.role, "delivery.view") || can(user.role, "delivery.update");
  const customerLabel = c.businessName ?? c.name;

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
          The stock is reserved. Read the order back to the customer, then print or share the confirmation.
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
            </h1>
            <p className="text-sm text-subtle">
              {status.hint} · taken by {o.createdByName ?? "—"} on {formatDateTime(o.createdAt)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {manage && EDITABLE_STATUSES.includes(o.status) && (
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
            {assign && ASSIGNABLE_STATUSES.includes(o.status) && (
              <AssignDialogButton
                orderId={o.id}
                orderNumber={o.number}
                areaId={o.areaId}
                teams={teams}
                defaultDate={o.deliveryDate}
                minDate={today}
                label={o.status === "failed" ? "Send again" : "Assign to team"}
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

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid content-start gap-6 lg:col-span-2">
          <Card className="animate-in overflow-hidden">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Product</TH>
                  <TH className="text-right">Qty</TH>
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
                    <TD className="text-right tabular-nums">{formatMoney(item.unitPrice)}</TD>
                    <TD className={cn("text-right tabular-nums", item.discount ? "text-destructive" : "text-subtle")}>{item.discount ? `−${formatMoney(item.discount)}` : "—"}</TD>
                    <TD className="text-right font-bold tabular-nums">{formatMoney(item.lineTotal)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <dl className="grid gap-2 border-t border-border px-5 py-4 text-sm sm:px-6">
              <div className="flex justify-between">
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
                {o.status === "confirmed" ? "Waiting to be given to a delivery team." : o.status === "draft" ? "Confirm the order before assigning a team." : "Not sent with a team."}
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
                <AssignDialogButton
                  orderId={o.id}
                  orderNumber={o.number}
                  areaId={o.areaId}
                  teams={teams}
                  currentTeamId={current.teamId}
                  defaultDate={current.deliveryDate}
                  minDate={today}
                  label="Change team"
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
