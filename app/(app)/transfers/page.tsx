import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, CheckCheck, Hourglass, PackagePlus, Timer, Truck, XCircle } from "lucide-react";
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
import { listTransfers, STOCK_DOC_PAGE_SIZE, transferStatusCounts, transferSummary } from "@/lib/data/vehicle-stock";
import { addDaysIso, formatDate, formatDateTime, formatRelative, todayIso } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { canUseVehicleStock, LOADING_STATUS } from "@/lib/vehicle-stock-labels";
import { teamHue } from "../deliveries/delivery-table";
import { duration, StockTabs, StockTiles, type StockTile, type StockTone } from "./stock-ui";

export const metadata: Metadata = { title: "Vehicle loading" };

type Props = PageProps<"/transfers">;

const TABS: { value: string; label: string; tone?: StockTone }[] = [
  { value: "pending", label: "Waiting for approval", tone: "warning" },
  { value: "posted", label: "Loaded", tone: "success" },
  { value: "rejected", label: "Rejected", tone: "danger" },
  { value: "cancelled", label: "Cancelled", tone: "muted" },
  { value: "all", label: "All" },
];

const STATUS_TONE: Record<string, string> = { draft: "muted", pending: "warning", posted: "success", rejected: "danger", cancelled: "muted" };

/** A pending request older than this is flagged as slow. */
const SLOW_MINUTES = 60;

export default function TransfersPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Vehicle stock"
        title="Vehicle loading"
        description="Each morning the team leader asks for the day's stock — the goods for its orders plus extra stock to sell. Inventory approves and the stock moves onto the vehicle."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-40 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<TransfersSkeleton />}>
        <Transfers searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const user = await requireUser();
  if (!can(user.role, "transfers.request")) return null;
  return (
    <Link href="/transfers/new" className={buttonVariants()}>
      <PackagePlus /> Request loading
    </Link>
  );
}

