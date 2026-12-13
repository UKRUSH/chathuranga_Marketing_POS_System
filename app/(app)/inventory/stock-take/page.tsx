import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import { AccessDenied } from "@/components/access-denied";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { stockTakeSheet } from "@/lib/data/inventory";
import { categoryOptions } from "@/lib/data/products";
import { firstParam } from "@/lib/data/search";
import { formatDateTime } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { StockTakeEmpty, StockTakeForm } from "./stock-take-form";

export const metadata: Metadata = { title: "Stock take" };

export default function StockTakePage({ searchParams }: PageProps<"/inventory/stock-take">) {
  return (
    <>
      <PageHeader
        title="Stock take"
        description="Count the warehouse and correct the system in one go. Also used once to enter the opening stock when you start using the system."
      />
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <StockTake searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function StockTake({ searchParams }: Pick<PageProps<"/inventory/stock-take">, "searchParams">) {
  const { allowed } = await authorize("inventory.manage");
  if (!allowed) return <AccessDenied />;
  const category = firstParam((await searchParams).category);
  const [categories, rows] = await Promise.all([categoryOptions(), stockTakeSheet(category)]);
  const scope = categories.find((c) => c.id === category)?.label ?? "All categories";

  return (
    <>
      <Form action="/inventory/stock-take" className="glass flex flex-wrap items-center gap-3 rounded-full py-1.5 pr-1.5 pl-5">
        <label htmlFor="st-category" className="text-sm font-semibold">
          Count
        </label>
        <div className="min-w-56 flex-1">
          <Select id="st-category" name="category" defaultValue={category} className="h-10">
            <option value="">All categories ({rows.length} products)</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary">
          Load sheet
        </Button>
      </Form>
      {rows.length === 0 ? (
        <StockTakeEmpty />
      ) : (
        <StockTakeForm key={category || "all"} rows={rows} scope={scope} printedAt={formatDateTime(requestTime())} />
      )}
    </>
  );
}
