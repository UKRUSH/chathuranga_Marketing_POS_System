import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CircleCheck, ClipboardCheck, Hourglass, PackageOpen, ShieldAlert, Target, Truck, TriangleAlert, Undo2 } from "lucide-react";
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
import { firstParam, parsePage } from "@/lib/data/search";
import { listReturns, returnStatusCounts, returnSummary, STOCK_DOC_PAGE_SIZE } from "@/lib/data/vehicle-stock";
import { formatDate, formatDateTime, formatMoney, formatRelative, todayIso } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { canUseVehicleStock, RETURN_STATUS } from "@/lib/vehicle-stock-labels";
import { teamHue } from "../deliveries/delivery-table";
import { duration, StockTabs, StockTiles, type StockTile, type StockTone } from "../transfers/stock-ui";

export const metadata: Metadata = { title: "Vehicle returns" };

type Props = PageProps<"/returns">;

const TABS: { value: string; label: string; tone?: StockTone }[] = [
  { value: "pending", label: "Waiting for check", tone: "warning" },
  { value: "posted", label: "Checked", tone: "success" },
  { value: "cancelled", label: "Cancelled", tone: "muted" },
  { value: "all", label: "All" },
];

const STATUS_TONE: Record<string, StockTone> = { draft: "muted", pending: "warning", posted: "success", rejected: "danger", cancelled: "muted" };

/** A return waiting longer than this to be counted is flagged. */
const SLOW_MINUTES = 60;

export default function ReturnsPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Vehicle stock"
        title="End-of-day returns"
        description="At the end of the run everything left on the vehicle comes back. The team says what it brings; Inventory counts it. Any difference is recorded as a discrepancy."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-36 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<ReturnsSkeleton />}>
        <Returns searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const user = await requireUser();
  if (!can(user.role, "transfers.request") && !can(user.role, "returns.manage")) return null;
  return (
    <Link href="/returns/new" className={buttonVariants()}>
      <Undo2 /> Return stock
    </Link>
  );
}

