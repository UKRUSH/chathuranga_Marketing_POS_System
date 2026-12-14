import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, CircleCheck, Hourglass, MapPin, Scale, ShoppingCart, Truck, Building2, Wallet, type LucideIcon } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { cashInHand, collectorsWithCash, handoverStatusCounts, handoverSummary, listHandovers, PAYMENT_PAGE_SIZE } from "@/lib/data/payments";
import { firstParam, parsePage } from "@/lib/data/search";
import type { PaymentSource } from "@/lib/db/schema";
import { formatDateTime, formatMoney, formatRelative, todayIso } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { HANDOVER_STATUS, PAYMENT_SOURCE } from "@/lib/payment-labels";
import { cn } from "@/lib/utils";
import { duration, StockTabs, StockTiles, type StockTile, type StockTone } from "../transfers/stock-ui";
import { HandOverForm } from "./handover-forms";

export const metadata: Metadata = { title: "Cash hand-overs" };

type Props = PageProps<"/cash-handovers">;

const SOURCE_ICON: Record<PaymentSource, LucideIcon> = { pos: ShoppingCart, delivery: Truck, office: Building2, field: MapPin };
const STATUS_TONE: Record<string, StockTone> = { pending: "warning", confirmed: "success", cancelled: "muted" };

/** Cash held longer than this (minutes) should have been handed over. */
const HELD_TOO_LONG = 24 * 60;

