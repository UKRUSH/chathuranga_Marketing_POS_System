import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Undo2 } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { listRefunds, PAYMENT_PAGE_SIZE } from "@/lib/data/payments";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDateTime, formatMoney } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/payment-labels";

export const metadata: Metadata = { title: "Returns & refunds" };

type Props = PageProps<"/refunds">;

export default function RefundsPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Sales & Money"
        title="Returns & refunds"
        description="Goods customers brought back and money paid back. Start one from the invoice, order or payment it belongs to (Admin)."
      />
      <Suspense fallback={<TableSkeleton rows={6} />}>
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
  const { rows, total } = await listRefunds(page);
  return (
    <>
      {created && <Alert variant="success" title="Return recorded">Stock and the customer&apos;s balance are updated.</Alert>}
      <Card className="animate-in overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState icon={Undo2} title="No returns or refunds yet" />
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
              {rows.map(({ refund: x, customerName, saleNumber, orderNumber, paymentNumber, items }) => (
                <TR key={x.id} className={created === x.id ? "bg-success/8" : undefined}>
                  <TD>
                    <div className="grid leading-tight">
                      <span className="font-mono text-sm font-semibold">{x.number}</span>
                      <span className="text-xs text-subtle">
                        {formatDateTime(x.createdAt)} · {x.createdByName}
                      </span>
                    </div>
                  </TD>
                  <TD className="text-sm">{customerName ?? "Walk-in"}</TD>
                  <TD>
                    {x.saleId ? (
                      <Link href={`/sales/${x.saleId}`} className="font-mono text-sm text-primary hover:underline">
                        {saleNumber}
                      </Link>
                    ) : x.orderId ? (
                      <Link href={`/orders/${x.orderId}`} className="font-mono text-sm text-primary hover:underline">
                        {orderNumber}
                      </Link>
                    ) : (
                      <Link href={`/payments/${x.paymentId}`} className="font-mono text-sm text-primary hover:underline">
                        {paymentNumber} (advance)
                      </Link>
                    )}
                  </TD>
                  <TD className="text-right tabular-nums">
                    {x.returnedValue ? formatMoney(x.returnedValue) : "—"}
                    {items > 0 && <span className="block text-xs text-subtle">{items} product{items === 1 ? "" : "s"}</span>}
                  </TD>
                  <TD className="text-right tabular-nums">
                    {x.refundAmount ? formatMoney(x.refundAmount) : "—"}
                    {x.refundMethod && <span className="block text-xs text-subtle">{PAYMENT_METHODS[x.refundMethod].label}</span>}
                  </TD>
                  <TD className="max-w-64 text-sm">{x.reason}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        {total > 0 && <Pagination page={page} pageSize={PAYMENT_PAGE_SIZE} total={total} hrefFor={(p) => `/refunds?page=${p}`} />}
      </Card>
    </>
  );
}