async function Returns({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!canUseVehicleStock(user.role)) return <AccessDenied />;
  const sp = await searchParams;
  const manager = can(user.role, "returns.manage");
  const status = firstParam(sp.status) || (manager ? "pending" : "all");
  const page = parsePage(sp.page);
  const today = todayIso();
  const now = requestTime();
  const [{ rows, total }, counts, s] = await Promise.all([listReturns({ status: status === "all" ? "" : status, page }, user), returnStatusCounts(user), returnSummary(user, today)]);
  const href = (st: string, p = 1) => `/returns?status=${st}${p > 1 ? `&page=${p}` : ""}`;
  const allCount = Object.values(counts).reduce((n, c) => n + c, 0);
  const oldest = s.oldestPendingAt ? (now - s.oldestPendingAt.getTime()) / 60_000 : null;
  const accuracy = s.checked30 ? Math.round((s.clean30 / s.checked30) * 100) : null;

  const tiles: StockTile[] = [
    {
      label: "Waiting for check",
      value: s.pending,
      hint: oldest != null ? `Oldest waiting ${duration(oldest)}` : "Nothing to count",
      icon: Hourglass,
      tone: !s.pending ? "muted" : oldest != null && oldest > SLOW_MINUTES ? "danger" : "warning",
      href: href("pending"),
    },
    { label: "Checked today", value: s.checkedToday, hint: "Returns counted for today", icon: ClipboardCheck, tone: s.checkedToday ? "success" : "muted", href: href("posted") },
    {
      label: "Count accuracy",
      value: accuracy == null ? "—" : `${accuracy}%`,
      hint: s.checked30 ? `${s.clean30} of ${s.checked30} matched · 30 days` : "No checked returns yet",
      icon: Target,
      tone: accuracy == null ? "muted" : accuracy >= 90 ? "success" : accuracy >= 70 ? "warning" : "danger",
    },
    {
      label: "Open discrepancies",
      value: s.openDiscrepancies,
      hint: s.openShortValue ? `${formatMoney(s.openShortValue)} missing` : "Nothing to resolve",
      icon: ShieldAlert,
      tone: s.openDiscrepancies ? "danger" : "muted",
      href: "/returns/discrepancies",
    },
  ];

  return (
    <>
      <StockTiles tiles={tiles} />

      <Card className="animate-in overflow-hidden">
        <StockTabs
          label="Filter by status"
          active={status}
          tabs={TABS.map((t) => ({ key: t.value, href: href(t.value), label: t.label, tone: t.tone, count: t.value === "all" ? allCount : (counts[t.value] ?? 0) }))}
        />

        {rows.length === 0 ? (
          <EmptyState
            icon={status === "pending" ? CircleCheck : PackageOpen}
            title={status === "pending" ? "No returns waiting to be checked" : "No returns here"}
            description={status === "pending" ? "Every vehicle that came back has been counted." : undefined}
          />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Return</TH>
                <TH>Team / vehicle</TH>
                <TH>Declared vs counted</TH>
                <TH>Declared by</TH>
                <TH>Status</TH>
                {manager && (
                  <TH>
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </TR>
            </THead>
            <TBody>
              {rows.map((r, i) => {
                const tone = STATUS_TONE[r.status] ?? "muted";
                const waitMin = r.status === "pending" ? (now - new Date(r.createdAt).getTime()) / 60_000 : null;
                const tookMin = r.status === "posted" && r.checkedAt ? (new Date(r.checkedAt).getTime() - new Date(r.createdAt).getTime()) / 60_000 : null;
                const diff = r.countedQty == null ? null : r.countedQty - r.declaredQty;
                const match = r.status === "posted" ? (r.discrepancies ? "off" : "match") : "open";
                return (
                  <TR key={r.id} className="ldg-row relative" data-tone={tone} style={{ "--i": i } as CSSProperties}>
                    <TD>
                      <div className="grid leading-tight">
                        <Link href={`/returns/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                          {r.number}
                        </Link>
                        <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-subtle">
                          <CalendarClock className="size-3" aria-hidden />
                          {formatDate(r.returnDate)}
                          {r.returnDate === today && (
                            <span className="ldg-when" data-when="today">
                              Today
                            </span>
                          )}
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <div className="grid justify-items-start gap-1">
                        <span className="dlv-team" style={{ "--team-hue": teamHue(r.teamName) } as CSSProperties}>
                          <Truck className="size-3.5" aria-hidden />
                          {r.teamName}
                        </span>
                        <span className="team-plate">{r.registrationNo}</span>
                      </div>
                    </TD>
                    <TD>
                      <div className="ret-count grid w-40 gap-1" data-match={match}>
                        <span className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="text-subtle">
                            {r.products} product{r.products === 1 ? "" : "s"}
                          </span>
                          {r.damagedQty > 0 && <span className="text-[11px] font-semibold text-destructive">{formatQty(r.damagedQty)} damaged</span>}
                        </span>
                        <span className="ret-bars" aria-hidden>
                          <span className="ret-bar" data-kind="declared" />
                          <span className="ret-bar" data-kind="counted" style={{ width: r.countedQty == null ? "0%" : `${r.declaredQty ? Math.min(100, (r.countedQty / r.declaredQty) * 100) : 100}%` }} />
                        </span>
                        <span className="flex justify-between gap-2 text-[11px] text-subtle tabular-nums">
                          <span>Declared {formatQty(r.declaredQty)}</span>
                          <span>{r.countedQty == null ? "Not counted yet" : `Counted ${formatQty(r.countedQty)}${diff ? ` (${diff > 0 ? "+" : "−"}${formatQty(Math.abs(diff))})` : ""}`}</span>
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <div className="flex items-center gap-2">
                        {r.declaredByName && <Avatar name={r.declaredByName} className="size-7 text-[10px]" />}
                        <div className="grid leading-tight">
                          <span className="text-sm font-medium whitespace-nowrap">{r.declaredByName ?? "—"}</span>
                          <span className="text-[11px] whitespace-nowrap text-subtle" title={formatDateTime(r.createdAt)}>
                            {formatRelative(r.createdAt, now)}
                          </span>
                        </div>
                      </div>
                    </TD>
                    <TD>
                      <div className="grid justify-items-start gap-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="ldg-status" data-tone={tone}>
                            <span className="ldg-dot" aria-hidden />
                            {RETURN_STATUS[r.status]?.label ?? r.status}
                          </span>
                          {r.status === "posted" &&
                            (r.discrepancies > 0 ? (
                              <Link href="/returns/discrepancies?status=all" className="ret-flag relative z-10" data-kind="off" title="See discrepancies">
                                <TriangleAlert className="size-3" aria-hidden />
                                {r.discrepancies} · {formatMoney(Math.abs(r.discrepancyValue))}
                              </Link>
                            ) : (
                              <span className="ret-flag" data-kind="match">
                                <CircleCheck className="size-3" aria-hidden /> Matched
                              </span>
                            ))}
                        </span>
                        {waitMin != null && (
                          <span className={cn("ldg-wait", waitMin > SLOW_MINUTES && "is-slow")}>
                            <Hourglass className="size-3" aria-hidden />
                            waiting {duration(waitMin)}
                          </span>
                        )}
                        {tookMin != null && (
                          <span className="text-[11px] whitespace-nowrap text-subtle">
                            checked{r.checkedByName ? ` by ${r.checkedByName}` : ""} · {duration(tookMin)}
                          </span>
                        )}
                      </div>
                    </TD>
                    {manager && (
                      <TD className="text-right">
                        {r.status === "pending" && (
                          <Link href={`/returns/${r.id}`} className={cn(buttonVariants({ size: "sm" }), "relative z-10")}>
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
        {total > 0 && <Pagination page={page} pageSize={STOCK_DOC_PAGE_SIZE} total={total} hrefFor={(p) => href(status, p)} />}
      </Card>
    </>
  );
}

function ReturnsSkeleton() {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <TableSkeleton rows={8} />
    </>
  );
}
