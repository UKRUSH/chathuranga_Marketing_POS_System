import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, ClipboardList, Gauge, PackageCheck, RotateCcw, Search, SlidersHorizontal, Truck, X, type LucideIcon } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { DELIVERY_PAGE_SIZE, deliveryStatusCounts, deliverySummary, isTeamScoped, listDeliveries, teamOptions, teamProgressToday } from "@/lib/data/delivery";
import { firstParam, parsePage } from "@/lib/data/search";
import type { DeliveryStatus } from "@/lib/db/schema";
import { DELIVERY_STATUS } from "@/lib/delivery-labels";
import { addDaysIso, formatDate, formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DELIVERY_TONE, DeliveryTable, teamHue } from "./delivery-table";
import { LiveForm } from "@/components/live-form";

export const metadata: Metadata = { title: "Deliveries" };

type Props = PageProps<"/deliveries">;

const STATUS_TABS: { value: string; label: string; tone?: DeliveryStatus }[] = [
  { value: "active", label: "To deliver" },
  { value: "assigned", label: DELIVERY_STATUS.assigned.label, tone: "assigned" },
  { value: "out_for_delivery", label: DELIVERY_STATUS.out_for_delivery.label, tone: "out_for_delivery" },
  { value: "delivered", label: DELIVERY_STATUS.delivered.label, tone: "delivered" },
  { value: "partially_delivered", label: DELIVERY_STATUS.partially_delivered.label, tone: "partially_delivered" },
  { value: "failed", label: DELIVERY_STATUS.failed.label, tone: "failed" },
  { value: "cancelled", label: DELIVERY_STATUS.cancelled.label, tone: "cancelled" },
  { value: "all", label: "All" },
];

export default function DeliveriesPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader eyebrow="Operations" title="Deliveries" description="Every order handed to a delivery team, with its outcome. Search by delivery or order number, customer or phone." />
      <Suspense fallback={<DeliveriesSkeleton />}>
        <Deliveries searchParams={searchParams} />
      </Suspense>
    </>
  );
}

type Tone = "primary" | "success" | "warning" | "danger" | "violet" | "muted";

const TONE_ICON: Record<Tone, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
  violet: "bg-[oklch(0.6_0.17_295)]/14 text-[oklch(0.55_0.17_295)]",
  muted: "bg-foreground/6 text-subtle",
};

