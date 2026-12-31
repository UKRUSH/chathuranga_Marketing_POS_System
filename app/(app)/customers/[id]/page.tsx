import { customerPackageStates } from "@/lib/sample-rewards";
import { PackageHistory } from "../free-packages";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleCheck, ClipboardList, CreditCard, PackageCheck, Hash, IdCard, MapPin, Pencil, Phone, Plus, Power, PowerOff, Route as RouteIcon, StickyNote, Store, UserRound, Wallet } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { CardSkeleton, Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { customerDeliveryBills, customerProducts, customerTotals, getCustomer } from "@/lib/data/customers";
import { customerRoute } from "@/lib/data/routes";
import { listOrders, ORDER_PAGE_SIZE } from "@/lib/data/orders";
import { customerPlans } from "@/lib/data/installments";
import { customerAccount } from "@/lib/data/payments";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { PLAN_STATE } from "@/lib/installment-labels";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { describeVisit } from "@/lib/route-labels";
import { setCustomerActive } from "../actions";
import { OrderTable } from "../../orders/order-table";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Customer" };

type Props = PageProps<"/customers/[id]">;

export default function CustomerPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <BackLink href="/customers" />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-32 rounded-xl" />
            <CardSkeleton />
          </div>
        }
      >
        <Customer params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function Row({ icon: Icon, label, children }: { icon: typeof Phone; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="surface-muted flex size-9 shrink-0 items-center justify-center rounded-xl text-primary">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="grid min-w-0 gap-0.5">
        <dt className="text-xs font-semibold text-subtle">{label}</dt>
        <dd className="text-sm font-medium break-words">{children}</dd>
      </div>
    </div>
  );
}

