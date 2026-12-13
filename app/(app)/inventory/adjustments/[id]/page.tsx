import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, canSeeCost } from "@/lib/auth/permissions";
import { getAdjustment } from "@/lib/data/inventory";
import { firstParam } from "@/lib/data/search";
import { formatDateTime, formatMoney } from "@/lib/format";
import { ADJUSTMENT_REASONS, DOCUMENT_STATUS } from "@/lib/inventory-labels";
import { formatQty, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { DecisionPanel } from "./decision-panel";

export const metadata: Metadata = { title: "Stock adjustment" };

type Props = PageProps<"/inventory/adjustments/[id]">;

export default function AdjustmentPage({ params, searchParams }: Props) {
  return (
    <>
      <Link href="/inventory/adjustments" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Adjustments
      </Link>
      <Suspense fallback={<CardSkeleton className="min-h-80" />}>
        <Adjustment params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Adjustment({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("inventory.view");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getAdjustment(id);
  if (!data) notFound();
  const { adjustment: a, items } = data;
  const status = DOCUMENT_STATUS[a.status];
  const pending = a.status === "pending";
  const showCost = canSeeCost(user.role);
  const ownRequest = a.createdById === user.id && user.role !== "admin";
  const canDecide = pending && can(user.role, "inventory.approve") && !ownRequest;
  const moved = pending && items.some((i) => i.onHand !== i.systemQuantity);
  const isCount = items.some((i) => i.countedQuantity != null);
  const valueImpact = items.reduce((sum, i) => sum + i.quantityChange * i.avgCost, 0);

  return (
    <>
      {firstParam(sp.requested) && (
        <Alert variant="info" title="Sent for approval">
          Stock changes only after another approver approves {a.number}.
        </Alert>
      )}
      <Card className="animate-in">
        <CardContent className="grid gap-4">
          <div className="grid gap-1">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Stock adjustment · {ADJUSTMENT_REASONS[a.reason].label}</p>
            <h1 className="flex flex-wrap items-center gap-3 font-mono text-2xl font-extrabold tracking-tight">
              {a.number} <Badge variant={status.variant}>{status.label}</Badge>
            </h1>
          </div>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="grid gap-0.5">
              <dt className="text-xs font-semibold text-subtle">Requested by</dt>
              <dd className="text-sm font-medium">
                {a.createdByName} · {formatDateTime(a.createdAt)}
              </dd>
            </div>
            {a.decidedAt && (
              <div className="grid gap-0.5">
                <dt className="text-xs font-semibold text-subtle">{a.status === "posted" ? "Approved by" : "Rejected by"}</dt>
                <dd className="text-sm font-medium">
                  {a.decidedByName} · {formatDateTime(a.decidedAt)}
                </dd>
              </div>
            )}
            {showCost && (
              <div className="grid gap-0.5">
                <dt className="text-xs font-semibold text-subtle">Value impact (avg cost)</dt>
                <dd className={cn("text-sm font-bold", valueImpact < 0 ? "text-destructive" : "text-success")}>{formatMoney(valueImpact)}</dd>
              </div>
            )}
          </dl>
          {a.notes && <p className="surface-muted rounded-lg p-3.5 text-sm whitespace-pre-line">{a.notes}</p>}
          {a.decisionNote && (
            <p className="text-sm">
              <span className="font-semibold">Decision note:</span> {a.decisionNote}
            </p>
          )}
        </CardContent>
      </Card>

      {moved && (
        <Alert variant="warning" title="Stock has changed since this was requested">
          Some products had other movements after the request. The changes below are applied as requested — check the “Now” column before approving.
        </Alert>
      )}

      <Card className="animate-in overflow-hidden">
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Product</TH>
              <TH className="text-right">{isCount ? "System said" : "When requested"}</TH>
              {isCount && <TH className="text-right">Counted</TH>}
              <TH className="text-right">Change</TH>
              {pending && <TH className="text-right">Now</TH>}
              {pending && <TH className="text-right">After approval</TH>}
            </TR>
          </THead>
          <TBody>
            {items.map((i) => {
              const after = roundQty(i.onHand + i.quantityChange);
              return (
                <TR key={i.id}>
                  <TD>
                    <Link href={`/inventory/${i.productId}`} className="grid leading-tight hover:text-primary">
                      <span className="font-semibold">{i.name}</span>
                      <span className="font-mono text-xs text-subtle">{i.sku}</span>
                    </Link>
                  </TD>
                  <TD className="text-right tabular-nums">{formatQty(i.systemQuantity, i.unit)}</TD>
                  {isCount && <TD className="text-right tabular-nums">{i.countedQuantity != null ? formatQty(i.countedQuantity, i.unit) : "—"}</TD>}
                  <TD className={cn("text-right font-bold tabular-nums", i.quantityChange > 0 ? "text-success" : "text-destructive")}>
                    {i.quantityChange > 0 ? "+" : "−"}
                    {formatQty(Math.abs(i.quantityChange), i.unit)}
                  </TD>
                  {pending && (
                    <TD className={cn("text-right tabular-nums", i.onHand !== i.systemQuantity && "font-bold text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]")}>
                      {i.onHand !== i.systemQuantity && <TriangleAlert className="mr-1 inline size-3.5" aria-label="Changed" />}
                      {formatQty(i.onHand, i.unit)}
                    </TD>
                  )}
                  {pending && <TD className={cn("text-right font-semibold tabular-nums", after < 0 && "text-destructive")}>{formatQty(after, i.unit)}</TD>}
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Card>

      {pending && (
        <DecisionPanel
          id={a.id}
          canDecide={canDecide}
          reasonBlocked={
            ownRequest && can(user.role, "inventory.approve")
              ? "You requested this adjustment, so someone else must approve it."
              : "Waiting for an Inventory approver or Admin."
          }
        />
      )}
    </>
  );
}
