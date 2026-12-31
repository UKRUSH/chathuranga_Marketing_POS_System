import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AlarmClock, CalendarClock, CircleCheck, Coins, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { listPlans, PLAN_PAGE_SIZE, PLAN_TABS, type PlanTab } from "@/lib/data/installments";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { INSTALLMENT_FREQUENCIES, PLAN_STATE } from "@/lib/installment-labels";
import { cn } from "@/lib/utils";
import { StockTabs, StockTiles, type StockTile } from "../../transfers/stock-ui";
import { LiveForm } from "@/components/live-form";

export const metadata: Metadata = { title: "Installments" };

type Props = PageProps<"/payments/installments">;

export default function InstallmentsPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Sales & Money"
        title="Installment plans"
        description="Invoices and delivered orders that customers pay in parts on agreed dates. Set up a plan from the invoice or order page; each payment recorded against it ticks the installments off."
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
        <Plans searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Plans({ searchParams }: Pick<Props, "searchParams">) {
  const { allowed } = await authorize("payments.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const tabParam = firstParam(sp.tab);
  const tab: PlanTab = (PLAN_TABS as readonly string[]).includes(tabParam) ? (tabParam as PlanTab) : "running";
  const q = firstParam(sp.q).slice(0, 80);
  const page = parsePage(sp.page);
  const today = todayIso();
  const { rows, total, counts, overdueValue, remainingValue } = await listPlans({ tab, q, page }, today);

  const href = (t: PlanTab, p = 1) => {
    const params = new URLSearchParams();
    if (t !== "running") params.set("tab", t);
    if (q) params.set("q", q);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/payments/installments?${qs}` : "/payments/installments";
  };

  const tiles: StockTile[] = [
    { label: "Running plans", value: counts.running, hint: "Still being paid", icon: CalendarClock, tone: counts.running ? "primary" : "muted", href: href("running") },
    { label: "Overdue", value: formatMoney(overdueValue), hint: counts.overdue ? `${counts.overdue} plan${counts.overdue === 1 ? "" : "s"} behind` : "Everyone is on time", icon: AlarmClock, tone: counts.overdue ? "danger" : "success", href: href("overdue") },
    { label: "Still to collect", value: formatMoney(remainingValue), hint: "Across running plans", icon: Coins, tone: remainingValue ? "warning" : "muted" },
    { label: "Completed", value: counts.completed, hint: "Fully paid", icon: CircleCheck, tone: counts.completed ? "success" : "muted", href: href("completed") },
  ];

  return (
    <>
      <StockTiles tiles={tiles} />
      <Card className="animate-in overflow-hidden">
        <StockTabs
          label="Filter"
          active={tab}
          tabs={[
            { key: "running", href: href("running"), label: "Running", tone: "primary", count: counts.running },
            { key: "overdue", href: href("overdue"), label: "Overdue", tone: "danger", count: counts.overdue },
            { key: "completed", href: href("completed"), label: "Completed", tone: "success", count: counts.completed },
            { key: "cancelled", href: href("cancelled"), label: "Cancelled", tone: "muted", count: counts.cancelled },
            { key: "all", href: href("all"), label: "All", count: counts.all },
          ]}
        />
        <LiveForm action="/payments/installments" className="flex gap-2 border-b border-border p-4 sm:px-5">
          {tab !== "running" && <input type="hidden" name="tab" value={tab} />}
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input name="q" type="search" defaultValue={q} placeholder="INS no., customer, invoice or order no.…" aria-label="Search plans" className="pl-11" autoComplete="off" />
          </div>
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </LiveForm>
        {rows.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title={tab === "overdue" ? "No overdue installments" : "No installment plans here"}
            description={tab === "running" && !q ? "Open an unpaid invoice or delivered order and choose “Pay in installments”." : undefined}
          />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Plan</TH>
                <TH>Customer</TH>
                <TH>Progress</TH>
                <TH className="text-right">Still to pay</TH>
                <TH>Next / overdue</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map(({ plan, progress: pr, documentNumber, documentHref, customerName, customerCode }) => {
                const st = PLAN_STATE[pr.state];
                const percent = plan.planAmount > 0 ? Math.min(100, Math.round((pr.paidOff / plan.planAmount) * 100)) : 0;
                return (
                  <TR key={plan.id} className="relative">
                    <TD>
                      <div className="grid leading-tight">
                        <Link href={`${documentHref}#installments`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                          {plan.number}
                        </Link>
                        <span className="text-xs whitespace-nowrap text-subtle">
                          {documentNumber} · {INSTALLMENT_FREQUENCIES[plan.frequency].label.toLowerCase()}
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <div className="grid leading-tight">
                        <span className="text-sm font-medium">{customerName}</span>
                        <span className="font-mono text-[11px] text-subtle">{customerCode}</span>
                      </div>
                    </TD>
                    <TD>
                      <div className="grid w-44 gap-1">
                        <span className="h-1.5 overflow-hidden rounded-full bg-foreground/8" aria-hidden>
                          <span className={cn("block h-full rounded-full", pr.state === "overdue" ? "bg-destructive" : pr.state === "completed" ? "bg-success" : "bg-primary")} style={{ width: `${percent}%` }} />
                        </span>
                        <span className="text-[11px] whitespace-nowrap text-subtle tabular-nums">
                          {pr.paidCount} of {pr.count} paid · {formatMoney(pr.paidOff)} of {formatMoney(plan.planAmount)}
                        </span>
                      </div>
                    </TD>
                    <TD className="text-right font-semibold tabular-nums">{pr.remaining > 0.005 && plan.status !== "cancelled" ? formatMoney(pr.remaining) : "—"}</TD>
                    <TD>
                      {plan.status === "cancelled" ? (
                        <span className="text-xs text-subtle">{plan.cancelReason}</span>
                      ) : pr.overdueCount ? (
                        <span className="grid leading-tight">
                          <span className="text-sm font-semibold text-destructive tabular-nums">{formatMoney(pr.overdueAmount)} late</span>
                          <span className="text-[11px] text-subtle">
                            {pr.overdueCount} installment{pr.overdueCount === 1 ? "" : "s"}, since {formatDate(pr.items.find((i) => i.state === "overdue")?.dueDate)}
                          </span>
                        </span>
                      ) : pr.next ? (
                        <span className="grid leading-tight">
                          <span className="text-sm tabular-nums">{formatMoney(pr.next.left)}</span>
                          <span className="text-[11px] text-subtle">
                            #{pr.next.seq} due {pr.next.dueDate === today ? "today" : formatDate(pr.next.dueDate)}
                          </span>
                        </span>
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </TD>
                    <TD>
                      <Badge variant={st.variant}>{st.label}</Badge>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
        {total > 0 && <Pagination page={page} pageSize={PLAN_PAGE_SIZE} total={total} hrefFor={(p) => href(tab, p)} />}
      </Card>
    </>
  );
}