async function Customer({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("customers.view");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const [data, route] = await Promise.all([getCustomer(id), customerRoute(id, todayIso())]);
  if (!data) notFound();
  const { customer: c, areaName, createdByName, stats } = data;
  const manageRoutes = can(user.role, "routes.manage");
  const manage = can(user.role, "customers.manage");
  const canOrder = can(user.role, "orders.create") && c.isActive;

  // Money figures only for roles that see or collect payments.
  const money = can(user.role, "payments.view") || can(user.role, "payments.collect");
  const [packages] = await customerPackageStates([c.id]);
  const totals = money ? await customerTotals(c.id) : null;
  const remaining = totals ? Math.round((totals.billed - totals.paid) * 100) / 100 : 0;
  const tiles: { label: string; value: string; icon: typeof Phone; tone?: "bad" | "good" }[] = [
    { label: "Orders", value: String(stats.orders), icon: ClipboardList },
    { label: `Completed orders (of ${stats.orders})`, value: String(stats.delivered), icon: CircleCheck, tone: stats.delivered ? ("good" as const) : undefined },
    ...(totals
      ? [
          // Billed − paid = remaining, so the three always add up.
          { label: "Total billed", value: formatMoney(totals.billed), icon: Store },
          { label: "Paid", value: formatMoney(totals.paid), icon: Wallet, tone: "good" as const },
          { label: remaining < -0.005 ? "In credit" : "Remaining to pay", value: formatMoney(Math.abs(remaining)), icon: CreditCard, tone: remaining > 0.005 ? ("bad" as const) : undefined },
        ]
      : [
          { label: "Delivered value", value: formatMoney(stats.lifetimeValue), icon: Store },
          { label: "Open order value", value: formatMoney(stats.openValue), icon: Wallet },
        ]),
  ];

  return (
    <>
      {firstParam(sp.created) && <Alert variant="success" title="Customer saved">{c.businessName ?? c.name} was added as {c.code}.</Alert>}
      {firstParam(sp.updated) && <Alert variant="success">Changes saved.</Alert>}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar name={c.businessName ?? c.name} className="size-16 text-lg" />
            <div className="grid gap-1">
              <h1 className="text-2xl font-extrabold tracking-tight">{c.businessName ?? c.name}</h1>
              <div className="flex flex-wrap items-center gap-2 text-sm text-subtle">
                {c.businessName && <span>{c.name}</span>}
                <span className="font-mono text-xs">{c.code}</span>
                {!c.isActive && <Badge variant="destructive">Inactive</Badge>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canOrder && (
              <Link href={`/orders/new?customer=${c.id}`} className={buttonVariants({ size: "sm" })}>
                <Plus /> New order
              </Link>
            )}
            {manage && (
              <Link href={`/customers/${c.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Pencil /> Edit
              </Link>
            )}
            {manage &&
              (c.isActive ? (
                <ActionButton
                  variant="destructive-outline"
                  action={setCustomerActive.bind(null, c.id, false)}
                  confirm={{ title: `Deactivate ${c.businessName ?? c.name}?`, description: "They can't be chosen for new orders. Their order history is kept.", confirmLabel: "Deactivate", destructive: true }}
                >
                  <PowerOff /> Deactivate
                </ActionButton>
              ) : (
                <ActionButton action={setCustomerActive.bind(null, c.id, true)}>
                  <Power /> Reactivate
                </ActionButton>
              ))}
          </div>
        </CardContent>
      </Card>

      <PackageHistory state={packages} manage={can(user.role,"samples.manage")}/>

      <div className={cn("grid grid-cols-2 gap-4", tiles.length > 4 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
        {tiles.map(({ label, value, icon: Icon, tone }) => (
          <Card key={label} className="animate-in">
            <CardContent className="flex items-center gap-3 p-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="grid min-w-0 leading-tight">
                <span className={cn("truncate text-lg font-extrabold tabular-nums", tone === "bad" && "text-destructive", tone === "good" && "text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]")}>{value}</span>
                <span className="text-xs text-subtle">{label}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="animate-in content-start">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRound className="size-4 text-primary" aria-hidden /> Profile
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-5">
              <Row icon={Phone} label="Phone">
                <a href={`tel:${c.phone}`} className="text-primary hover:underline">
                  {formatPhone(c.phone)}
                </a>
                {c.phone2 && (
                  <>
                    {" · "}
                    <a href={`tel:${c.phone2}`} className="text-primary hover:underline">
                      {formatPhone(c.phone2)}
                    </a>
                  </>
                )}
              </Row>
              <Row icon={IdCard} label="National ID (NIC)">
                {c.nic ? <span className="font-mono">{c.nic}</span> : <span className="text-subtle">Not recorded</span>}
              </Row>
              <Row icon={MapPin} label="Address & area">
                {c.address ?? "—"}
                {areaName && <span className="block text-xs text-subtle">Area: {areaName}</span>}
              </Row>
              <Row icon={RouteIcon} label="Sales route">
                {route ? (
                  <>
                    <Link href={`/routes/${route.id}`} className="text-primary hover:underline">
                      {route.code} · {route.name}
                    </Link>
                    <span className="block text-xs text-subtle">
                      {route.stop ? `Stop ${route.stop} of ${route.stops}` : `${route.stops} stops`} · {route.nextVisit ? `next visit ${describeVisit(route.nextVisit, todayIso())}` : "no visit planned"}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-subtle">Not on a route</span>
                    {manageRoutes && manage && (
                      <Link href={`/customers/${c.id}/edit#routeId`} className="block text-xs text-primary hover:underline">
                        Put on a route
                      </Link>
                    )}
                  </>
                )}
              </Row>
              {c.notes && (
                <Row icon={StickyNote} label="Notes">
                  <span className="whitespace-pre-line">{c.notes}</span>
                </Row>
              )}
              <Row icon={ClipboardList} label="Customer since">
                {formatDate(c.createdAt)}
                {stats.firstOrderAt ? ` · first order ${formatDate(stats.firstOrderAt)}` : ""}
                {createdByName && <span className="block text-xs text-subtle">Added by {createdByName}</span>}
              </Row>
              <Row icon={Hash} label="Customer code">
                <span className="font-mono">{c.code}</span>
                <span className="block text-xs text-subtle">
                  {stats.orders} order{stats.orders === 1 ? "" : "s"} · {stats.open} open · {stats.delivered} delivered · last change {formatDate(c.updatedAt)}
                </span>
              </Row>
            </dl>
          </CardContent>
        </Card>

        <div className="grid content-start gap-6 lg:col-span-2">
          <Suspense fallback={<TableSkeleton rows={4} />}>
            <CustomerOrders customerId={c.id} page={parsePage(sp.page)} canSeeOrders={can(user.role, "orders.view")} />
          </Suspense>
          {can(user.role, "orders.view") && (
            <Suspense fallback={<TableSkeleton rows={4} />}>
              <CustomerProducts customerId={c.id} />
            </Suspense>
          )}
          {(can(user.role, "delivery.view") || can(user.role, "payments.view") || can(user.role, "orders.view")) && (
            <Suspense fallback={<TableSkeleton rows={3} />}>
              <DeliveryBills customerId={c.id} showMoney={can(user.role, "payments.view") || can(user.role, "payments.collect")} />
            </Suspense>
          )}
          {(can(user.role, "payments.view") || can(user.role, "payments.collect")) && (
            <Suspense fallback={<CardSkeleton />}>
              <AccountCard customerId={c.id} canRecord={can(user.role, "payments.manage") || can(user.role, "payments.collect")} />
            </Suspense>
          )}
        </div>
      </div>
    </>
  );
}

