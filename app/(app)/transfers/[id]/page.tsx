import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Ban } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { DocFacts, DocFooter, FactWithNote, DocHeader, DocNote, DocPanels, DocSignatures, DocStamp } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam } from "@/lib/data/delivery";
import { firstParam } from "@/lib/data/search";
import { getTransfer } from "@/lib/data/vehicle-stock";
import { DELIVERY_STATUS } from "@/lib/delivery-labels";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatQty, qtyTotal, roundQty } from "@/lib/products";
import { canUseVehicleStock, LOADING_STATUS } from "@/lib/vehicle-stock-labels";
import { cancelLoading } from "../actions";
import { ApprovalPanel } from "./approval-panel";

export const metadata: Metadata = { title: "Loading" };

type Props = PageProps<"/transfers/[id]">;

export default function TransferPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/transfers" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Loading
      </Link>
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-32 rounded-xl" />
            <CardSkeleton className="min-h-80" />
          </div>
        }
      >
        <Transfer params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Transfer({ params, searchParams }: Props) {
  const user = await requireUser();
  if (!canUseVehicleStock(user.role)) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getTransfer(id, user);
  if (!data) notFound();
  const { transfer: tr, team, vehicle, items, deliveries } = data;
  const status = LOADING_STATUS[tr.status];
  const pending = tr.status === "pending";
  const approver = can(user.role, "transfers.approve");
  const mine = !approver && can(user.role, "transfers.request") ? (await getMyTeam(user))?.teamId === tr.teamId : false;
  const posted = tr.status === "posted";
  const totalUnits = items.reduce((s, { item }) => s + item.orderQuantity + (posted ? (item.approvedExtra ?? 0) : item.requestedExtra), 0);

  return (
    <>
      {firstParam(sp.requested) && <Alert variant="success" title="Sent to Inventory">They&apos;ll check the shelf and load the vehicle. You&apos;ll see it here as Loaded.</Alert>}
      {tr.decisionNote && (
        <Alert variant={tr.status === "rejected" ? "error" : "info"} title={tr.status === "rejected" ? "Rejected" : "Inventory note"}>
          {tr.decisionNote}
        </Alert>
      )}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid gap-1">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Vehicle loading</p>
            <h1 className="flex flex-wrap items-center gap-3 font-mono text-2xl font-extrabold tracking-tight">
              {tr.number} <Badge variant={status.variant}>{status.label}</Badge>
            </h1>
            <p className="text-sm text-subtle">
              {team.name} · <span className="font-mono">{vehicle.registrationNo}</span> · for {formatDate(tr.loadDate)} · asked by {tr.requestedByName ?? "—"} {formatDateTime(tr.createdAt)}
              {tr.decidedByName && ` · ${posted ? "loaded" : tr.status} by ${tr.decidedByName} ${formatDateTime(tr.decidedAt)}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {pending && (mine || approver) && (
              <ActionButton
                variant="destructive-outline"
                action={cancelLoading.bind(null, tr.id)}
                confirm={{ title: `Cancel ${tr.number}?`, description: "Nothing has moved yet. You can send a new request.", confirmLabel: "Cancel request", destructive: true }}
              >
                <Ban /> Cancel request
              </ActionButton>
            )}
            <PrintButton label="Loading sheet" />
          </div>
        </CardContent>
      </Card>

      {pending && approver ? (
        <ApprovalPanel
          id={tr.id}
          number={tr.number}
          lines={items.map(({ item, name, sku, unit, onHand, reserved }) => ({
            productId: item.productId,
            name,
            sku,
            unit,
            orderQuantity: item.orderQuantity,
            requestedExtra: item.requestedExtra,
            // The orders' own reservation is released when loading, so it counts as free here.
            free: roundQty(onHand - reserved + item.orderQuantity),
          }))}
        />
      ) : (
        <Card className="animate-in overflow-hidden">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Product</TH>
                <TH className="text-right">For orders</TH>
                <TH className="text-right">Extra asked</TH>
                {posted && <TH className="text-right">Extra loaded</TH>}
                <TH className="text-right">{posted ? "Loaded" : "Total"}</TH>
              </TR>
            </THead>
            <TBody>
              {items.map(({ item, name, sku, unit }) => {
                const extra = posted ? (item.approvedExtra ?? 0) : item.requestedExtra;
                return (
                  <TR key={item.id}>
                    <TD>
                      <div className="grid leading-tight">
                        <span className="font-semibold">{name}</span>
                        <span className="font-mono text-xs text-subtle">{sku}</span>
                      </div>
                    </TD>
                    <TD className="text-right tabular-nums">{item.orderQuantity ? formatQty(item.orderQuantity, unit) : "—"}</TD>
                    <TD className="text-right text-subtle tabular-nums">{item.requestedExtra ? formatQty(item.requestedExtra, unit) : "—"}</TD>
                    {posted && (
                      <TD className={item.approvedExtra !== item.requestedExtra ? "text-right font-semibold text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))] tabular-nums" : "text-right tabular-nums"}>
                        {extra ? formatQty(extra, unit) : "—"}
                      </TD>
                    )}
                    <TD className="text-right font-bold tabular-nums">{formatQty(roundQty(item.orderQuantity + extra), unit)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
          <p className="border-t border-border px-5 py-3 text-right text-sm sm:px-6">
            {items.length} product{items.length === 1 ? "" : "s"} · <strong>{formatQty(totalUnits)}</strong> units
          </p>
        </Card>
      )}

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-4 sm:pb-4">
          <CardTitle>Orders on this loading</CardTitle>
          <CardDescription>{deliveries.length ? "The goods for these orders stay reserved for them on the vehicle." : "Extra stock only — no orders."}</CardDescription>
        </CardHeader>
        {deliveries.length > 0 && (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Delivery</TH>
                <TH>Customer</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {deliveries.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <div className="grid leading-tight">
                      <Link href={`/deliveries/${d.id}`} className="font-mono text-sm font-semibold hover:text-primary">
                        {d.number}
                      </Link>
                      <span className="font-mono text-xs text-subtle">{d.orderNumber}</span>
                    </div>
                  </TD>
                  <TD>{d.businessName ?? d.customerName}</TD>
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant={DELIVERY_STATUS[d.status].variant}>{DELIVERY_STATUS[d.status].label}</Badge>
                      {d.onVehicle && <Badge variant="solid">On the vehicle</Badge>}
                      {posted && d.loadingId !== tr.id && <Badge variant="muted">Not loaded</Badge>}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      {tr.notes && (
        <Card className="animate-in">
          <CardContent className="text-sm">
            <span className="font-semibold">Team&apos;s note:</span> {tr.notes}
          </CardContent>
        </Card>
      )}

      <PrintPortal>
        <PrintPage>
          {tr.status === "cancelled" && <DocStamp label="Cancelled" tone="grey" />}
          {tr.status === "rejected" && <DocStamp label="Rejected" />}
          <DocHeader title="Vehicle loading sheet" number={tr.number} status={status.label} lines={[`Load date ${formatDate(tr.loadDate)}`]} />
          <DocFacts
            columns={4}
            facts={[
              ["Team", team.name],
              ["Vehicle", vehicle.registrationNo],
              ["Requested by", <FactWithNote key="r" main={tr.requestedByName ?? "—"} note={formatDateTime(tr.createdAt)} />],
              [posted ? "Loaded by" : "Decided by", tr.decidedByName ? <FactWithNote key="d" main={tr.decidedByName} note={formatDateTime(tr.decidedAt)} /> : "Not yet"],
            ]}
          />
          {deliveries.length > 0 && (
            <DocPanels
              panels={[
                {
                  title: `Orders on this load (${deliveries.length})`,
                  lines: [deliveries.map((d) => d.orderNumber).join(", ")],
                },
              ]}
            />
          )}
          <table className="doc-table">
            <thead>
              <tr>
                <th className="idx">#</th>
                <th>Product</th>
                <th className="num">For orders</th>
                <th className="num">{posted ? "Extra (approved)" : "Extra (requested)"}</th>
                <th className="num">Total to load</th>
                <th className="num w-24">Checked ✓</th>
              </tr>
            </thead>
            <tbody>
              {items.map(({ item, name, sku, unit }, i) => {
                const extra = posted ? (item.approvedExtra ?? 0) : item.requestedExtra;
                return (
                  <tr key={item.id}>
                    <td className="idx">{i + 1}</td>
                    <td>
                      <span className="font-semibold">{name}</span>
                      <span className="sub font-mono">{sku}</span>
                    </td>
                    <td className="num">{item.orderQuantity ? formatQty(item.orderQuantity) : "—"}</td>
                    <td className="num">{extra ? formatQty(extra) : "—"}</td>
                    <td className="num font-bold">{formatQty(roundQty(item.orderQuantity + extra), unit)}</td>
                    <td className="box" />
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td>
                  {items.length} product{items.length === 1 ? "" : "s"}
                </td>
                <td className="num">{qtyTotal(items, ({ item }) => item.orderQuantity, ({ unit }) => unit)}</td>
                <td className="num">{qtyTotal(items, ({ item }) => (posted ? (item.approvedExtra ?? 0) : item.requestedExtra), ({ unit }) => unit)}</td>
                <td className="num">{qtyTotal(items, ({ item }) => item.orderQuantity + (posted ? (item.approvedExtra ?? 0) : item.requestedExtra), ({ unit }) => unit)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
          {tr.notes && <DocNote label="Team's note">{tr.notes}</DocNote>}
          {tr.decisionNote && <DocNote label="Inventory note">{tr.decisionNote}</DocNote>}
          <DocSignatures items={[{ label: "Issued by (inventory)", name: tr.decidedByName }, "Received by (team leader)"]} />
          <DocFooter />
        </PrintPage>
      </PrintPortal>
    </>
  );
}
