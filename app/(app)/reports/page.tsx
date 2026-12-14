import { Suspense } from "react";
import type { Metadata } from "next";
import { BarChart3, Boxes, Gauge, Wallet } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser, type CurrentUser } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { deliverySummary, isTeamScoped } from "@/lib/data/delivery";
import { inventorySummary } from "@/lib/data/inventory";
import { paymentSummary } from "@/lib/data/payments";
import { salesSummary } from "@/lib/data/pos";
import { addDaysIso, formatMoney, todayIso } from "@/lib/format";
import { reportsFor, SECTIONS } from "@/lib/reports";
import { StockTiles, type StockTile } from "../transfers/stock-ui";
import { ReportHub, type QuickRange } from "./report-hub";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader
        eyebrow="Sales & Money"
        title="Reports"
        description="Pick a report, choose the dates, and download it as Excel, CSV or PDF. Every report shows the same numbers on screen and in the download."
      />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-[104px] rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-96 rounded-xl" />
          </div>
        }
      >
        <Hub />
      </Suspense>
    </div>
  );
}

/** "This month at a glance": one tile per area the user may see, each opening the matching report. */
async function glance(user: CurrentUser, today: string, allowed: Set<string>): Promise<StockTile[]> {
  const monthFrom = `${today.slice(0, 7)}-01`;
  const range = `?from=${monthFrom}&to=${today}`;
  const [sales, pay, stock, dlv] = await Promise.all([
    can(user.role, "sales.view") ? salesSummary(today, user) : null,
    can(user.role, "payments.view") || can(user.role, "payments.collect") ? paymentSummary(user, today) : null,
    can(user.role, "inventory.view") && canSeeCost(user.role) ? inventorySummary() : null,
    can(user.role, "delivery.view") || can(user.role, "delivery.update") ? deliverySummary(user, today) : null,
  ]);
  const tiles: StockTile[] = [];
  if (sales) tiles.push({ label: "POS sales · this month", value: formatMoney(sales.monthValue), hint: `${formatMoney(sales.todayValue)} today`, icon: BarChart3, tone: "primary", href: `/reports/sales-summary${range}` });
  if (pay) tiles.push({ label: "Collected · this month", value: formatMoney(pay.monthValue), hint: pay.pendingCount ? `${formatMoney(pay.pendingValue)} awaiting verification` : "Nothing awaiting verification", icon: Wallet, tone: "success", href: `/reports/collections${range}` });
  if (stock) tiles.push({ label: "Stock value", value: formatMoney(stock.value), hint: `${stock.low} low · ${stock.out} out of stock`, icon: Boxes, tone: stock.out ? "warning" : "muted", href: "/reports/stock-on-hand" });
  if (dlv) {
    const done = dlv.monthDone + dlv.monthFailed;
    const rate = done ? Math.round((dlv.monthDone / done) * 100) : null;
    tiles.push({
      label: "Delivery success · 30 days",
      value: rate == null ? "—" : `${rate}%`,
      hint: done ? `${dlv.monthDone} delivered · ${dlv.monthFailed} failed` : "No finished deliveries",
      icon: Gauge,
      tone: rate == null ? "muted" : rate >= 90 ? "success" : rate >= 75 ? "warning" : "danger",
      href: `/reports/delivery-performance?from=${addDaysIso(today, -29)}&to=${today}`,
    });
  }
  // Only link to reports this user may open.
  return tiles.map((t) => (t.href && !allowed.has(t.href.split("?")[0].replace("/reports/", "")) ? { ...t, href: undefined } : t));
}

async function Hub() {
  const user = await requireUser();
  const reports = reportsFor(user);
  if (!reports.length) return <AccessDenied message="Reports aren't part of your role." />;
  const today = todayIso();
  const tiles = await glance(user, today, new Set(reports.map((r) => r.slug)));
  const ranges: QuickRange[] = [
    { key: "7", label: "7 days", from: addDaysIso(today, -6), to: today },
    { key: "30", label: "30 days", from: addDaysIso(today, -29), to: today },
    { key: "month", label: "This month", from: `${today.slice(0, 7)}-01`, to: today },
  ];

  return (
    <div className="grid gap-6">
      {tiles.length > 0 && (
        <section aria-label="This month at a glance" className="grid gap-2">
          <h2 className="text-xs font-semibold tracking-wide text-subtle uppercase">At a glance</h2>
          <StockTiles tiles={tiles} />
        </section>
      )}
      {isTeamScoped(user) && <p className="text-sm text-subtle">You see your own team&apos;s figures in every report.</p>}
      <ReportHub
        reports={reports.map((r) => ({ slug: r.slug, title: r.title, description: r.description, section: r.section, snapshot: !!r.snapshot, days: r.defaults?.days ?? null }))}
        sections={SECTIONS}
        ranges={ranges}
      />
    </div>
  );
}
