import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { firstParam, parsePage } from "@/lib/data/search";
import { listDiscrepancies, STOCK_DOC_PAGE_SIZE, teamPeople } from "@/lib/data/vehicle-stock";
import { formatDate, formatMoney } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { canUseVehicleStock, DISCREPANCY_RESOLUTIONS } from "@/lib/vehicle-stock-labels";
import { ResolveButton } from "./resolve-button";

export const metadata: Metadata = { title: "Stock discrepancies" };

type Props = PageProps<"/returns/discrepancies">;

const TABS = [
  { value: "", label: "Open" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
];

export default function DiscrepanciesPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Vehicle stock"
        title="Stock discrepancies"
        description="Differences between what a vehicle should have brought back and what Inventory counted. Decide each one: write off, charge the responsible person, or record it as found."
      />
      <Suspense fallback={<TableSkeleton rows={8} />}>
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
  const { rows, total, totals } = await listDiscrepancies({ status, page }, user);
  const manage = can(user.role, "returns.manage");
  const teamIds = manage ? [...new Set(rows.filter((r) => !r.discrepancy.resolvedAt).map((r) => r.discrepancy.teamId))] : [];
  const peopleByTeam = new Map(await Promise.all(teamIds.map(async (id) => [id, await teamPeople(id)] as const)));
  const href = (s: string, p = 1) => {
    const params = new URLSearchParams();
    if (s) params.set("status", s);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/returns/discrepancies?${qs}` : "/returns/discrepancies";
  };

  return (
    <Card className="animate-in overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:px-5">
        <div className="flex gap-1.5" role="group" aria-label="Filter">
          {TABS.map((t) => (
            <Link
              key={t.value}
              href={href(t.value)}
              aria-current={status === t.value ? "true" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                status === t.value ? "bg-secondary text-secondary-foreground" : "border border-border bg-surface text-subtle hover:text-foreground",
              )}
            >
              {t.label}
              {t.value === "" && totals.open > 0 && ` · ${totals.open}`}
            </Link>
          ))}
        </div>
        {totals.open > 0 && (
          <p className="text-sm text-subtle">
            Open shortages worth <strong className="text-destructive">{formatMoney(totals.openShortValue)}</strong>
          </p>
        )}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={CircleCheck} title={status === "" ? "No open discrepancies" : "Nothing here"} description={status === "" ? "Every vehicle return matched, or every difference has been dealt with." : undefined} />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Number</TH>
              <TH>Product</TH>
              <TH>Team / return</TH>
              <TH className="text-right">Quantity</TH>
              <TH className="text-right">Value</TH>
              <TH>Responsible</TH>
              <TH>Resolution</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map(({ discrepancy: x, name, sku, unit, teamName, registrationNo, returnNumber, responsibleName }) => {
              const shortage = x.quantity < 0;
              return (
                <TR key={x.id}>
                  <TD>
                    <div className="grid leading-tight">
                      <span className="font-mono text-sm font-semibold">{x.number}</span>
                      <span className="text-xs text-subtle">{formatDate(x.createdAt)}</span>
                    </div>
                  </TD>
                  <TD>
                    <div className="grid leading-tight">
                      <span className="font-medium">{name}</span>
                      <span className="text-xs text-subtle">
                        <span className="font-mono">{sku}</span> · {x.reason}
                      </span>
                    </div>
                  </TD>
                  <TD>
                    <div className="grid leading-tight">
                      <span className="text-sm">
                        {teamName} · <span className="font-mono">{registrationNo}</span>
                      </span>
                      <Link href={`/returns/${x.returnId}`} className="font-mono text-xs text-primary hover:underline">
                        {returnNumber}
                      </Link>
                    </div>
                  </TD>
                  <TD className={cn("text-right font-semibold whitespace-nowrap tabular-nums", shortage ? "text-destructive" : "text-success")}>
                    {shortage ? "−" : "+"}
                    {formatQty(Math.abs(x.quantity), unit)}
                  </TD>
                  <TD className="text-right whitespace-nowrap tabular-nums">{formatMoney(x.value)}</TD>
                  <TD className="text-sm">{responsibleName ?? "—"}</TD>
                  <TD>
                    {x.resolution ? (
                      <div className="grid justify-items-start gap-0.5">
                        <Badge variant="success">{DISCREPANCY_RESOLUTIONS[x.resolution].label}</Badge>
                        <span className="text-[11px] text-subtle">
                          {x.resolvedByName}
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
                      <Badge variant="warning">Open</Badge>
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
  );
}