export default function CashHandoversPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Sales & Money"
        title="Cash hand-overs"
        description="Cash taken at the till, on deliveries and in the field stays with the collector until they hand it to the office. The office counts it and records any difference."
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
  const today = todayIso();
  const now = requestTime();
  const [mine, field, { rows, total }, s, counts] = await Promise.all([
    collector ? cashInHand(user.id) : Promise.resolve(null),
    office ? collectorsWithCash() : Promise.resolve([]),
    listHandovers({ status, page }, user),
    handoverSummary(user, today),
    handoverStatusCounts(user),
  ]);
  const href = (st: string, p = 1) => {
    const params = new URLSearchParams();
    if (st) params.set("status", st);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/cash-handovers?${qs}` : "/cash-handovers";
  };

  const fieldTotal = field.reduce((n, x) => n + x.total, 0);
  const fieldOldest = field.length ? Math.max(...field.map((x) => (now - x.oldest.getTime()) / 60_000)) : null;
  const pendingAge = s.oldestPendingAt ? (now - s.oldestPendingAt.getTime()) / 60_000 : null;
  const accuracy = s.confirmed30 ? Math.round((s.exact30 / s.confirmed30) * 100) : null;

  const tiles: StockTile[] = [
    office
      ? {
          label: "Cash in the field",
          value: formatMoney(fieldTotal),
          hint: field.length ? `${field.length} collector${field.length === 1 ? "" : "s"} · oldest ${duration(fieldOldest ?? 0)}` : "Everyone has handed over",
          icon: Wallet,
          tone: !field.length ? "success" : fieldOldest != null && fieldOldest > HELD_TOO_LONG ? "danger" : "warning",
        }
      : {
          label: "My cash in hand",
          value: formatMoney(mine?.total ?? 0),
          hint: mine?.rows.length ? `${mine.rows.length} cash payment${mine.rows.length === 1 ? "" : "s"} to hand over` : "Nothing to hand over",
          icon: Wallet,
          tone: mine?.rows.length ? "warning" : "success",
        },
    {
      label: "Waiting to be counted",
      value: formatMoney(s.pendingValue),
      hint: s.pendingCount ? `${s.pendingCount} hand-over${s.pendingCount === 1 ? "" : "s"} · waiting ${duration(pendingAge ?? 0)}` : "Nothing waiting",
      icon: Hourglass,
      tone: s.pendingCount ? "warning" : "muted",
      href: href("pending"),
    },
    { label: "Received today", value: formatMoney(s.receivedToday), hint: "Counted by the office", icon: CircleCheck, tone: s.receivedToday ? "success" : "muted", href: href("confirmed") },
    {
      label: "Count accuracy",
      value: accuracy == null ? "—" : `${accuracy}%`,
      hint: s.confirmed30 ? (s.short30 || s.over30 ? `Short ${formatMoney(s.short30)} · over ${formatMoney(s.over30)}` : "Every count matched · 30 days") : "No counts in 30 days",
      icon: Scale,
      tone: accuracy == null ? "muted" : accuracy >= 95 ? "success" : accuracy >= 80 ? "warning" : "danger",
    },
  ];

  return (
    <>
      <StockTiles tiles={tiles} />

      {mine && mine.rows.length > 0 && (
        <section aria-label="My cash in hand" className="hnd-mine surface grid gap-4 rounded-xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="hnd-mine-icon flex size-11 items-center justify-center rounded-xl" aria-hidden>
                <Banknote className="size-5" />
              </span>
              <div className="grid leading-tight">
                <span className="text-xs font-semibold text-subtle">My cash in hand</span>
                <span className="text-2xl font-extrabold tracking-tight tabular-nums">{formatMoney(mine.total)}</span>
              </div>
            </div>
            <span className="text-sm text-subtle">
              {mine.rows.length} cash payment{mine.rows.length === 1 ? "" : "s"} not handed over yet
            </span>
          </div>
          <ul className="grid gap-1.5">
            {mine.rows.map((p) => {
              const Icon = SOURCE_ICON[p.source];
              return (
                <li key={p.id} className="hnd-mine-row flex items-center gap-3 rounded-lg px-3 py-2 text-sm">
                  <Icon className="size-4 shrink-0 text-subtle" aria-label={PAYMENT_SOURCE[p.source]} />
                  <span className="grid min-w-0 flex-1 leading-tight">
                    <span className="truncate">
                      <Link href={`/payments/${p.id}`} className="font-mono font-semibold text-primary hover:underline">
                        {p.number}
                      </Link>{" "}
                      · {p.customerName ?? "Walk-in"}
                    </span>
                    <span className="truncate text-[11px] text-subtle">
                      {p.documents ?? "Advance"} · {PAYMENT_SOURCE[p.source].toLowerCase()} · {formatRelative(p.receivedAt, now)}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">{formatMoney(p.amount)}</span>
                </li>
              );
            })}
          </ul>
          <HandOverForm expected={mine.total} />
        </section>
      )}

      {office && field.length > 0 && (
        <section aria-label="Cash still in the field" className="surface grid gap-3 rounded-xl p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">Cash still in the field</h2>
            <span className="text-xs text-subtle tabular-nums">
              {formatMoney(fieldTotal)} with {field.length} collector{field.length === 1 ? "" : "s"}
            </span>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {field.map((x, i) => {
              const age = (now - x.oldest.getTime()) / 60_000;
              const late = age > HELD_TOO_LONG;
              return (
                <li key={x.collectorId ?? x.collectorName} className="hnd-holder grid gap-2 rounded-lg p-3" data-late={late ? "" : undefined} style={{ "--i": i } as CSSProperties}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Avatar name={x.collectorName} className="size-8 text-[11px]" />
                      <span className="grid min-w-0 leading-tight">
                        <span className="truncate text-sm font-semibold">{x.collectorName}</span>
                        <span className="text-[11px] text-subtle">
                          {x.payments} payment{x.payments === 1 ? "" : "s"}
                        </span>
                      </span>
                    </span>
                    <span className="text-base font-extrabold tabular-nums">{formatMoney(x.total)}</span>
                  </span>
                  <span className="hnd-share" aria-hidden>
                    <span style={{ width: `${(x.total / fieldTotal) * 100}%` }} />
                  </span>
                  <span className={cn("ldg-wait", late && "is-slow")}>
                    <Hourglass className="size-3" aria-hidden />
                    holding for {duration(age)}
                    {late ? " — overdue" : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <Card className="animate-in overflow-hidden">
        <StockTabs
          label="Filter"
          active={status}
          tabs={[
            { key: "", href: href(""), label: "All", count: Object.values(counts).reduce((n, c) => n + c, 0) },
            { key: "pending", href: href("pending"), label: "Waiting for the office", tone: "warning", count: counts.pending ?? 0 },
            { key: "confirmed", href: href("confirmed"), label: "Received", tone: "success", count: counts.confirmed ?? 0 },
          ]}
        />
        {rows.length === 0 ? (
          <EmptyState
            icon={Banknote}
            title={status === "pending" ? "Nothing waiting to be counted" : "No hand-overs here"}
            description={!office && !status ? "When you hand your cash to the office it shows here." : undefined}
          />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Hand-over</TH>
                <TH>Collector</TH>
                <TH>Expected vs counted</TH>
                <TH className="text-right">Difference</TH>
                <TH>Status</TH>
                {office && (
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </TR>
            </THead>
            <TBody>
              {rows.map(({ handover: x, payments }, i) => {
                const tone = STATUS_TONE[x.status] ?? "muted";
                const counted = x.countedAmount;
                const diff = x.difference;
                const waitMin = x.status === "pending" ? (now - new Date(x.createdAt).getTime()) / 60_000 : null;
                const fill = counted == null ? (x.expectedAmount ? Math.min(1, x.declaredAmount / x.expectedAmount) : 1) : x.expectedAmount ? Math.min(1, counted / x.expectedAmount) : 1;
                const match = counted == null ? "open" : !diff ? "match" : diff < 0 ? "short" : "over";
                return (
                  <TR key={x.id} className="ldg-row relative" data-tone={tone} style={{ "--i": i } as CSSProperties}>
                    <TD>
                      <div className="grid leading-tight">
                        <Link href={`/cash-handovers/${x.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                          {x.number}
                        </Link>
                        <span className="text-xs whitespace-nowrap text-subtle" title={formatDateTime(x.createdAt)}>
                          {formatRelative(x.createdAt, now)}
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <div className="flex items-center gap-2">
                        <Avatar name={x.collectorName} className="size-7 text-[10px]" />
                        <div className="grid leading-tight">
                          <span className="text-sm font-medium whitespace-nowrap">{x.collectorName}</span>
                          <span className="text-[11px] text-subtle">
                            {payments} payment{payments === 1 ? "" : "s"}
                          </span>
                        </div>
                      </div>
                    </TD>
                    <TD>
                      <div className="hnd-count grid w-64 gap-1" data-match={match}>
                        <span className="hnd-bar" aria-hidden>
                          <span style={{ width: `${fill * 100}%` }} />
                        </span>
                        <span className="flex justify-between gap-2 text-[11px] whitespace-nowrap text-subtle tabular-nums">
                          <span>Expected {formatMoney(x.expectedAmount)}</span>
                          <span>{counted == null ? `Says ${formatMoney(x.declaredAmount)}` : `Counted ${formatMoney(counted)}`}</span>
                        </span>
                      </div>
                    </TD>
                    <TD className="text-right">
                      {diff == null ? (
                        <span className="text-subtle">—</span>
                      ) : (
                        <span className="hnd-diff" data-match={match}>
                          {diff === 0 ? "Exact" : `${diff > 0 ? "+" : "−"}${formatMoney(Math.abs(diff))}`}
                        </span>
                      )}
                    </TD>
                    <TD>
                      <div className="grid justify-items-start gap-1">
                        <span className="ldg-status" data-tone={tone}>
                          <span className="ldg-dot" aria-hidden />
                          {HANDOVER_STATUS[x.status].label}
                        </span>
                        {waitMin != null && (
                          <span className="ldg-wait">
                            <Hourglass className="size-3" aria-hidden />
                            waiting {duration(waitMin)}
                          </span>
                        )}
                        {x.status === "confirmed" && x.confirmedByName && <span className="text-[11px] whitespace-nowrap text-subtle">by {x.confirmedByName}</span>}
                      </div>
                    </TD>
                    {office && (
                      <TD className="text-right">
                        {x.status === "pending" && (
                          <Link href={`/cash-handovers/${x.id}`} className={cn(buttonVariants({ size: "sm" }), "relative z-10")}>
                            Count
                          </Link>
                        )}
                      </TD>
                    )}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
        {total > 0 && <Pagination page={page} pageSize={PAYMENT_PAGE_SIZE} total={total} hrefFor={(p) => href(status, p)} />}
      </Card>
    </>
  );
}
