import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, HandCoins } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { cashInHand, collectorsWithCash, listHandovers, PAYMENT_PAGE_SIZE } from "@/lib/data/payments";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDateTime, formatMoney, formatRelative } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { HANDOVER_STATUS, PAYMENT_SOURCE } from "@/lib/payment-labels";
import { cn } from "@/lib/utils";
import { HandOverForm } from "./handover-forms";

export const metadata: Metadata = { title: "Cash hand-overs" };

type Props = PageProps<"/cash-handovers">;

export default function CashHandoversPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Sales & Money"
        title="Cash hand-overs"
        description="Cash taken at the till, on deliveries and in the field stays with the collector until they hand it to the office. The office counts it and records any difference."
      />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Handovers searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Handovers({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  const office = can(user.role, "payments.manage");
  const collector = can(user.role, "payments.collect");
  if (!office && !collector) return <AccessDenied />;
  const sp = await searchParams;
  const status = firstParam(sp.status);
  const page = parsePage(sp.page);
  const [mine, field, { rows, total }] = await Promise.all([
    collector ? cashInHand(user.id) : Promise.resolve(null),
    office ? collectorsWithCash() : Promise.resolve([]),
    listHandovers({ status, page }, user),
  ]);
  const now = requestTime();
  const tabs = [
    { value: "", label: "All" },
    { value: "pending", label: "Waiting for the office" },
    { value: "confirmed", label: "Received" },
  ];

  return (
    <>
      {mine && (
        <Card className="animate-in">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HandCoins className="size-4 text-primary" aria-hidden /> My cash in hand: {formatMoney(mine.total)}
            </CardTitle>
            <CardDescription>{mine.rows.length ? `${mine.rows.length} cash payment${mine.rows.length === 1 ? "" : "s"} not handed over yet.` : "You aren't holding any field cash."}</CardDescription>
          </CardHeader>
          {mine.rows.length > 0 && (
            <CardContent className="grid gap-4">
              <ul className="grid gap-1 text-sm">
                {mine.rows.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate">
                      <Link href={`/payments/${p.id}`} className="font-mono font-semibold text-primary hover:underline">
                        {p.number}
                      </Link>{" "}
                      · {p.customerName ?? "Walk-in"} · {p.documents ?? "advance"} · {PAYMENT_SOURCE[p.source].toLowerCase()}
                    </span>
                    <span className="tabular-nums">{formatMoney(p.amount)}</span>
                  </li>
                ))}
              </ul>
              <HandOverForm expected={mine.total} />
            </CardContent>
          )}
        </Card>
      )}

      {office && (
        <Card className="animate-in overflow-hidden">
          <CardHeader className="pb-4 sm:pb-4">
            <CardTitle>Cash still in the field</CardTitle>
            <CardDescription>{field.length ? `${formatMoney(field.reduce((s, x) => s + x.total, 0))} with ${field.length} collector${field.length === 1 ? "" : "s"}.` : "Every collector has handed over their cash."}</CardDescription>
          </CardHeader>
          {field.length > 0 && (
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Collector</TH>
                  <TH className="text-right">Payments</TH>
                  <TH>Oldest</TH>
                  <TH className="text-right">Cash</TH>
                </TR>
              </THead>
              <TBody>
                {field.map((x) => (
                  <TR key={x.collectorId ?? x.collectorName}>
                    <TD className="font-medium">{x.collectorName}</TD>
                    <TD className="text-right tabular-nums">{x.payments}</TD>
                    <TD className="text-sm text-subtle">{formatRelative(x.oldest, now)}</TD>
                    <TD className="text-right font-semibold tabular-nums">{formatMoney(x.total)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
      )}

      <Card className="animate-in overflow-hidden">
        <div className="flex gap-1.5 overflow-x-auto border-b border-border p-4 sm:px-5" role="group" aria-label="Filter">
          {tabs.map((t) => (
            <Link
              key={t.value}
              href={t.value ? `/cash-handovers?status=${t.value}` : "/cash-handovers"}
              aria-current={status === t.value ? "true" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap",
                status === t.value ? "bg-secondary text-secondary-foreground" : "border border-border bg-surface text-subtle hover:text-foreground",
              )}
            >
              {t.label}
            </Link>
          ))}
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={Banknote} title="No hand-overs here" />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Hand-over</TH>
                <TH>Collector</TH>
                <TH className="text-right">Expected</TH>
                <TH className="text-right">Counted</TH>
                <TH className="text-right">Difference</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map(({ handover: x, payments }) => (
                <TR key={x.id} className="relative">
                  <TD>
                    <div className="grid leading-tight">
                      <Link href={`/cash-handovers/${x.id}`} className="font-mono text-sm font-semibold after:absolute after:inset-0 hover:text-primary">
                        {x.number}
                      </Link>
                      <span className="text-xs text-subtle">{formatDateTime(x.createdAt)}</span>
                    </div>
                  </TD>
                  <TD className="text-sm">
                    {x.collectorName}
                    <span className="block text-xs text-subtle">{payments} payments</span>
                  </TD>
                  <TD className="text-right tabular-nums">{formatMoney(x.expectedAmount)}</TD>
                  <TD className="text-right tabular-nums">{x.countedAmount == null ? <span className="text-subtle">—</span> : formatMoney(x.countedAmount)}</TD>
                  <TD className={cn("text-right font-semibold tabular-nums", x.difference ? (x.difference < 0 ? "text-destructive" : "text-success") : "text-subtle")}>
                    {x.difference == null ? "—" : x.difference === 0 ? "OK" : `${x.difference > 0 ? "+" : "−"}${formatMoney(Math.abs(x.difference))}`}
                  </TD>
                  <TD>
                    <Badge variant={HANDOVER_STATUS[x.status].variant}>{HANDOVER_STATUS[x.status].label}</Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        {total > 0 && <Pagination page={page} pageSize={PAYMENT_PAGE_SIZE} total={total} hrefFor={(p) => `/cash-handovers?${status ? `status=${status}&` : ""}page=${p}`} />}
      </Card>
    </>
  );
}
