import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Ban } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { DocAmount, DocFacts, DocFooter, DocHeader, DocNote, DocSignatures, DocStamp } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getHandover } from "@/lib/data/payments";
import { firstParam } from "@/lib/data/search";
import { formatDateTime, formatMoney } from "@/lib/format";
import { HANDOVER_STATUS, PAYMENT_SOURCE } from "@/lib/payment-labels";
import { cn } from "@/lib/utils";
import { cancelHandover } from "../actions";
import { ConfirmHandoverForm } from "../handover-forms";

export const metadata: Metadata = { title: "Cash hand-over" };

type Props = PageProps<"/cash-handovers/[id]">;

export default function HandoverPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/cash-handovers" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Cash hand-overs
      </Link>
      <Suspense fallback={<CardSkeleton className="min-h-64" />}>
        <Handover params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Handover({ params, searchParams }: Props) {
  const user = await requireUser();
  if (!can(user.role, "payments.manage") && !can(user.role, "payments.collect")) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getHandover(id, user);
  if (!data) notFound();
  const { handover: x, payments } = data;
  const status = HANDOVER_STATUS[x.status];
  const canConfirm = x.status === "pending" && can(user.role, "payments.manage") && x.collectorId !== user.id;

  return (
    <>
      {firstParam(sp.created) && <Alert variant="success" title={`${x.number} sent`}>Give the cash to the office. They&apos;ll count it and confirm.</Alert>}
      <Card className="animate-in">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-1">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Cash hand-over</p>
            <h1 className="flex flex-wrap items-center gap-3 font-mono text-2xl font-extrabold tracking-tight">
              {x.number} <Badge variant={status.variant}>{status.label}</Badge>
            </h1>
            <p className="text-sm text-subtle">
              {x.collectorName} · {formatDateTime(x.createdAt)}
              {x.confirmedByName && ` · received by ${x.confirmedByName} ${formatDateTime(x.confirmedAt)}`}
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
              <dt className="text-subtle">Expected</dt>
              <dd className="font-semibold tabular-nums">{formatMoney(x.expectedAmount)}</dd>
              <dt className="text-subtle">Handed over</dt>
              <dd className="font-semibold tabular-nums">{formatMoney(x.declaredAmount)}</dd>
              {x.countedAmount != null && (
                <>
                  <dt className="text-subtle">Counted</dt>
                  <dd className="font-semibold tabular-nums">{formatMoney(x.countedAmount)}</dd>
                  <dt className="text-subtle">Difference</dt>
                  <dd className={cn("font-bold tabular-nums", x.difference ? (x.difference < 0 ? "text-destructive" : "text-success") : "")}>
                    {x.difference ? `${x.difference > 0 ? "+" : "−"}${formatMoney(Math.abs(x.difference))}` : "None"}
                  </dd>
                </>
              )}
            </dl>
            {x.note && <p className="text-sm">Collector&apos;s note: {x.note}</p>}
            {x.confirmNote && <p className="text-sm">Office note: {x.confirmNote}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {x.status === "pending" && (x.collectorId === user.id || can(user.role, "payments.manage")) && (
              <ActionButton
                variant="destructive-outline"
                action={cancelHandover.bind(null, x.id)}
                confirm={{ title: `Cancel ${x.number}?`, description: "The payments go back to cash in hand.", confirmLabel: "Cancel hand-over", destructive: true }}
              >
                <Ban /> Cancel
              </ActionButton>
            )}
            <PrintButton label="Print" />
          </div>
        </CardContent>
      </Card>

      {canConfirm && <ConfirmHandoverForm id={x.id} expected={x.expectedAmount} declared={x.declaredAmount} />}
      {x.status === "pending" && x.collectorId === user.id && can(user.role, "payments.manage") && <Alert variant="info">Someone else in the office must count and confirm your own hand-over.</Alert>}

      <Card className="animate-in overflow-hidden">
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Payment</TH>
              <TH>Customer</TH>
              <TH>Where</TH>
              <TH className="text-right">Cash</TH>
            </TR>
          </THead>
          <TBody>
            {payments.map((p) => (
              <TR key={p.id}>
                <TD>
                  <Link href={`/payments/${p.id}`} className="font-mono text-sm font-semibold hover:text-primary">
                    {p.number}
                  </Link>
                  <span className="block text-xs text-subtle">{formatDateTime(p.receivedAt)}</span>
                </TD>
                <TD className="text-sm">{p.customerName ?? "Walk-in"}</TD>
                <TD className="text-sm text-subtle">{PAYMENT_SOURCE[p.source]}</TD>
                <TD className="text-right font-semibold tabular-nums">{formatMoney(p.amount)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>

      <PrintPortal>
        <PrintPage>
          {x.status === "cancelled" && <DocStamp label="Cancelled" tone="grey" />}
          <DocHeader title="Cash hand-over" number={x.number} status={status.label} lines={[formatDateTime(x.createdAt)]} />
          <DocFacts
            columns={4}
            facts={[
              ["Collector", x.collectorName],
              ["Payments", `${payments.length}`],
              ["Expected cash", formatMoney(x.expectedAmount)],
              ["Handed over", formatMoney(x.declaredAmount)],
              ["Counted by office", x.countedAmount != null ? formatMoney(x.countedAmount) : "Not counted yet"],
              ["Difference", x.countedAmount != null ? (x.difference ? `${x.difference > 0 ? "+" : "−"}${formatMoney(Math.abs(x.difference))} ${x.difference > 0 ? "over" : "short"}` : "None") : "—"],
              ["Received by", x.confirmedByName ? `${x.confirmedByName}` : "—"],
              ["Received on", x.confirmedAt ? formatDateTime(x.confirmedAt) : "—"],
            ]}
          />
          <DocAmount label="Cash handed over" amount={x.declaredAmount} />
          <table className="doc-table">
            <thead>
              <tr>
                <th className="idx">#</th>
                <th>Payment</th>
                <th>Received</th>
                <th>Customer</th>
                <th>Where</th>
                <th className="num">Cash</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p, i) => (
                <tr key={p.id}>
                  <td className="idx">{i + 1}</td>
                  <td className="font-mono font-semibold">{p.number}</td>
                  <td className="whitespace-nowrap">{formatDateTime(p.receivedAt)}</td>
                  <td>{p.customerName ?? "Walk-in"}</td>
                  <td>{PAYMENT_SOURCE[p.source]}</td>
                  <td className="num">{formatMoney(p.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td colSpan={4}>
                  Total expected ({payments.length} payment{payments.length === 1 ? "" : "s"})
                </td>
                <td className="num">{formatMoney(x.expectedAmount)}</td>
              </tr>
            </tfoot>
          </table>
          {x.note && <DocNote label="Collector's note">{x.note}</DocNote>}
          {x.confirmNote && <DocNote label="Office note">{x.confirmNote}</DocNote>}
          <DocSignatures items={[{ label: "Handed over by", name: x.collectorName }, { label: "Received & counted by (office)", name: x.confirmedByName }]} />
          <DocFooter />
        </PrintPage>
      </PrintPortal>
    </>
  );
}