async function CustomerOrders({ customerId, page, canSeeOrders }: { customerId: string; page: number; canSeeOrders: boolean }) {
  if (!canSeeOrders) return null;
  const { user } = await authorize("orders.view");
  const { rows, total } = await listOrders({ customerId, page, mainOnly:true }, user);
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>Order history</CardTitle>
        <CardDescription>Main orders only. Open a monthly order to see its sub-orders and delivery dates.</CardDescription>
      </CardHeader>
      {rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title="No orders yet" />
      ) : (
        <OrderTable rows={rows} showCustomer={false} />
      )}
      {total > ORDER_PAGE_SIZE && (
        <Pagination page={page} pageSize={ORDER_PAGE_SIZE} total={total} hrefFor={(p) => (p > 1 ? `/customers/${customerId}?page=${p}` : `/customers/${customerId}`)} />
      )}
    </Card>
  );
}

/** All products the customer received, with how many completed orders each came in. */
async function CustomerProducts({ customerId }: { customerId: string }) {
  const { rows, orders } = await customerProducts(customerId);
  const items = rows.length;
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle className="flex items-center gap-2">
          <PackageCheck className="size-4 text-primary" aria-hidden /> Products bought · completed orders
        </CardTitle>
        <CardDescription>
          Every product delivered to this customer (monthly deliveries included): in how many completed orders it came and how much in total.
        </CardDescription>
      </CardHeader>
      {items === 0 ? (
        <EmptyState icon={PackageCheck} title="No completed orders yet" />
      ) : (
        <Table aria-label="Products bought">
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Product</TH>
              <TH className="text-right">Completed orders</TH>
              <TH className="text-right">Quantity</TH>
              <TH className="text-right">Last delivered</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.productId + r.unit}>
                <TD>
                  <span className="font-semibold">{r.name}</span>
                  {r.sku && <span className="block font-mono text-xs text-subtle">{r.sku}</span>}
                </TD>
                <TD className="text-right font-bold tabular-nums">{r.orders}</TD>
                <TD className="text-right tabular-nums">{formatQty(r.quantity, r.unit)}</TD>
                <TD className="text-right whitespace-nowrap">{r.lastAt ? formatDate(r.lastAt) : "—"}</TD>
              </TR>
            ))}
          </TBody>
          <tfoot>
            <tr className="border-t-2 border-border bg-(--surface-muted-bg) font-bold">
              <td className="px-4 py-3 first:pl-6">All products · {items} product{items === 1 ? "" : "s"}</td>
              <td className="px-4 py-3 text-right tabular-nums">{orders} completed order{orders === 1 ? "" : "s"}</td>
              <td className="px-4 py-3 last:pr-6" colSpan={2} />
            </tr>
          </tfoot>
        </Table>
      )}
    </Card>
  );
}

