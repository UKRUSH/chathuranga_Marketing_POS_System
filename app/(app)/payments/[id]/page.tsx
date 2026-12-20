import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Undo2 } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { DocAmount, DocFooter, DocHeader, DocNote, DocPanels, DocSignatures, DocStamp } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getPayment } from "@/lib/data/payments";
import { firstParam } from "@/lib/data/search";
import { fileUrl } from "@/lib/files-url";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { HANDOVER_STATUS, PAYMENT_METHODS, PAYMENT_SOURCE, PAYMENT_STATUS } from "@/lib/payment-labels";
import { AllocateButton, VerifyPanel, VoidPaymentButton } from "./payment-actions";

export const metadata: Metadata = { title: "Payment" };

type Props = PageProps<"/payments/[id]">;

export default function PaymentPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/payments" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Payments
      </Link>
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-32 rounded-xl" />
            <CardSkeleton />
          </div>
        }
      >
        <Payment params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-subtle">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

async function Payment({ params, searchParams }: Props) {
  const user = await requireUser();
  if (!can(user.role, "payments.view") && !can(user.role, "payments.collect")) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getPayment(id, user);
  if (!data) notFound();
  const { payment: p, customer, allocations, refunds, unallocated, handoverNumber, handoverStatus } = data;
  const status = PAYMENT_STATUS[p.status];
  const live = p.status === "confirmed" || p.status === "pending";
  const customerName = customer ? (customer.businessName ?? customer.name) : "Walk-in customer";

  return (
    <>
      {firstParam(sp.created) && (
        <Alert variant="success" title={`${p.number} saved`}>
          {p.status === "pending" ? "It counts as paid once the office verifies it." : p.needsHandover ? "The cash is now in your hand — hand it over to the office." : "The customer's balance is updated."}
        </Alert>
      )}
      {p.verificationNote && (p.status === "rejected" || p.status === "voided") && (
        <Alert variant="error" title={status.label}>
          {p.verificationNote} — {p.verifiedByName}, {formatDateTime(p.verifiedAt)}
        </Alert>
      )}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-1">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Payment · {PAYMENT_METHODS[p.method].label}</p>
            <h1 className="flex flex-wrap items-center gap-3 font-mono text-2xl font-extrabold tracking-tight">
              {p.number} <Badge variant={status.variant}>{status.label}</Badge>
            </h1>
            <p className="text-3xl font-extrabold tabular-nums">{formatMoney(p.amount)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {live && customer && unallocated > 0.005 && can(user.role, "payments.manage") && <AllocateButton id={p.id} customerId={customer.id} unallocated={unallocated} />}
            {p.status === "confirmed" && customer && unallocated > 0.005 && can(user.role, "refunds.manage") && (
              <Link href={`/refunds/new?payment=${p.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Undo2 /> Refund advance
              </Link>
            )}
            {live && can(user.role, "refunds.manage") && <VoidPaymentButton id={p.id} number={p.number} />}
            <PrintButton label="Receipt" />
          </div>
        </CardContent>
      </Card>

      {p.status === "pending" && can(user.role, "payments.manage") && <VerifyPanel id={p.id} />}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="animate-in lg:col-span-2">
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-border">
              <Row label="Customer">
                {customer ? (
                  <Link href={`/customers/${customer.id}`} className="font-semibold hover:text-primary hover:underline">
                    {customerName}
                  </Link>
                ) : (
                  customerName
                )}
              </Row>
              <Row label="Received">{formatDateTime(p.receivedAt)}</Row>
              <Row label="Collected by">
                {p.collectedByName} · {PAYMENT_SOURCE[p.source]}
              </Row>
              {p.bankName && <Row label="Bank">{p.bankName}</Row>}
              {p.referenceNo && <Row label={p.method === "card" ? "Approval code" : "Reference"}>{p.referenceNo}</Row>}
              {p.chequeNo && (
                <Row label="Cheque">
                  No. {p.chequeNo} · dated {formatDate(p.chequeDate)}
                </Row>
              )}
              {p.needsHandover && (
                <Row label="Cash hand-over">
                  {handoverNumber ? (
                    <Link href={`/cash-handovers/${p.handoverId}`} className="text-primary hover:underline">
                      {handoverNumber} · {HANDOVER_STATUS[handoverStatus ?? "pending"].label}
                    </Link>
                  ) : (
                    <span className="text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]">Still with {p.collectedByName}</span>
                  )}
                </Row>
              )}
              {p.verifiedByName && p.status === "confirmed" && (
                <Row label="Verified">
                  {p.verifiedByName}, {formatDateTime(p.verifiedAt)}
                  {p.verificationNote ? ` — ${p.verificationNote}` : ""}
                </Row>
              )}
              {p.notes && <Row label="Notes">{p.notes}</Row>}
            </dl>
            {p.slipFileId && (
              <a href={fileUrl(p.slipFileId)} target="_blank" rel="noopener noreferrer" className="mt-4 block">
                {/* eslint-disable-next-line @next/next/no-img-element -- served from /api/files behind sign-in */}
                <img src={fileUrl(p.slipFileId)} alt="Bank slip / cheque" className="max-h-80 rounded-lg border border-border object-contain" />
              </a>
            )}
          </CardContent>
        </Card>

        <Card className="animate-in content-start">
          <CardHeader>
            <CardTitle>What it paid</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {allocations.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2">
                <Link href={a.saleId ? `/sales/${a.saleId}` : `/orders/${a.orderId}`} className="font-mono font-semibold text-primary hover:underline">
                  {a.saleNumber ?? a.orderNumber}
                </Link>
                <span className="tabular-nums">{formatMoney(a.amount)}</span>
              </div>
            ))}
            {unallocated > 0.005 && (
              <div className="flex items-center justify-between gap-2 text-subtle">
                <span>Advance (not allocated)</span>
                <span className="tabular-nums">{formatMoney(unallocated)}</span>
              </div>
            )}
            {refunds.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 text-destructive">
                <span>Refunded {r.number}</span>
                <span className="tabular-nums">−{formatMoney(r.refundAmount)}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <PrintPortal>
        <PrintPage>
          {(p.status === "voided" || p.status === "rejected") && <DocStamp label={status.label} />}
          <DocHeader title="Payment receipt" number={p.number} status={status.label} lines={[formatDateTime(p.receivedAt)]} />
          <DocPanels
            panels={[
              { title: "Received from", lines: [customerName, customer?.businessName ? customer.name : null, customer ? `Customer ${customer.code}` : null, customer ? formatPhone(customer.phone) : null] },
              {
                title: "Payment details",
                lines: [
                  PAYMENT_METHODS[p.method].label,
                  p.chequeNo ? `Cheque no. ${p.chequeNo} · dated ${formatDate(p.chequeDate)}` : null,
                  p.bankName ? `Bank: ${p.bankName}` : null,
                  p.referenceNo ? `${p.method === "card" ? "Approval code" : "Reference"}: ${p.referenceNo}` : null,
                  `Collected by ${p.collectedByName} · ${PAYMENT_SOURCE[p.source].toLowerCase()}`,
                ],
              },
            ]}
          />
          <DocAmount
            label="Amount received"
            amount={p.amount}
            note={p.status === "pending" ? `Subject to the ${p.method === "cheque" ? "cheque clearing" : "transfer being confirmed by the bank"}.` : undefined}
          />
          <table className="doc-table">
            <thead>
              <tr>
                <th className="idx">#</th>
                <th>Applied to</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {allocations.map((a, i) => (
                <tr key={a.id}>
                  <td className="idx">{i + 1}</td>
                  <td className="font-mono font-semibold">
                    {a.saleNumber ?? a.orderNumber}
                    <span className="sub font-sans font-normal">{a.saleNumber ? "Invoice" : "Order"}</span>
                  </td>
                  <td className="num">{formatMoney(a.amount)}</td>
                </tr>
              ))}
              {unallocated > 0.005 && (
                <tr>
                  <td className="idx">{allocations.length + 1}</td>
                  <td>Advance — kept on the customer&apos;s account</td>
                  <td className="num">{formatMoney(unallocated)}</td>
                </tr>
              )}
              {refunds
                .filter((r) => !r.saleId && !r.orderId)
                .map((r, i) => (
                  <tr key={r.id}>
                    <td className="idx">{allocations.length + (unallocated > 0.005 ? 1 : 0) + i + 1}</td>
                    <td>
                      Advance refunded to the customer <span className="font-mono">({r.number})</span>
                    </td>
                    <td className="num">{formatMoney(r.refundAmount)}</td>
                  </tr>
                ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td>Total received</td>
                <td className="num">{formatMoney(p.amount)}</td>
              </tr>
            </tfoot>
          </table>
          {refunds.some((r) => r.saleId || r.orderId) && (
            <DocNote label="Refunds">
              {refunds
                .filter((r) => r.saleId || r.orderId)
                .map((r) => `${r.number} — ${formatMoney(r.refundAmount)}`)
                .join(", ")}
            </DocNote>
          )}
          {p.notes && <DocNote label="Notes">{p.notes}</DocNote>}
          <DocSignatures items={[{ label: "Received by", name: p.collectedByName }, { label: "Customer", name: customer ? customerName : null }]} />
          <DocFooter message="Thank you for your payment." />
        </PrintPage>
      </PrintPortal>
    </>
  );
}
