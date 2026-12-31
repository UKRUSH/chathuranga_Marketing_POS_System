import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Activity, LogIn, PencilLine, RotateCcw, ScrollText, Search, ShieldAlert, SlidersHorizontal, X } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { AuditList } from "@/components/audit-list";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { AUDIT_ACTION_GROUPS } from "@/lib/audit";
import { authorize } from "@/lib/auth/dal";
import { AUDIT_PAGE_SIZE, auditActors, auditSummary, listAuditLogs } from "@/lib/data/audit";
import { firstParam, parsePage } from "@/lib/data/search";
import { addDaysIso, formatDate, formatRelative, todayIso } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { StockTiles, type StockTile } from "../transfers/stock-ui";
import { LiveForm } from "@/components/live-form";

export const metadata: Metadata = { title: "Audit Log" };

const dayShort = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });

export default function AuditLogsPage({ searchParams }: PageProps<"/audit-logs">) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Administration"
        title="Audit log"
        description="A permanent record of sign-ins, security events and every change made in the system — who, what, when, from which device."
      />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-[104px] rounded-xl" />
              ))}
            </div>
            <TableSkeleton rows={10} />
          </div>
        }
      >
        <AuditContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AuditContent({ searchParams }: Pick<PageProps<"/audit-logs">, "searchParams">) {
  const { allowed } = await authorize("audit.view");
  if (!allowed) return <AccessDenied />;

  const sp = await searchParams;
  const filters = {
    group: firstParam(sp.group),
    userId: firstParam(sp.user),
    from: firstParam(sp.from),
    to: firstParam(sp.to),
    q: firstParam(sp.q),
    page: parsePage(sp.page),
  };
  const today = todayIso();
  const now = requestTime();
  const [{ rows, total }, actors, s] = await Promise.all([listAuditLogs(filters), auditActors(), auditSummary(today)]);
  const filtered = Boolean(filters.group || filters.userId || filters.from || filters.to || filters.q);

  const href = (over: Partial<Record<"q" | "group" | "user" | "from" | "to", string>> & { page?: number } = {}) => {
    const m = { q: filters.q, group: filters.group, user: filters.userId, from: filters.from, to: filters.to, ...over };
    const params = new URLSearchParams();
    for (const k of ["q", "group", "user", "from", "to"] as const) if (m[k]) params.set(k, m[k]!);
    if (over.page && over.page > 1) params.set("page", String(over.page));
    const qs = params.toString();
    return qs ? `/audit-logs?${qs}` : "/audit-logs";
  };

  const tiles: StockTile[] = [
    { label: "Events today", value: String(s.eventsToday), hint: `${s.peopleToday} ${s.peopleToday === 1 ? "person" : "people"} active · ${s.total.toLocaleString("en")} recorded in all`, icon: Activity, tone: "primary", href: `/audit-logs?from=${today}&to=${today}` },
    { label: "Sign-ins today", value: String(s.signInsToday), hint: s.failedToday ? `${s.failedToday} failed attempt${s.failedToday === 1 ? "" : "s"}` : "No failed attempts", icon: LogIn, tone: s.failedToday ? "warning" : "success", href: `/audit-logs?group=auth&from=${today}&to=${today}` },
    {
      label: "Security alerts · 7 days",
      value: String(s.alerts7),
      hint: s.alerts7 ? `${s.locked7} lock-out${s.locked7 === 1 ? "" : "s"} · last ${s.lastAlert ? formatRelative(s.lastAlert.at, now) : "—"}` : "No failed sign-ins or lock-outs",
      icon: ShieldAlert,
      tone: s.locked7 ? "danger" : s.alerts7 ? "warning" : "success",
      href: `/audit-logs?group=auth&from=${addDaysIso(today, -6)}&to=${today}`,
    },
    { label: "Changes today", value: String(s.changesToday), hint: "Records created or edited", icon: PencilLine, tone: "muted", href: `/audit-logs?from=${today}&to=${today}` },
  ];

  // 14-day activity: one column per day, red cap for failed sign-ins / lock-outs.
  const byDay = new Map(s.days.map((d) => [d.day, d]));
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = addDaysIso(today, i - 13);
    const x = byDay.get(d);
    return { day: d, total: x?.total ?? 0, alerts: x?.alerts ?? 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.total));
  const groupMax = Math.max(1, ...s.groups.map((g) => g.n));

  const presets = [
    { key: "today", label: "Today", from: today, to: today },
    { key: "yesterday", label: "Yesterday", from: addDaysIso(today, -1), to: addDaysIso(today, -1) },
    { key: "7", label: "Last 7 days", from: addDaysIso(today, -6), to: today },
    { key: "30", label: "Last 30 days", from: addDaysIso(today, -29), to: today },
  ];
  const actorName = actors.find((a) => a.id === filters.userId)?.name;
  const pills = [
    ...(filters.q ? [{ label: `“${filters.q}”`, clear: href({ q: "" }) }] : []),
    ...(filters.group && AUDIT_ACTION_GROUPS[filters.group] ? [{ label: AUDIT_ACTION_GROUPS[filters.group].label, clear: href({ group: "" }) }] : []),
    ...(actorName ? [{ label: `By ${actorName}`, clear: href({ user: "" }) }] : []),
    ...(filters.from || filters.to
      ? [
          {
            label: filters.from && filters.to ? (filters.from === filters.to ? formatDate(filters.from) : `${formatDate(filters.from)} – ${formatDate(filters.to)}`) : filters.from ? `From ${formatDate(filters.from)}` : `Until ${formatDate(filters.to)}`,
            clear: href({ from: "", to: "" }),
          },
        ]
      : []),
  ];

  return (
    <div className="grid gap-6">
      <StockTiles tiles={tiles} />

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <section aria-label="Activity, last 14 days" className="surface grid content-start gap-3 rounded-xl p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">Activity · last 14 days</h2>
            <span className="flex gap-3 text-[11px] text-subtle">
              <span className="inline-flex items-center gap-1.5">
                <span className="aud-key" data-kind="events" /> Events
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="aud-key" data-kind="alerts" /> Failed sign-ins
              </span>
            </span>
          </div>
          <div className="aud-chart" role="img" aria-label="Events per day for the last 14 days">
            {days.map((d, i) => (
              <Link
                key={d.day}
                href={`/audit-logs?from=${d.day}&to=${d.day}`}
                className="aud-col"
                title={`${formatDate(d.day)}: ${d.total} event${d.total === 1 ? "" : "s"}${d.alerts ? `, ${d.alerts} failed sign-in${d.alerts === 1 ? "" : "s"}` : ""}`}
                data-active={filters.from === d.day && filters.to === d.day ? "" : undefined}
              >
                <span className="aud-bar" style={{ "--h": `${(d.total / max) * 100}%`, "--a": `${d.total ? (d.alerts / d.total) * 100 : 0}%`, "--i": i } as CSSProperties} />
                <span className="aud-tick" data-minor={i % 4 === 1 || i === 13 ? undefined : ""}>{i % 2 === 1 || i === 13 ? (d.day === today ? "Today" : dayShort.format(new Date(`${d.day}T00:00:00Z`))) : ""}</span>
              </Link>
            ))}
          </div>
        </section>

        <section aria-label="Most common events, last 30 days" className="surface grid content-start gap-3 rounded-xl p-4 sm:p-5">
          <h2 className="text-sm font-semibold">Most common · last 30 days</h2>
          {s.groups.length === 0 ? (
            <p className="text-sm text-subtle">Nothing recorded in the last 30 days.</p>
          ) : (
            <ul className="grid gap-2">
              {s.groups.map((g) => (
                <li key={g.group}>
                  <Link href={href({ group: filters.group === g.group ? "" : g.group, page: 1 })} className="aud-group grid gap-1 rounded-lg px-2 py-1.5" data-active={filters.group === g.group ? "" : undefined}>
                    <span className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-medium">{AUDIT_ACTION_GROUPS[g.group].label}</span>
                      <span className="text-xs text-subtle tabular-nums">{g.n}</span>
                    </span>
                    <span className="aud-group-bar" aria-hidden>
                      <span style={{ width: `${(g.n / groupMax) * 100}%` }} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Card className="animate-in overflow-hidden">
        <LiveForm action="/audit-logs" className="aud-toolbar grid grid-cols-2 gap-3 border-b border-border p-4 sm:p-5 xl:grid-cols-[1.4fr_1fr_1fr_0.8fr_0.8fr_auto]">
          <div className="col-span-2 grid gap-1.5 xl:col-span-1">
            <Label htmlFor="q" className="text-xs">
              Search
            </Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input id="q" name="q" type="search" defaultValue={filters.q} placeholder="Text, person or IP…" className="pl-11" autoComplete="off" />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="group" className="text-xs">
              Event type
            </Label>
            <Select id="group" name="group" defaultValue={filters.group}>
              <option value="">All events</option>
              {Object.entries(AUDIT_ACTION_GROUPS).map(([key, g]) => (
                <option key={key} value={key}>
                  {g.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="user" className="text-xs">
              Done by
            </Label>
            <Select id="user" name="user" defaultValue={filters.userId}>
              <option value="">Anyone</option>
              {actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} (@{a.username})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="from" className="text-xs">
              From
            </Label>
            <Input id="from" name="from" type="date" max={today} defaultValue={filters.from} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="to" className="text-xs">
              To
            </Label>
            <Input id="to" name="to" type="date" max={today} defaultValue={filters.to} />
          </div>
          <div className="col-span-2 flex items-end gap-2 xl:col-span-1">
            <Button type="submit" variant="secondary" className="h-10 flex-1 xl:flex-none">
              <SlidersHorizontal /> Apply
            </Button>
            {filtered && (
              <Link href="/audit-logs" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
                <RotateCcw />
              </Link>
            )}
          </div>
          <div className="col-span-2 flex flex-wrap items-center gap-1.5 xl:col-span-6">
            <span className="mr-1 text-xs font-semibold text-subtle">When:</span>
            {presets.map((p) => {
              const on = filters.from === p.from && filters.to === p.to;
              return (
                <Link key={p.key} href={href({ from: on ? "" : p.from, to: on ? "" : p.to })} className="sal-preset" data-active={on ? "" : undefined} aria-current={on ? "true" : undefined}>
                  {p.label}
                </Link>
              );
            })}
          </div>
        </LiveForm>

        {total > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 text-sm text-subtle sm:px-5">
            <span>
              <strong className="font-semibold text-foreground tabular-nums">{total.toLocaleString("en")}</strong> event{total === 1 ? "" : "s"} · newest first
            </span>
            {pills.map((p) => (
              <Link key={p.label} href={p.clear} className="sal-pill" title="Remove filter">
                {p.label} <X className="size-3" aria-hidden />
              </Link>
            ))}
          </div>
        )}

        {rows.length === 0 ? (
          <EmptyState
            icon={ScrollText}
            title={filtered ? "No events match these filters" : "No events recorded yet"}
            description={filtered ? "Widen the date range or clear the filters." : undefined}
            action={
              filtered ? (
                <Link href="/audit-logs" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <RotateCcw /> Clear filters
                </Link>
              ) : undefined
            }
          />
        ) : (
          <AuditList entries={rows} byDay now={now} />
        )}

        {total > 0 && <Pagination page={filters.page} pageSize={AUDIT_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p })} />}
      </Card>
    </div>
  );
}
