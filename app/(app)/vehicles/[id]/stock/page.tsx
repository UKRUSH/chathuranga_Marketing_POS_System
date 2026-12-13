import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, PackageOpen, PackagePlus, Undo2 } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { getVehicle } from "@/lib/data/delivery";
import { parsePage } from "@/lib/data/search";
import { canSeeVehicle, STOCK_DOC_PAGE_SIZE, vehicleMovements, vehicleStockRows } from "@/lib/data/vehicle-stock";
import { formatDateTime, formatMoney } from "@/lib/format";
import { formatQty, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { VEHICLE_MOVEMENT_LABELS } from "@/lib/vehicle-stock-labels";

export const metadata: Metadata = { title: "Vehicle stock" };

type Props = PageProps<"/vehicles/[id]/stock">;

export default function VehicleStockPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Suspense fallback={<Skeleton className="h-24 rounded-xl" />}>
        <VehicleStock params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function referenceHref(type: string | null, id: string | null) {
  if (!type || !id) return null;
  if (type === "transfer") return `/transfers/${id}`;
  if (type === "return") return `/returns/${id}`;
  if (type === "delivery") return `/deliveries/${id}`;
  if (type === "sale") return `/sales/${id}`;
  return null;
}

async function VehicleStock({ params, searchParams }: Props) {
  const user = await requireUser();
  const { id } = await params;
  if (!(await canSeeVehicle(user, id))) return <AccessDenied />;
  const sp = await searchParams;
  const data = await getVehicle(id);
  if (!data) notFound();
  const v = data.vehicle;
  const page = parsePage(sp.page);
  const [stock, { rows, total }] = await Promise.all([vehicleStockRows(id), vehicleMovements(id, page)]);
  const showCost = canSeeCost(user.role);
  const value = stock.reduce((s, r) => s + r.onHand * (showCost ? r.avgCost : r.sellingPrice), 0);
  const units = stock.reduce((s, r) => s + r.onHand, 0);

  return (
    <>
      <Link href={`/vehicles/${v.id}`} className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> {v.registrationNo}
      </Link>
      <PageHeader
        eyebrow={data.teamName ?? "No team"}
        title={`Stock on ${v.registrationNo}`}
        description={stock.length ? `${formatQty(roundQty(units))} units on board, worth ${formatMoney(value)} at ${showCost ? "cost" : "selling price"}.` : "Nothing on board."}
        actions={
          <>
            <Link href={`/vehicles/${v.id}/daily-report`} className={buttonVariants({ variant: "outline" })}>
              <FileText /> Daily report
            </Link>
            {can(user.role, "transfers.request") && (
              <Link href="/transfers/new" className={buttonVariants({ variant: "outline" })}>
                <PackagePlus /> Request loading
              </Link>
            )}
            {stock.length > 0 && (can(user.role, "transfers.request") || can(user.role, "returns.manage")) && (
              <Link href={`/returns/new?vehicle=${v.id}`} className={buttonVariants()}>
                <Undo2 /> Return stock
              </Link>
            )}
          </>
        }
      />

      <Card className="animate-in overflow-hidden">
        {stock.length === 0 ? (
          <EmptyState icon={PackageOpen} title="The vehicle is empty" description="Stock arrives when Inventory approves a loading request." />
        ) : (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Product</TH>
                <TH className="text-right">On board</TH>
                <TH className="text-right">For orders</TH>
                <TH className="text-right">Free to sell</TH>
                <TH className="text-right">Value</TH>
              </TR>
            </THead>
            <TBody>
              {stock.map((r) => (
                <TR key={r.productId}>
                  <TD>
                    <div className="grid leading-tight">
                      <span className="font-semibold">{r.name}</span>
                      <span className="font-mono text-xs text-subtle">{r.sku}</span>
                    </div>
                  </TD>
                  <TD className="text-right font-semibold tabular-nums">{formatQty(r.onHand, r.unit)}</TD>
                  <TD className="text-right tabular-nums">{r.reserved ? formatQty(r.reserved, r.unit) : <span className="text-subtle">—</span>}</TD>
                  <TD className="text-right font-bold tabular-nums">{formatQty(roundQty(r.onHand - r.reserved), r.unit)}</TD>
                  <TD className="text-right tabular-nums">{formatMoney(r.onHand * (showCost ? r.avgCost : r.sellingPrice))}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Card className="animate-in overflow-hidden">
          <CardHeader className="pb-4 sm:pb-4">
            <CardTitle>Movements</CardTitle>
            <CardDescription>Every change to this vehicle&apos;s stock, newest first.</CardDescription>
          </CardHeader>
          {rows.length === 0 ? (
            <EmptyState icon={PackageOpen} title="No movements yet" className="py-10" />
          ) : (
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>When</TH>
                  <TH>Product</TH>
                  <TH>What</TH>
                  <TH className="text-right">Change</TH>
                  <TH className="text-right">Balance</TH>
                  <TH>By</TH>
                </TR>
              </THead>
              <TBody>
                {rows.map(({ movement: m, name, unit }) => {
                  const href = referenceHref(m.referenceType, m.referenceId);
                  return (
                    <TR key={m.id}>
                      <TD className="text-xs whitespace-nowrap text-subtle">{formatDateTime(m.createdAt)}</TD>
                      <TD className="text-sm font-medium">{name}</TD>
                      <TD>
                        <div className="grid justify-items-start gap-0.5">
                          <Badge variant={m.type === "discrepancy" ? "destructive" : m.type === "load" ? "default" : "muted"}>{VEHICLE_MOVEMENT_LABELS[m.type]}</Badge>
                          {m.referenceNumber &&
                            (href ? (
                              <Link href={href} className="font-mono text-[11px] text-primary hover:underline">
                                {m.referenceNumber}
                              </Link>
                            ) : (
                              <span className="font-mono text-[11px] text-subtle">{m.referenceNumber}</span>
                            ))}
                          {m.note && <span className="text-[11px] text-subtle">{m.note}</span>}
                        </div>
                      </TD>
                      <TD className={cn("text-right font-semibold whitespace-nowrap tabular-nums", m.quantity > 0 ? "text-success" : "text-destructive")}>
                        {m.quantity > 0 ? "+" : "−"}
                        {formatQty(Math.abs(m.quantity), unit)}
                      </TD>
                      <TD className="text-right tabular-nums">{formatQty(m.balanceAfter)}</TD>
                      <TD className="text-xs text-subtle">{m.createdByName ?? "—"}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
          {total > 0 && <Pagination page={page} pageSize={STOCK_DOC_PAGE_SIZE} total={total} hrefFor={(p) => `/vehicles/${v.id}/stock${p > 1 ? `?page=${p}` : ""}`} />}
        </Card>
      </Suspense>
    </>
  );
}