async function DeliveryBills({ customerId, showMoney }: { customerId: string; showMoney: boolean }) {
  const bills = await customerDeliveryBills(customerId, 10);
  if (!bills.length) return null;
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>Delivery bills</CardTitle>
        <CardDescription>What was handed over, what was paid then and what remained. Open one to print it again.</CardDescription>
      </CardHeader>
      <ul className="divide-y divide-border border-t border-border">
        {bills.map((b) => {
          const remaining = Math.max(0, Math.round((b.total - b.paid) * 100) / 100);
          return (
            <li key={b.id}>
              <Link href={`/deliveries/${b.id}/bill`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 text-sm hover:bg-canvas/80 sm:px-6">
                <span className="grid min-w-0 leading-tight">
                  <span className="font-mono font-semibold">{b.number}</span>
                  <span className="truncate text-xs text-subtle">
                    {formatDate(b.completedAt)} · {b.orderNumber}
                    {b.vehicle ? ` · ${b.vehicle}` : ""}
                  </span>
                </span>
                {showMoney ? (
                  <span className="grid justify-items-end leading-tight tabular-nums">
                    <span className="font-semibold">{formatMoney(b.total)}</span>
                    <span className="text-xs text-subtle">
                      paid {formatMoney(b.paid)} · <span className={remaining > 0.005 ? "font-semibold text-destructive" : ""}>left {formatMoney(remaining)}</span>
                    </span>
                  </span>
                ) : (
                  <span className="text-xs text-primary">Bill</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

async function AccountCard({ customerId, canRecord }: { customerId: string; canRecord: boolean }) {
  const [account, plans, totals] = await Promise.all([customerAccount(customerId), customerPlans(customerId, todayIso()), customerTotals(customerId)]);
  if (!account) return null;
  const owes = account.balance > 0.005;
  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2">
            <Wallet className="size-4 text-primary" aria-hidden /> Account
          </CardTitle>
          <CardDescription>
            {account.openDocuments.length
              ? `${account.openDocuments.length} unpaid document${account.openDocuments.length === 1 ? "" : "s"}, oldest from ${formatDate(account.oldestDueSince)}`
              : "Nothing unpaid."}
            {account.lastPayment ? ` Last payment ${formatMoney(account.lastPayment.amount)} on ${formatDate(account.lastPayment.receivedAt)}.` : ""}
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRecord && (
            <Link href={`/payments/new?customer=${customerId}`} className={buttonVariants({ size: "sm" })}>
              <Plus /> Record payment
            </Link>
          )}
          <Link href={`/customers/${customerId}/statement`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Statement
          </Link>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3">
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          <div className="surface-muted grid rounded-lg px-3 py-2">
            <dt className="text-[11px] text-subtle">Billed to date</dt>
            <dd className="font-semibold tabular-nums">{formatMoney(totals.billed)}</dd>
          </div>
          <div className="surface-muted grid rounded-lg px-3 py-2">
            <dt className="text-[11px] text-subtle">Paid to date</dt>
            <dd className="font-semibold tabular-nums">{formatMoney(totals.paid)}</dd>
          </div>
          <div className="surface-muted grid rounded-lg px-3 py-2">
            <dt className="text-[11px] text-subtle">{account.balance < -0.005 ? "In credit" : "Remaining (owes)"}</dt>
            <dd className={owes ? "text-lg font-extrabold text-destructive tabular-nums" : "text-lg font-extrabold tabular-nums"}>{formatMoney(Math.abs(account.balance))}</dd>
          </div>
          <div className="surface-muted grid rounded-lg px-3 py-2">
            <dt className="text-[11px] text-subtle">Credit limit</dt>
            <dd className="font-semibold tabular-nums">{account.creditLimit > 0 ? formatMoney(account.creditLimit) : "Cash only"}</dd>
          </div>
          <div className="surface-muted grid rounded-lg px-3 py-2">
            <dt className="text-[11px] text-subtle">Credit available</dt>
            <dd className="font-semibold tabular-nums">{formatMoney(account.available)}</dd>
          </div>
          <div className="surface-muted grid rounded-lg px-3 py-2">
            <dt className="text-[11px] text-subtle">Awaiting verification</dt>
            <dd className="font-semibold tabular-nums">{account.pending ? formatMoney(account.pending) : "—"}</dd>
          </div>
        </dl>
        {account.openDocuments.length > 0 && (
          <ul className="grid gap-1 text-sm">
            {account.openDocuments.slice(0, 6).map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3">
                <Link href={d.kind === "sale" ? `/sales/${d.id}` : `/orders/${d.id}`} className="font-mono text-primary hover:underline">
                  {d.number}
                </Link>
                <span className="text-xs text-subtle">{formatDate(d.date)}</span>
                <span className="ml-auto font-semibold tabular-nums">{formatMoney(d.due)} due</span>
              </li>
            ))}
          </ul>
        )}
        {plans.length > 0 && (
          <div className="grid gap-1.5 border-t border-border pt-3">
            <span className="text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">Installment plans</span>
            <ul className="grid gap-1.5 text-sm">
              {plans.map(({ plan, progress: pr, documentNumber, documentHref }) => (
                <li key={plan.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <Link href={`${documentHref}#installments`} className="font-mono text-primary hover:underline">
                    {plan.number}
                  </Link>
                  <span className="text-xs text-subtle">
                    {documentNumber} · {pr.paidCount} of {pr.count} paid
                  </span>
                  <Badge variant={PLAN_STATE[pr.state].variant}>{PLAN_STATE[pr.state].label}</Badge>
                  <span className="ml-auto text-right text-xs leading-tight">
                    <span className="block font-semibold tabular-nums">{formatMoney(pr.remaining)} left</span>
                    <span className={pr.overdueCount ? "text-destructive" : "text-subtle"}>
                      {pr.overdueCount ? `${formatMoney(pr.overdueAmount)} overdue` : pr.next ? `next ${formatMoney(pr.next.left)} on ${formatDate(pr.next.dueDate)}` : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