async function Transfers({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!canUseVehicleStock(user.role)) return <AccessDenied />;
  const sp = await searchParams;
  const approver = can(user.role, "transfers.approve");
  const status = firstParam(sp.status) || (approver ? "pending" : "all");
  const page = parsePage(sp.page);
  const today = todayIso();
  const now = requestTime();
  const [{ rows, total }, counts, s] = await Promise.all([
    listTransfers({ status: status === "all" ? "" : status, page }, user),
    transferStatusCounts(user),
    transferSummary(user, today),
  ]);
  const href = (st: string, p = 1) => `/transfers?status=${st}${p > 1 ? `&page=${p}` : ""}`;
  const allCount = Object.values(counts).reduce((n, c) => n + c, 0);
  const oldestMinutes = s.oldestPendingAt ? (now - s.oldestPendingAt.getTime()) / 60_000 : null;
  const rejectRate = s.decided30 ? Math.round((s.rejected30 / s.decided30) * 100) : null;

  const tiles: StockTile[] = [
    {
      label: "Waiting for approval",
      value: s.pending,
      hint: oldestMinutes != null ? `Oldest waiting ${duration(oldestMinutes)}` : "Nothing waiting",
      icon: Hourglass,
      tone: !s.pending ? "muted" : oldestMinutes != null && oldestMinutes > SLOW_MINUTES ? "danger" : "warning",
      href: href("pending"),
    },
    { label: "Loaded for today", value: `${s.loadedToday} / ${s.forToday}`, hint: s.forToday ? "Approved of today's requests" : "No loading for today yet", icon: Truck, tone: s.forToday && s.loadedToday === s.forToday ? "success" : "primary", href: href("posted") },
    { label: "Approval time", value: s.avgApprovalMinutes == null ? "—" : duration(s.avgApprovalMinutes), hint: "Average, last 30 days", icon: Timer, tone: s.avgApprovalMinutes == null ? "muted" : s.avgApprovalMinutes > SLOW_MINUTES ? "warning" : "success" },
    { label: "Rejected", value: s.rejected30, hint: rejectRate == null ? "Last 30 days" : `${rejectRate}% of decisions, last 30 days`, icon: XCircle, tone: s.rejected30 ? "danger" : "muted", href: href("rejected") },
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
            icon={status === "pending" ? CheckCheck : Truck}
            title={status === "pending" ? "Nothing waiting for approval" : "No loadings here"}
            description={status === "pending" ? "Every loading request has been dealt with." : undefined}
            action={
              can(user.role, "transfers.request") ? (
                <Link href="/transfers/new" className={buttonVariants({ size: "sm" })}>
                  <PackagePlus /> Request loading
                </Link>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Loading</TH>
                <TH>Team / vehicle</TH>
                <TH className="w-48">Goods</TH>
                <TH>Requested</TH>
                <TH>Status</TH>
                {approver && (
                  <TH className="w-24">
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </TR>
            </THead>
            <TBody>
              {rows.map((r, i) => {
                const tone = STATUS_TONE[r.status] ?? "muted";
                const totalQty = r.orderQty + r.extraQty;
                const waitMin = r.status === "pending" ? (now - new Date(r.createdAt).getTime()) / 60_000 : null;
                const tookMin = r.decidedAt && (r.status === "posted" || r.status === "rejected") ? (new Date(r.decidedAt).getTime() - new Date(r.createdAt).getTime()) / 60_000 : null;
                const forLabel = r.loadDate === today ? "Today" : r.loadDate === addDaysIso(today, 1) ? "Tomorrow" : null;
                return (
                  <TR key={r.id} className="ldg-row relative" data-tone={tone} style={{ "--i": i } as CSSProperties}>
                    <TD>
                      <div className="grid leading-tight">
                        <Link href={`/transfers/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                          {r.number}
                        </Link>
                        <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-subtle">
                          <CalendarClock className="size-3" aria-hidden />
                          for {formatDate(r.loadDate)}
                          {forLabel && <span className="ldg-when" data-when={forLabel.toLowerCase()}>{forLabel}</span>}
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
                      <div className="grid w-44 gap-1">
                        <span className="flex justify-between gap-2 text-xs">
                          <span>
                            <strong className="font-semibold tabular-nums">{r.orders}</strong> <span className="text-subtle">order{r.orders === 1 ? "" : "s"}</span>
                          </span>
                          <span>
                            <strong className="font-semibold tabular-nums">{r.products}</strong> <span className="text-subtle">product{r.products === 1 ? "" : "s"}</span>
                          </span>
                        </span>
                        <span className="ldg-mix" aria-hidden>
                          {r.orderQty > 0 && <span data-kind="orders" style={{ flexGrow: r.orderQty }} />}
                          {r.extraQty > 0 && <span data-kind="extra" style={{ flexGrow: r.extraQty }} />}
                        </span>
                        <span className="text-[11px] text-subtle tabular-nums">
                          {totalQty ? `${formatQty(r.orderQty)} for orders · ${formatQty(r.extraQty)} extra` : "No quantities"}
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <div className="flex items-center gap-2">
                        {r.requestedByName && <Avatar name={r.requestedByName} className="size-7 text-[10px]" />}
                        <div className="grid leading-tight">
                          <span className="text-sm font-medium whitespace-nowrap">{r.requestedByName ?? "—"}</span>
                          <span className="text-[11px] whitespace-nowrap text-subtle" title={formatDateTime(r.createdAt)}>
                            {formatRelative(r.createdAt, now)}
                          </span>
                        </div>
                      </div>
                    </TD>
                    <TD>
                      <div className="grid justify-items-start gap-1">
                        <span className="ldg-status" data-tone={tone}>
                          <span className="ldg-dot" aria-hidden />
                          {LOADING_STATUS[r.status]?.label ?? r.status}
                        </span>
                        {waitMin != null && (
                          <span className={cn("ldg-wait", waitMin > SLOW_MINUTES && "is-slow")}>
                            <Hourglass className="size-3" aria-hidden />
                            waiting {duration(waitMin)}
                          </span>
                        )}
                        {tookMin != null && (
                          <span className="text-[11px] whitespace-nowrap text-subtle">
                            {r.status === "posted" ? "approved" : "rejected"}
                            {r.decidedByName ? ` by ${r.decidedByName}` : ""} · {duration(tookMin)}
                          </span>
                        )}
                      </div>
                    </TD>
                    {approver && (
                      <TD className="text-right">
                        {r.status === "pending" && (
                          <Link href={`/transfers/${r.id}`} className={cn(buttonVariants({ size: "sm" }), "relative z-10")}>
                            Review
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

function TransfersSkeleton() {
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
