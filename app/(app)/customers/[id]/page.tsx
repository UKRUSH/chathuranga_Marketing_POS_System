import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ClipboardList, CreditCard, MapPin, Pencil, Phone, Plus, Power, PowerOff, StickyNote, Store, Wallet } from "lucide-react";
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
import { authorize, requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getCustomer } from "@/lib/data/customers";
import { listOrders, ORDER_PAGE_SIZE } from "@/lib/data/orders";
import { listSales } from "@/lib/data/pos";
import { customerPlans } from "@/lib/data/installments";
import { customerAccount } from "@/lib/data/payments";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { PLAN_STATE } from "@/lib/installment-labels";
import { CUSTOMER_TYPES } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";
import { setCustomerActive } from "../actions";
import { OrderTable } from "../../orders/order-table";

export const metadata: Metadata = { title: "Customer" };

type Props = PageProps<"/customers/[id]">;

export default function CustomerPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/customers" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Customers
      </Link>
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
  const data = await getCustomer(id);
  if (!data) notFound();
  const { customer: c, areaName, stats } = data;
  const manage = can(user.role, "customers.manage");
  const canOrder = can(user.role, "orders.create") && c.isActive;

  const tiles = [
    { label: "Orders", value: String(stats.orders), icon: ClipboardList },
    { label: "Open order value", value: formatMoney(stats.openValue), icon: Wallet },
    { label: "Delivered value", value: formatMoney(stats.lifetimeValue), icon: Store },
    { label: "Credit limit", value: c.creditLimit > 0 ? formatMoney(c.creditLimit) : "Cash only", icon: CreditCard },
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
                <Badge variant={c.type === "wholesale" ? "default" : "muted"}>{CUSTOMER_TYPES[c.type]}</Badge>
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

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map(({ label, value, icon: Icon }) => (
          <Card key={label} className="animate-in">
            <CardContent className="flex items-center gap-3 p-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="grid min-w-0 leading-tight">
                <span className="truncate text-lg font-extrabold tabular-nums">{value}</span>
                <span className="text-xs text-subtle">{label}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="animate-in content-start">
          <CardHeader>
            <CardTitle>Contact & delivery</CardTitle>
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
              <Row icon={MapPin} label="Address & area">
                {c.address ?? "—"}
                {areaName && <span className="block text-xs text-subtle">Area: {areaName}</span>}
              </Row>
              {c.notes && (
                <Row icon={StickyNote} label="Notes">
                  <span className="whitespace-pre-line">{c.notes}</span>
                </Row>
              )}
              <Row icon={ClipboardList} label="Customer since">
                {formatDate(c.createdAt)}
                {stats.firstOrderAt ? ` · first order ${formatDate(stats.firstOrderAt)}` : ""}
              </Row>
            </dl>
          </CardContent>
        </Card>

        <div className="grid content-start gap-6 lg:col-span-2">
          <Suspense fallback={<TableSkeleton rows={4} />}>
            <CustomerOrders customerId={c.id} page={parsePage(sp.page)} canSeeOrders={can(user.role, "orders.view")} />
          </Suspense>
          {can(user.role, "sales.view") && (
            <Suspense fallback={<TableSkeleton rows={3} />}>
              <CustomerSales customerId={c.id} />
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
  const { rows, total } = await listOrders({ customerId, page }, user);
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>Order history</CardTitle>
        <CardDescription>Newest first, including cancelled orders.</CardDescription>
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

async function CustomerSales({ customerId }: { customerId: string }) {
  const user = await requireUser();
  const { rows, completed, value } = await listSales({ customerId, page: 1, pageSize: 8 }, user);
  if (!rows.length) return null;
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>POS invoices</CardTitle>
        <CardDescription>
          {completed} invoice{completed === 1 ? "" : "s"} · {formatMoney(value)} bought from the vehicles
        </CardDescription>
      </CardHeader>
      <ul className="divide-y divide-border border-t border-border">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/sales/${r.id}`} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-canvas/80 sm:px-6">
              <span className="grid leading-tight">
                <span className="font-mono font-semibold">{r.number}</span>
                <span className="text-xs text-subtle">
                  {formatDate(r.createdAt)} · {r.sellerName} · {r.paymentMethod === "cash" ? "cash" : "credit"}
                </span>
              </span>
              <span className={r.status === "voided" ? "text-subtle line-through tabular-nums" : "font-semibold tabular-nums"}>{formatMoney(r.total)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function AccountCard({ customerId, canRecord }: { customerId: string; canRecord: boolean }) {
  const [account, plans] = await Promise.all([customerAccount(customerId), customerPlans(customerId, todayIso())]);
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
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div className="surface-muted grid rounded-lg px-3 py-2">
            <dt className="text-[11px] text-subtle">{account.balance < -0.005 ? "In credit" : "Owes"}</dt>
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
