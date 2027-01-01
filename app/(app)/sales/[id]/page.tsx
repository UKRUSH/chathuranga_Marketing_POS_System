import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Printer, ShieldCheck, Store, Truck, UserRound, Wallet } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { getMyTeam } from "@/lib/data/delivery";
import { getSale } from "@/lib/data/pos";
import { formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { DocumentPayments } from "@/components/document-payments";
import { VoidButton } from "./void-button";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Sale" };

type Props = PageProps<"/sales/[id]">;

export default function SalePage({ params }: Props) {
  return (
    <div className="grid gap-6">
      <BackLink href="/payments" />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-32 rounded-xl" />
            <CardSkeleton className="min-h-64" />
          </div>
        }
      >
        <Sale params={params} />
      </Suspense>
    </div>
  );
}

async function Sale({ params }: Pick<Props, "params">) {
  const user = await requireUser();
  if (!can(user.role, "sales.view")) return <AccessDenied />;
  const { id } = await params;
  const data = await getSale(id, user);
  if (!data) notFound();
  const { sale: s, items, approval, teamName, registrationNo } = data;
  const voided = s.status === "voided";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(s.createdAt) === todayIso();
  const mine = await getMyTeam(user);
  const counter = !s.vehicleId;
  const admin = can(user.role, "users.manage");
  const ownTeam = !!s.teamId && mine?.teamId === s.teamId;
  const selfApprove = can(user.role, "discounts.authorize") && (admin || (ownTeam && mine?.role === "leader"));
  const canVoid =
    !voided &&
    today &&
    (counter
      ? admin || (can(user.role, "counter.sell") && s.sellerId === user.id)
      : (can(user.role, "pos.use") || selfApprove) && (s.sellerId === user.id || ownTeam || admin));
  const showCost = canSeeCost(user.role);

  return (
    <>
      {voided && (
        <Alert variant="error" title="Voided">
          {s.voidReason} — by {s.voidedByName}, approved by {s.voidApprovedByName}, {formatDateTime(s.voidedAt)}. {counter ? "The goods went back to the warehouse." : "The goods went back on the vehicle."}
        </Alert>
      )}
      <Card className="animate-in">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-1">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Invoice</p>
            <h1 className="flex flex-wrap items-center gap-3 font-mono text-2xl font-extrabold tracking-tight">
              {s.number} {voided ? <Badge variant="destructive">Voided</Badge> : <Badge variant="success">Completed</Badge>}
            </h1>
            <p className="text-sm text-subtle">{formatDateTime(s.createdAt)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canVoid && <VoidButton id={s.id} number={s.number} needsApproval={!selfApprove} counter={counter} />}
            <Link href={`/pos/receipt/${s.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              <Printer /> Receipt
            </Link>
          </div>
        </CardContent>
      </Card>

      {!voided && <DocumentPayments kind="sale" id={s.id} number={s.number} customerId={s.customerId} user={user} returnable={!voided} />}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="animate-in overflow-hidden lg:col-span-2">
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
              {items.map((i) => (
                <TR key={i.id}>
                  <TD>
                    <Link href={`/products/${i.productId}`} className="grid leading-tight hover:text-primary">
                      <span className="font-semibold">{i.productName}</span>
                      <span className="font-mono text-xs text-subtle">{i.sku}</span>
                    </Link>
                  </TD>
                  <TD className="text-right tabular-nums">{formatQty(i.quantity, i.unit)}</TD>
                  <TD className="text-right tabular-nums">{formatMoney(i.unitPrice)}</TD>
                  <TD className={cn("text-right tabular-nums", i.discount ? "text-destructive" : "text-subtle")}>{i.discount ? `−${formatMoney(i.discount)}` : "—"}</TD>
                  <TD className="text-right font-bold tabular-nums">{formatMoney(i.lineTotal)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <dl className="grid gap-2 border-t border-border px-5 py-4 text-sm sm:px-6">
            <div className="flex justify-between">
              <dt className="text-subtle">Subtotal</dt>
              <dd className="tabular-nums">{formatMoney(s.subtotal)}</dd>
            </div>
            {s.lineDiscountTotal > 0 && (
              <div className="flex justify-between">
                <dt className="text-subtle">Line discounts</dt>
                <dd className="text-destructive tabular-nums">−{formatMoney(s.lineDiscountTotal)}</dd>
              </div>
            )}
            {s.saleDiscount > 0 && (
              <div className="flex justify-between">
                <dt className="text-subtle">Sale discount</dt>
                <dd className="text-destructive tabular-nums">−{formatMoney(s.saleDiscount)}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between pt-1">
              <dt className="font-semibold">Total {s.discountPercent > 0 && <span className="font-normal text-subtle">({s.discountPercent}% below list price)</span>}</dt>
              <dd className="text-2xl font-extrabold tabular-nums">{formatMoney(s.total)}</dd>
            </div>
            {showCost && (
              <div className="flex justify-between text-xs text-subtle">
                <dt>Cost of goods · estimated profit</dt>
                <dd className="tabular-nums">
                  {formatMoney(s.costTotal)} · {formatMoney(s.total - s.costTotal)}
                </dd>
              </div>
            )}
          </dl>
        </Card>

        <Card className="animate-in content-start">
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 text-sm">
              <div className="flex gap-3">
                <Store className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Customer</dt>
                  <dd>
                    {s.customerId && can(user.role, "customers.view") ? (
                      <Link href={`/customers/${s.customerId}`} className="font-semibold hover:text-primary hover:underline">
                        {s.customerName}
                      </Link>
                    ) : (
                      s.customerName
                    )}
                    {s.customerPhone && <span className="block font-mono text-xs text-subtle">{formatPhone(s.customerPhone)}</span>}
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <Wallet className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Payment</dt>
                  <dd>
                    {s.paidAtSale >= s.total - 0.005
                      ? s.cashReceived != null
                        ? `Cash ${formatMoney(s.cashReceived)} · change ${formatMoney(s.changeGiven)}`
                        : `Card ${formatMoney(s.paidAtSale)}`
                      : `${s.paidAtSale > 0 ? `${formatMoney(s.paidAtSale)} paid at the till, ` : ""}${formatMoney(s.total - s.paidAtSale)} on account`}
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <UserRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Sold by</dt>
                  <dd>{s.sellerName}</dd>
                </div>
              </div>
              <div className="flex gap-3">
                <Truck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">{registrationNo ? "Team & vehicle" : "Sold from"}</dt>
                  <dd>
                    {registrationNo ? (
                      <>
                        {teamName} · <span className="font-mono">{registrationNo}</span>
                      </>
                    ) : (
                      "Office counter (warehouse stock)"
                    )}
                  </dd>
                </div>
              </div>
              {approval && (
                <div className="flex gap-3">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <div>
                    <dt className="text-xs font-semibold text-subtle">Discount approval</dt>
                    <dd>
                      {approval.discountPercent}% ({formatMoney(approval.discountAmount)}) approved by {approval.approvedByName} — limit {approval.limitPercent}%
                    </dd>
                  </div>
                </div>
              )}
              <div>
                <dt className="text-xs font-semibold text-subtle">Customer&apos;s receipt link</dt>
                <dd>
                  <a href={`/r/${s.publicToken}`} target="_blank" rel="noopener noreferrer" className="font-mono text-xs break-all text-primary hover:underline" data-receipt-link>
                    /r/{s.publicToken}
                  </a>
                </dd>
              </div>
              {s.notes && (
                <div>
                  <dt className="text-xs font-semibold text-subtle">Note</dt>
                  <dd>{s.notes}</dd>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
