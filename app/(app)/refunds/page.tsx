import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, Building2, ClipboardList, CreditCard, Info, Landmark, PackageOpen, Quote, Receipt, Undo2, Wallet, type LucideIcon } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { listRefunds, PAYMENT_PAGE_SIZE, refundSummary } from "@/lib/data/payments";
import { firstParam, parsePage } from "@/lib/data/search";
import type { PaymentMethod } from "@/lib/db/schema";
import { formatDateTime, formatMoney, formatRelative, todayIso } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { PAYMENT_METHODS } from "@/lib/payment-labels";
import { StockTiles, type StockTile } from "../transfers/stock-ui";

export const metadata: Metadata = { title: "Returns & refunds" };

type Props = PageProps<"/refunds">;

const METHOD_ICON: Record<PaymentMethod, LucideIcon> = { cash: Banknote, bank_transfer: Landmark, card: CreditCard, cheque: Building2 };

export default function RefundsPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Sales & Money"
        title="Returns & refunds"
        description="Goods customers brought back and money paid back. Start one from the invoice, order or payment it belongs to (Admin)."
      />
      <Suspense
        fallback={
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-[104px] rounded-xl" />
              ))}
            </div>
            <TableSkeleton rows={6} />
          </>
        }
      >
        <Refunds searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Refunds({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "payments.view") && !can(user.role, "refunds.manage")) return <AccessDenied />;
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const created = firstParam(sp.created);
  const now = requestTime();
  const [{ rows, total }, s] = await Promise.all([listRefunds(page), refundSummary(todayIso())]);
  const manage = can(user.role, "refunds.manage");

  const tiles: StockTile[] = [
    { label: "This month", value: String(s.monthCount), hint: `${s.total} recorded in total`, icon: Undo2, tone: s.monthCount ? "primary" : "muted" },
    { label: "Goods returned", value: formatMoney(s.monthReturned), hint: "Value taken back this month", icon: PackageOpen, tone: s.monthReturned ? "warning" : "muted" },
    { label: "Money paid back", value: formatMoney(s.monthRefunded), hint: "Refunded this month", icon: Wallet, tone: s.monthRefunded ? "danger" : "muted" },
    {
      label: "Where they came from",
      value: `${s.fromSales} · ${s.fromOrders} · ${s.advances}`,
      hint: "Invoices · orders · advances",
      icon: Receipt,
      tone: "muted",
    },
  ];

  return (
    <>
      {created && (
        <Alert variant="success" title="Return recorded">
          Stock and the customer&apos;s balance are updated.
        </Alert>
      )}
      <StockTiles tiles={tiles} />

      {manage && (
        <p className="rfd-tip flex items-start gap-2.5 rounded-xl px-4 py-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            To record one, open the{" "}
            <Link href="/sales" className="font-semibold underline-offset-2 hover:underline">
              invoice
            </Link>{" "}
            or{" "}
            <Link href="/orders?status=delivered" className="font-semibold underline-offset-2 hover:underline">
              delivered order
            </Link>{" "}
            and choose <strong>Return / refund</strong>. To give back an unused advance, open the{" "}
            <Link href="/payments" className="font-semibold underline-offset-2 hover:underline">
              payment
            </Link>{" "}
            and choose <strong>Refund advance</strong>.
          </span>
        </p>
      )}

      <Card className="animate-in overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState icon={Undo2} title="No returns or refunds yet" description="Returns and refunds appear here once they are recorded." />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Number</TH>
                <TH>Customer</TH>
                <TH>From</TH>
                <TH className="text-right">Goods returned</TH>
                <TH className="text-right">Paid back</TH>
                <TH>Reason</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map(({ refund: x, customerName, saleNumber, orderNumber, paymentNumber, items }, i) => {
                const kind = x.saleId ? "sale" : x.orderId ? "order" : "advance";
                const MIcon = x.refundMethod ? METHOD_ICON[x.refundMethod] : null;
                return (
                  <TR key={x.id} className="rfd-row" data-new={created === x.id ? "" : undefined} data-kind={kind} style={{ "--i": i } as CSSProperties}>
                    <TD>
                      <div className="grid leading-tight">
                        <span className="font-mono text-sm font-semibold">{x.number}</span>
                        <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-subtle" title={`${x.createdByName} · ${formatDateTime(x.createdAt)}`}>
                          <Avatar name={x.createdByName} className="size-4 text-[7px]" />
                          {formatRelative(x.createdAt, now)}
                        </span>
                      </div>
                    </TD>
                    <TD>
                      {customerName ? (
                        <span className="flex items-center gap-2">
                          <Avatar name={customerName} className="size-7 text-[10px]" />
                          <span className="max-w-40 truncate text-sm font-medium" title={customerName}>
                            {customerName}
                          </span>
                        </span>
                      ) : (
                        <span className="text-sm text-subtle">Walk-in</span>
                      )}
                    </TD>
                    <TD>
                      <Link
                        href={x.saleId ? `/sales/${x.saleId}` : x.orderId ? `/orders/${x.orderId}` : `/payments/${x.paymentId}`}
                        className="rfd-doc"
                        data-kind={kind}
                      >
                        {kind === "sale" ? <Receipt className="size-3.5" aria-hidden /> : kind === "order" ? <ClipboardList className="size-3.5" aria-hidden /> : <Wallet className="size-3.5" aria-hidden />}
                        {kind === "sale" ? saleNumber : kind === "order" ? orderNumber : paymentNumber}
                        {kind === "advance" && <span className="font-sans text-[10px] font-semibold">advance</span>}
                      </Link>
                    </TD>
                    <TD className="text-right">
                      {x.returnedValue ? (
                        <span className="grid justify-items-end leading-tight">
                          <span className="font-semibold tabular-nums">{formatMoney(x.returnedValue)}</span>
                          {items > 0 && (
                            <span className="text-[11px] text-subtle">
                              {items} product{items === 1 ? "" : "s"}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </TD>
                    <TD className="text-right">
                      {x.refundAmount ? (
                        <span className="grid justify-items-end gap-0.5 leading-tight">
                          <span className="font-semibold text-destructive tabular-nums">−{formatMoney(x.refundAmount)}</span>
                          {x.refundMethod && MIcon && (
                            <span className="pay-method" data-method={x.refundMethod}>
                              <MIcon className="size-3" aria-hidden /> {PAYMENT_METHODS[x.refundMethod].label}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-xs text-subtle">Credited to account</span>
                      )}
                    </TD>
                    <TD>
                      <span className="rfd-reason">
                        <Quote className="size-3 shrink-0" aria-hidden />
                        <span className="line-clamp-2">{x.reason}</span>
                      </span>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
        {total > 0 && <Pagination page={page} pageSize={PAYMENT_PAGE_SIZE} total={total} hrefFor={(p) => `/refunds?page=${p}`} />}
      </Card>
    </>
  );
}
