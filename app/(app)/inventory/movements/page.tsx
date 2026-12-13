import { Suspense } from "react";
import type { Metadata } from "next";
import { History } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { canSeeCost } from "@/lib/auth/permissions";
import { listMovements, MOVEMENT_PAGE_SIZE } from "@/lib/data/inventory";
import { firstParam, parsePage } from "@/lib/data/search";
import { todayIso } from "@/lib/format";
import { MovementFilters } from "../movement-filters";
import { MovementTable } from "../movement-table";

export const metadata: Metadata = { title: "Stock movements" };

export default function MovementsPage({ searchParams }: PageProps<"/inventory/movements">) {
  return (
    <>
      <PageHeader title="Stock movements" description="The complete stock ledger across all products. Rows are never edited or deleted." />
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <Movements searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Movements({ searchParams }: Pick<PageProps<"/inventory/movements">, "searchParams">) {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const filters = { q: firstParam(sp.q), type: firstParam(sp.type), from: firstParam(sp.from), to: firstParam(sp.to) };
  const page = parsePage(sp.page);
  const { rows, total } = await listMovements({ ...filters, page });

  const hrefFor = (p: number) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/inventory/movements?${qs}` : "/inventory/movements";
  };

  return (
    <Card className="animate-in overflow-hidden">
      <MovementFilters action="/inventory/movements" values={filters} withSearch today={todayIso()} />
      {rows.length === 0 ? (
        <EmptyState icon={History} title="No movements found" description="Movements appear when goods are received, adjusted or marked damaged." />
      ) : (
        <MovementTable rows={rows} showProduct showCost={canSeeCost(user.role)} />
      )}
      {total > 0 && <Pagination page={page} pageSize={MOVEMENT_PAGE_SIZE} total={total} hrefFor={hrefFor} />}
    </Card>
  );
}
