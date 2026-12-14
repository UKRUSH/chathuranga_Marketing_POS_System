import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, CircleMinus, CirclePlus, Clock, PackageSearch, Scale, Truck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { firstParam, parsePage } from "@/lib/data/search";
import { discrepancySummary, listDiscrepancies, STOCK_DOC_PAGE_SIZE, teamPeople } from "@/lib/data/vehicle-stock";
import { formatDate, formatMoney } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { canUseVehicleStock, DISCREPANCY_RESOLUTIONS } from "@/lib/vehicle-stock-labels";
import { teamHue } from "../../deliveries/delivery-table";
import { duration, StockTabs, StockTiles, type StockTile } from "../../transfers/stock-ui";
import { ResolveButton } from "./resolve-button";

export const metadata: Metadata = { title: "Stock discrepancies" };

type Props = PageProps<"/returns/discrepancies">;

/** Open longer than this (days) is flagged as overdue for a decision. */
const STALE_DAYS = 3;

export default function DiscrepanciesPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Vehicle stock"
        title="Stock discrepancies"
        description="Differences between what a vehicle should have brought back and what Inventory counted. Decide each one: write off, charge the responsible person, or record it as found."
      />
      <Suspense fallback={<DiscrepanciesSkeleton />}>
        <Discrepancies searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Discrepancies({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!canUseVehicleStock(user.role)) return <AccessDenied />;
  const sp = await searchParams;
  const status = firstParam(sp.status);
  const page = parsePage(sp.page);
  const now = requestTime();
  const [{ rows, total, totals }, s] = await Promise.all([listDiscrepancies({ status, page }, user), discrepancySummary(user)]);
  const manage = can(user.role, "returns.manage");
  const teamIds = manage ? [...new Set(rows.filter((r) => !r.discrepancy.resolvedAt).map((r) => r.discrepancy.teamId))] : [];
  const peopleByTeam = new Map(await Promise.all(teamIds.map(async (id) => [id, await teamPeople(id)] as const)));
  const href = (st: string, p = 1) => {
    const params = new URLSearchParams();
    if (st) params.set("status", st);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/returns/discrepancies?${qs}` : "/returns/discrepancies";
  };

  const oldestDays = s.oldestOpenAt ? (now - s.oldestOpenAt.getTime()) / 86_400_000 : null;
  const settled30 = s.writtenOff30 + s.charged30 + s.found30;

  const tiles: StockTile[] = [
    {
      label: "Open",
      value: totals.open,
      hint: oldestDays != null ? `Oldest open ${duration(oldestDays * 24 * 60)}` : "Nothing to decide",
      icon: Clock,
      tone: !totals.open ? "success" : oldestDays != null && oldestDays > STALE_DAYS ? "danger" : "warning",
      href: href(""),
    },
    { label: "Missing stock", value: formatMoney(s.openShortValue), hint: `${s.openShort} open shortage${s.openShort === 1 ? "" : "s"}`, icon: CircleMinus, tone: s.openShort ? "danger" : "muted", href: href("") },
    { label: "Extra stock", value: formatMoney(s.openSurplusValue), hint: `${s.openSurplus} open surplus${s.openSurplus === 1 ? "" : "es"}`, icon: CirclePlus, tone: s.openSurplus ? "primary" : "muted", href: href("") },
    { label: "Resolved · 30 days", value: s.resolved30, hint: s.resolvedTotal ? `${s.resolvedTotal} resolved in total` : "None resolved yet", icon: CircleCheck, tone: s.resolved30 ? "success" : "muted", href: href("resolved") },
  ];

  const outcomes = [
    { key: "write_off", label: DISCREPANCY_RESOLUTIONS.write_off.label, value: s.writtenOff30 },
    { key: "charge_employee", label: DISCREPANCY_RESOLUTIONS.charge_employee.label, value: s.charged30 },
    { key: "found_later", label: DISCREPANCY_RESOLUTIONS.found_later.label, value: s.found30 },
  ];

  return (
    <>
      <StockTiles tiles={tiles} />

      {settled30 > 0 && (
        <section aria-label="How shortages were settled" className="surface grid gap-3 rounded-xl p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold">How missing stock was settled · last 30 days</h2>
            <p className="text-xs text-subtle tabular-nums">{formatMoney(settled30)} in total</p>
          </div>
          <div className="dsc-split" role="img" aria-label={outcomes.map((o) => `${o.label}: ${formatMoney(o.value)}`).join(", ")}>
            {outcomes.map((o) => (o.value > 0 ? <span key={o.key} data-kind={o.key} style={{ flexGrow: o.value }} title={`${o.label}: ${formatMoney(o.value)}`} /> : null))}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
            {outcomes.map((o) => (
              <li key={o.key} className="dsc-legend inline-flex items-center gap-1.5 text-subtle" data-kind={o.key}>
                <span className="dsc-legend-dot" aria-hidden />
                {o.label}
                <strong className="font-semibold text-foreground tabular-nums">{formatMoney(o.value)}</strong>
                <span className="tabular-nums">({Math.round((o.value / settled30) * 100)}%)</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Card className="animate-in overflow-hidden">
        <StockTabs
          label="Filter"
          active={status}
          tabs={[
            { key: "", href: href(""), label: "Open", tone: totals.open ? "warning" : undefined, count: totals.open },
            { key: "resolved", href: href("resolved"), label: "Resolved", tone: "success", count: s.resolvedTotal },
            { key: "all", href: href("all"), label: "All", count: totals.open + s.resolvedTotal },
          ]}
        />

        {rows.length === 0 ? (
          <EmptyState
            icon={status === "" ? CircleCheck : PackageSearch}
            title={status === "" ? "No open discrepancies" : "Nothing here"}
            description={status === "" ? "Every vehicle return matched, or every difference has been dealt with." : undefined}
          />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Discrepancy</TH>
                <TH>Product</TH>
                <TH>Team / return</TH>
                <TH className="text-right">Difference</TH>
                <TH>Responsible</TH>
                <TH>Resolution</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map(({ discrepancy: x, name, sku, unit, teamName, registrationNo, returnNumber, responsibleName }, i) => {
                const shortage = x.quantity < 0;
                const openDays = x.resolvedAt ? null : (now - new Date(x.createdAt).getTime()) / 86_400_000;
                const kind = x.resolvedAt ? "resolved" : shortage ? "short" : "surplus";
                return (
                  <TR key={x.id} className="dsc-row" data-kind={kind} style={{ "--i": i } as CSSProperties}>
                    <TD>
                      <div className="grid leading-tight">
                        <span className="font-mono text-sm font-semibold">{x.number}</span>
                        <span className="text-xs whitespace-nowrap text-subtle">{formatDate(x.createdAt)}</span>
                        {openDays != null && (
                          <span className={cn("dsc-age", openDays > STALE_DAYS && "is-stale")}>
                            <Clock className="size-3" aria-hidden />
                            open {duration(openDays * 24 * 60)}
                          </span>
                        )}
                      </div>
                    </TD>
                    <TD>
                      <div className="grid min-w-44 leading-tight">
                        <span className="font-medium">{name}</span>
                        <span className="text-xs text-subtle">
                          <span className="font-mono">{sku}</span>
                          {x.reason ? ` · ${x.reason}` : ""}
                        </span>
                      </div>
                    </TD>
                    <TD>
                      <div className="grid justify-items-start gap-1">
                        <span className="dlv-team" style={{ "--team-hue": teamHue(teamName) } as CSSProperties}>
                          <Truck className="size-3.5" aria-hidden />
                          {teamName}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="team-plate">{registrationNo}</span>
                          <Link href={`/returns/${x.returnId}`} className="font-mono text-xs text-primary hover:underline">
                            {returnNumber}
                          </Link>
                        </span>
                      </div>
                    </TD>
                    <TD className="text-right">
                      <span className="grid justify-items-end gap-0.5">
                        <span className="dsc-qty" data-kind={shortage ? "short" : "surplus"}>
                          {shortage ? <CircleMinus className="size-3.5" aria-hidden /> : <CirclePlus className="size-3.5" aria-hidden />}
                          {shortage ? "−" : "+"}
                          {formatQty(Math.abs(x.quantity), unit)}
                        </span>
                        <span className="text-xs whitespace-nowrap text-subtle tabular-nums">{formatMoney(Math.abs(x.value))}</span>
                      </span>
                    </TD>
                    <TD>
                      {responsibleName ? (
                        <span className="flex items-center gap-2">
                          <Avatar name={responsibleName} className="size-7 text-[10px]" />
                          <span className="text-sm whitespace-nowrap">{responsibleName}</span>
                        </span>
                      ) : (
                        <span className="text-sm text-subtle">—</span>
                      )}
                    </TD>
                    <TD>
                      {x.resolution ? (
                        <div className="grid justify-items-start gap-0.5">
                          <span className="dsc-res" data-res={x.resolution}>
                            <Scale className="size-3" aria-hidden />
                            {DISCREPANCY_RESOLUTIONS[x.resolution].label}
                          </span>
                          <span className="max-w-56 text-[11px] text-subtle">
                            {x.resolvedByName}
                            {x.resolvedAt ? ` · ${formatDate(x.resolvedAt)}` : ""}
                            {x.resolutionNote ? ` — ${x.resolutionNote}` : ""}
                          </span>
                        </div>
                      ) : manage ? (
                        <ResolveButton
                          id={x.id}
                          number={x.number}
                          summary={`${name}: ${shortage ? "missing" : "extra"} ${formatQty(Math.abs(x.quantity), unit)} (${formatMoney(Math.abs(x.value))}) on ${registrationNo}.`}
                          shortage={shortage}
                          responsibleId={x.responsibleEmployeeId}
                          people={peopleByTeam.get(x.teamId) ?? []}
                        />
                      ) : (
                        <span className="ldg-status" data-tone="warning">
                          <span className="ldg-dot" aria-hidden />
                          Open
                        </span>
                      )}
                    </TD>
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

function DiscrepanciesSkeleton() {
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