async function Deliveries({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "delivery.view") && !can(user.role, "delivery.update")) return <AccessDenied />;
  const sp = await searchParams;
  const status = firstParam(sp.status) || "active";
  const scoped = isTeamScoped(user);
  const f = { q: firstParam(sp.q), teamId: scoped ? "" : firstParam(sp.team), from: firstParam(sp.from), to: firstParam(sp.to) };
  const page = parsePage(sp.page);
  const today = todayIso();
  const [{ rows, total }, counts, teams, summary, progress] = await Promise.all([
    listDeliveries({ ...f, status: status === "all" ? "" : status, page }, user),
    deliveryStatusCounts(user),
    scoped ? Promise.resolve([]) : teamOptions(),
    deliverySummary(user, today),
    teamProgressToday(user, today),
  ]);
  const filtered = Boolean(f.q || f.teamId || f.from || f.to);

  const href = (overrides: Record<string, string>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string> = { status: status === "active" ? "" : status, q: f.q, team: f.teamId, from: f.from, to: f.to, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/deliveries?${qs}` : "/deliveries";
  };

  const yesterday = addDaysIso(today, -1);
  const finished = summary.monthDone + summary.monthFailed;
  const successRate = finished ? Math.round((summary.monthDone / finished) * 100) : null;

  const tiles: { label: string; value: string | number; hint: string; icon: LucideIcon; tone: Tone; href?: string }[] = [
    { label: "To deliver", value: summary.active, hint: summary.onTheRoad ? `${summary.onTheRoad} on the road now` : "None on the road", icon: Truck, tone: summary.active ? "violet" : "muted", href: "/deliveries" },
    { label: "Overdue", value: summary.overdue, hint: "Past their delivery date", icon: CalendarClock, tone: summary.overdue ? "danger" : "muted", href: `/deliveries?to=${yesterday}` },
    {
      label: "Today's run",
      value: `${summary.todayDone} / ${summary.todayTotal}`,
      hint: summary.todayValue ? `${formatMoney(summary.todayValue)} handed over` : "Nothing handed over yet",
      icon: PackageCheck,
      tone: summary.todayTotal && summary.todayDone === summary.todayTotal ? "success" : "primary",
      href: `/deliveries?status=all&from=${today}&to=${today}`,
    },
    {
      label: "Success rate",
      value: successRate == null ? "—" : `${successRate}%`,
      hint: finished ? `Last 30 days · ${summary.monthFailed} failed` : "No finished deliveries yet",
      icon: Gauge,
      tone: successRate == null ? "muted" : successRate >= 90 ? "success" : successRate >= 75 ? "warning" : "danger",
      href: summary.monthFailed ? `/deliveries?status=failed&from=${addDaysIso(today, -29)}` : undefined,
    },
  ];

  const presets = [
    { key: "today", label: "Today", from: today, to: today },
    { key: "yesterday", label: "Yesterday", from: yesterday, to: yesterday },
    { key: "week", label: "Last 7 days", from: addDaysIso(today, -6), to: today },
    { key: "overdue", label: "Overdue", from: "", to: yesterday },
  ];
  const teamName = teams.find((t) => t.id === f.teamId)?.name;
  const pills = [
    ...(f.q ? [{ label: `“${f.q}”`, clear: href({ q: "", page: "" }) }] : []),
    ...(teamName ? [{ label: teamName, clear: href({ team: "", page: "" }) }] : []),
    ...(f.from || f.to
      ? [{ label: f.from && f.to ? (f.from === f.to ? formatDate(f.from) : `${formatDate(f.from)} – ${formatDate(f.to)}`) : f.from ? `From ${formatDate(f.from)}` : `Until ${formatDate(f.to)}`, clear: href({ from: "", to: "", page: "" }) }]
      : []),
  ];
  const from = total === 0 ? 0 : (page - 1) * DELIVERY_PAGE_SIZE + 1;
  const to = Math.min(total, page * DELIVERY_PAGE_SIZE);

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => {
          const body = (
            <>
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-subtle">{t.label}</span>
                <span className={cn("flex size-8 items-center justify-center rounded-lg", TONE_ICON[t.tone])} aria-hidden>
                  <t.icon className="size-4" />
                </span>
              </span>
              <span className="truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{t.value}</span>
              <span className="truncate text-xs text-subtle">{t.hint}</span>
            </>
          );
          return t.href ? (
            <Link key={t.label} href={t.href} className="dlv-tile dlv-tile-link surface grid gap-1.5 rounded-xl p-4" data-tone={t.tone}>
              {body}
            </Link>
          ) : (
            <div key={t.label} className="dlv-tile surface grid gap-1.5 rounded-xl p-4" data-tone={t.tone}>
              {body}
            </div>
          );
        })}
      </div>

      {progress.length > 0 && (
        <section aria-label="Today by team" className="surface grid gap-4 rounded-xl p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold">Today by team</h2>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-subtle">
              {(["done", "road", "waiting", "failed"] as const).map((k) => (
                <li key={k} className="dlv-legend inline-flex items-center gap-1.5" data-kind={k}>
                  <span className="dlv-legend-dot" aria-hidden />
                  {k === "done" ? "Delivered" : k === "road" ? "On the road" : k === "waiting" ? "Waiting" : "Failed"}
                </li>
              ))}
            </ul>
          </div>
          <ul className="grid gap-3 md:grid-cols-2">
            {progress.map((p) => {
              const waiting = Math.max(0, p.total - p.done - p.failed - p.onTheRoad);
              const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
              const body = (
                <>
                  <span className="flex items-center justify-between gap-3">
                    <span className="inline-flex min-w-0 items-center gap-2 font-semibold">
                      <span className="dlv-team-dot" aria-hidden />
                      <span className="truncate">{p.teamName}</span>
                    </span>
                    <span className="shrink-0 text-xs text-subtle tabular-nums">
                      <strong className="text-sm font-bold text-foreground">{p.done}</strong> / {p.total} done · {pct}%
                    </span>
                  </span>
                  <span className="dlv-progress" role="img" aria-label={`${p.done} delivered, ${p.onTheRoad} on the road, ${waiting} waiting, ${p.failed} failed`}>
                    {p.done > 0 && <span data-kind="done" style={{ flexGrow: p.done }} />}
                    {p.onTheRoad > 0 && <span data-kind="road" style={{ flexGrow: p.onTheRoad }} />}
                    {waiting > 0 && <span data-kind="waiting" style={{ flexGrow: waiting }} />}
                    {p.failed > 0 && <span data-kind="failed" style={{ flexGrow: p.failed }} />}
                  </span>
                  <span className="flex flex-wrap justify-between gap-x-3 text-[11px] text-subtle">
                    <span>
                      {p.onTheRoad ? `${p.onTheRoad} on the road` : waiting ? `${waiting} waiting to go out` : p.failed ? `${p.failed} failed` : "Run complete"}
                    </span>
                    <span className="tabular-nums">{formatMoney(p.value)} delivered</span>
                  </span>
                </>
              );
              return (
                <li key={p.teamId} style={{ "--team-hue": teamHue(p.teamName) } as CSSProperties}>
                  {scoped ? (
                    <div className="dlv-team-card grid gap-2 rounded-lg p-3">{body}</div>
                  ) : (
                    <Link href={`/deliveries?status=all&team=${p.teamId}&from=${today}&to=${today}`} className="dlv-team-card dlv-team-card-link grid gap-2 rounded-lg p-3">
                      {body}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <Card className="animate-in overflow-hidden">
        <nav aria-label="Filter by status" className="flex flex-wrap items-center gap-1.5 border-b border-border p-4 sm:px-5">
          {STATUS_TABS.map((t, i) => (
            <span key={t.value} className="contents">
              {(i === 1 || i === STATUS_TABS.length - 1) && <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />}
              <Link
                href={href({ status: t.value === "active" ? "" : t.value, page: "" })}
                aria-current={status === t.value ? "page" : undefined}
                className="dlv-tab"
                data-tone={t.tone ? DELIVERY_TONE[t.tone] : undefined}
                data-active={status === t.value ? "" : undefined}
              >
                {t.tone && <span className="dlv-status-dot" aria-hidden />}
                {t.label}
                {t.value !== "all" && (counts[t.value] ?? 0) > 0 && <span className="dlv-tab-count">{counts[t.value]}</span>}
              </Link>
            </span>
          ))}
        </nav>

        <LiveForm action="/deliveries" className={cn("dlv-toolbar grid grid-cols-2 gap-3 border-b border-border p-4 sm:p-5", scoped ? "xl:grid-cols-[1.4fr_0.8fr_0.8fr_auto]" : "xl:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto]")}>
          {status !== "active" && <input type="hidden" name="status" value={status} />}
          <div className={cn("col-span-2 grid gap-1.5", !scoped && "md:col-span-1")}>
            <Label htmlFor="dq" className="text-xs">
              Search
            </Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input id="dq" name="q" type="search" defaultValue={f.q} placeholder="DLV / ORD no., customer, phone…" className="pl-11" autoComplete="off" />
            </div>
          </div>
          {!scoped && (
            <div className="col-span-2 grid gap-1.5 md:col-span-1">
              <Label htmlFor="dteam" className="text-xs">
                Team
              </Label>
              <Select id="dteam" name="team" defaultValue={f.teamId}>
                <option value="">All teams</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="dfrom" className="text-xs">
              From
            </Label>
            <Input id="dfrom" name="from" type="date" defaultValue={f.from} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="dto" className="text-xs">
              To
            </Label>
            <Input id="dto" name="to" type="date" defaultValue={f.to} />
          </div>
          <div className="col-span-2 flex items-end gap-2 xl:col-span-1">
            <Button type="submit" variant="secondary" className="h-10 flex-1 xl:flex-none">
              <SlidersHorizontal /> Apply
            </Button>
            {filtered && (
              <Link href={href({ q: "", team: "", from: "", to: "", page: "" })} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
                <RotateCcw />
              </Link>
            )}
          </div>
          <div className={cn("col-span-2 flex flex-wrap items-center gap-1.5", scoped ? "xl:col-span-4" : "xl:col-span-5")}>
            <span className="mr-1 text-xs font-semibold text-subtle">Date:</span>
            {presets.map((p) => {
              const on = f.from === p.from && f.to === p.to;
              return (
                <Link
                  key={p.key}
                  href={href({ from: on ? "" : p.from, to: on ? "" : p.to, page: "" })}
                  className="dlv-preset"
                  data-kind={p.key}
                  data-active={on ? "" : undefined}
                  aria-current={on ? "true" : undefined}
                >
                  {p.label}
                  {p.key === "overdue" && summary.overdue > 0 && <span className="dlv-tab-count">{summary.overdue}</span>}
                </Link>
              );
            })}
          </div>
        </LiveForm>

        {total > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-subtle sm:px-5">
            <span>
              Showing <strong className="font-semibold text-foreground tabular-nums">{from}</strong>–<strong className="font-semibold text-foreground tabular-nums">{to}</strong> of{" "}
              <strong className="font-semibold text-foreground tabular-nums">{total}</strong> deliveries · latest date first
            </span>
            {pills.map((p) => (
              <Link key={p.label} href={p.clear} className="dlv-filter-pill" title="Remove filter">
                {p.label} <X className="size-3" aria-hidden />
                <span className="sr-only">Remove filter</span>
              </Link>
            ))}
          </div>
        )}

        {rows.length === 0 ? (
          <EmptyState
            icon={PackageCheck}
            title={filtered ? "No deliveries match" : status === "active" ? "Nothing waiting to be delivered" : "No deliveries here"}
            description={!filtered && status === "active" && can(user.role, "delivery.manage") ? "Give confirmed orders to a team from Assign orders." : filtered ? "Try other filters or another status." : undefined}
            action={
              filtered ? (
                <Link href={href({ q: "", team: "", from: "", to: "", page: "" })} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <RotateCcw /> Clear filters
                </Link>
              ) : status === "active" && can(user.role, "delivery.manage") ? (
                <Link href="/deliveries/assign" className={buttonVariants({ size: "sm" })}>
                  <ClipboardList /> Assign orders
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="pt-3">
            <DeliveryTable rows={rows} showTeam={!scoped} today={today} />
          </div>
        )}
        {total > 0 && <Pagination page={page} pageSize={DELIVERY_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p > 1 ? String(p) : "" })} />}
      </Card>
    </>
  );
}

function DeliveriesSkeleton() {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <TableSkeleton rows={10} />
    </>
  );
}
