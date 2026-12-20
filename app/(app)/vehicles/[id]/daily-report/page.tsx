import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { DocFacts, DocFooter, DocHeader, DocSignatures } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { firstParam } from "@/lib/data/search";
import { vehicleDayCollections } from "@/lib/data/payments";
import { vehicleDaySales } from "@/lib/data/pos";
import { canSeeVehicle, dailyVehicleReport } from "@/lib/data/vehicle-stock";
import { DELIVERY_STATUS, FAILURE_REASONS } from "@/lib/delivery-labels";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { formatQty, qtyTotal } from "@/lib/products";
import { cn } from "@/lib/utils";
import { DISCREPANCY_RESOLUTIONS } from "@/lib/vehicle-stock-labels";
import { FileText } from "lucide-react";

export const metadata: Metadata = { title: "Daily vehicle report" };

type Props = PageProps<"/vehicles/[id]/daily-report">;

export default function DailyReportPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}>
        <DailyReport params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** Signed quantity for report cells: blank when zero. */
function Q({ value, unit, sign = false }: { value: number; unit?: string; sign?: boolean }) {
  if (!value) return <span className="text-subtle">—</span>;
  return (
    <>
      {sign && value > 0 ? "+" : ""}
      {value < 0 ? "−" : ""}
      {formatQty(Math.abs(value), unit)}
    </>
  );
}

/** Print version of Q: plain black, dash for zero. */
function PrintQ({ value, sign = false }: { value: number; sign?: boolean }) {
  if (!value) return <>—</>;
  return (
    <>
      {sign && value > 0 ? "+" : ""}
      {value < 0 ? "−" : ""}
      {formatQty(Math.abs(value))}
    </>
  );
}

async function DailyReport({ params, searchParams }: Props) {
  const user = await requireUser();
  const { id } = await params;
  if (!(await canSeeVehicle(user, id))) return <AccessDenied />;
  const sp = await searchParams;
  const today = todayIso();
  const requested = firstParam(sp.date);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(requested) && requested <= today ? requested : today;
  const [report, sales, collections] = await Promise.all([dailyVehicleReport(id, date), vehicleDaySales(id, date), vehicleDayCollections(id, date)]);
  if (!report) notFound();
  const { vehicle: v, teamName, products, deliveries, discrepancies, loadings, returns } = report;
  const deliveredValue = deliveries.reduce((s, d) => s + d.deliveredValue, 0);
  const completed = deliveries.filter((d) => d.status !== "failed").length;
  const shortValue = discrepancies.filter((x) => x.discrepancy.quantity < 0).reduce((s, x) => s - x.discrepancy.value, 0);

  const summary = [
    { label: "Loadings", value: loadings.length ? loadings.map((l) => l.number).join(", ") : "None" },
    { label: "Deliveries", value: `${completed} done · ${deliveries.length - completed} not delivered` },
    { label: "Delivered value", value: formatMoney(deliveredValue) },
    { label: "POS sales", value: sales.count ? `${formatMoney(sales.value)} · ${sales.count} invoice${sales.count === 1 ? "" : "s"}` : "None" },
    { label: "Cash sales", value: formatMoney(sales.cash) },
    { label: "Credit sales", value: formatMoney(sales.credit) },
    { label: "Cash collected", value: formatMoney(collections.cash) },
    { label: "Card / cheque / transfer", value: formatMoney(collections.other) },
    { label: "Shortages", value: shortValue ? formatMoney(shortValue) : "None" },
  ];

  const table = (print: boolean) => (
    <table className={cn("w-full border-collapse", print ? "text-[9pt]" : "text-sm")}>
      <thead>
        <tr className={print ? "border-y border-black text-left" : "border-b border-border text-left text-[11px] tracking-[0.06em] text-subtle uppercase"}>
          <th className={print ? "py-1.5" : "h-10 px-4 first:pl-6"}>Product</th>
          {["Opening", "Loaded", "Delivered", "Sold", "Returned", "Damaged", "Difference", "Closing"].map((h) => (
            <th key={h} className={cn("text-right", !print && "h-10 px-3 last:pr-6")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {products.map((r) => (
          <tr key={r.productId} className={print ? "border-b border-black/20" : "border-b border-border last:border-0"}>
            <td className={print ? "py-1" : "px-4 py-3 first:pl-6"}>
              <span className="font-semibold">{r.name}</span>
              {!print && <span className="block font-mono text-xs text-subtle">{r.sku}</span>}
            </td>
            <td className={cn("text-right tabular-nums", !print && "px-3")}><Q value={r.opening} /></td>
            <td className={cn("text-right tabular-nums", !print && "px-3")}><Q value={r.loaded} sign /></td>
            <td className={cn("text-right tabular-nums", !print && "px-3")}><Q value={r.delivered} /></td>
            <td className={cn("text-right tabular-nums", !print && "px-3")}><Q value={r.sold} /></td>
            <td className={cn("text-right tabular-nums", !print && "px-3")}><Q value={r.returned} /></td>
            <td className={cn("text-right tabular-nums", !print && "px-3")}><Q value={r.damaged} /></td>
            <td className={cn("text-right font-semibold tabular-nums", !print && "px-3", r.discrepancy < 0 && "text-destructive")}><Q value={r.discrepancy} sign /></td>
            <td className={cn("text-right font-bold tabular-nums", !print && "px-3 last:pr-6")}>{formatQty(r.closing, r.unit)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <>
      <Link href={`/vehicles/${v.id}/stock`} className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Stock on {v.registrationNo}
      </Link>
      <PageHeader
        eyebrow={`${teamName ?? "No team"} · ${v.registrationNo}`}
        title={`Daily vehicle report — ${formatDate(date)}`}
        description="Opening + loaded − delivered − sold − returned ± count differences = closing."
        actions={
          <>
            <Form action={`/vehicles/${v.id}/daily-report`} className="flex gap-2">
              <Input name="date" type="date" max={today} defaultValue={date} aria-label="Day" className="w-40" />
              <Button type="submit" variant="secondary">
                Show
              </Button>
            </Form>
            <PrintButton label="Print" variant="primary" />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summary.map((s) => (
          <Card key={s.label} className="animate-in">
            <CardContent className="grid gap-0.5 p-4">
              <span className="text-xs text-subtle">{s.label}</span>
              <span className="truncate font-bold tabular-nums">{s.value}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="animate-in overflow-hidden">
        {products.length === 0 ? <EmptyState icon={FileText} title="No stock on this vehicle that day" /> : <div className="overflow-x-auto">{table(false)}</div>}
      </Card>

      {deliveries.length > 0 && (
        <Card className="animate-in overflow-hidden">
          <CardHeader className="pb-4 sm:pb-4">
            <CardTitle>Deliveries</CardTitle>
          </CardHeader>
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Delivery</TH>
                <TH>Customer</TH>
                <TH>Outcome</TH>
                <TH className="text-right">Value</TH>
              </TR>
            </THead>
            <TBody>
              {deliveries.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <Link href={`/deliveries/${d.id}`} className="font-mono text-sm font-semibold hover:text-primary">
                      {d.number}
                    </Link>
                    <span className="block font-mono text-xs text-subtle">{d.orderNumber}</span>
                  </TD>
                  <TD>{d.businessName ?? d.customerName}</TD>
                  <TD>
                    <Badge variant={DELIVERY_STATUS[d.status].variant}>{DELIVERY_STATUS[d.status].label}</Badge>
                    <span className="block text-xs text-subtle">{d.status === "failed" ? FAILURE_REASONS[d.failureReason ?? ""] : d.receiverName ? `Received by ${d.receiverName}` : ""}</span>
                  </TD>
                  <TD className="text-right tabular-nums">{formatMoney(d.deliveredValue)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      {discrepancies.length > 0 && (
        <Card className="animate-in">
          <CardHeader>
            <CardTitle>Discrepancies</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {discrepancies.map(({ discrepancy: x, name, unit, responsibleName }) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-mono font-semibold">{x.number}</span> · {name} {x.quantity > 0 ? "+" : "−"}
                    {formatQty(Math.abs(x.quantity), unit)} ({formatMoney(x.value)}) · {responsibleName ?? "—"}
                  </span>
                  {x.resolution ? <Badge variant="success">{DISCREPANCY_RESOLUTIONS[x.resolution].label}</Badge> : <Badge variant="warning">Open</Badge>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <PrintPortal>
        <PrintPage>
          <DocHeader title="Daily vehicle report" number={v.registrationNo} lines={[teamName ?? "No team", formatDate(date)]} />
          <DocFacts columns={3} facts={[...summary.map((x): [string, string] => [x.label, x.value]), ...(returns.length > 0 ? [["Returns", returns.map((r) => r.number).join(", ")] as [string, string]] : [])]} />
          <p className="mb-1.5 text-[8pt] font-bold tracking-wider uppercase">Stock movement · opening + loaded − delivered − sold − returned ± differences = closing</p>
          <table className="doc-table text-[9pt]">
            <thead>
              <tr>
                <th>Product</th>
                {["Opening", "Loaded", "Delivered", "Sold", "Returned", "Damaged", "Difference", "Closing"].map((h) => (
                  <th key={h} className="num">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {products.map((r) => (
                <tr key={r.productId}>
                  <td>
                    <span className="font-semibold">{r.name}</span>
                    <span className="sub font-mono">{r.sku}</span>
                  </td>
                  <td className="num"><PrintQ value={r.opening} /></td>
                  <td className="num"><PrintQ value={r.loaded} sign /></td>
                  <td className="num"><PrintQ value={r.delivered} /></td>
                  <td className="num"><PrintQ value={r.sold} /></td>
                  <td className="num"><PrintQ value={r.returned} /></td>
                  <td className="num"><PrintQ value={r.damaged} /></td>
                  <td className="num font-bold"><PrintQ value={r.discrepancy} sign /></td>
                  <td className="num font-bold">{formatQty(r.closing, r.unit)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>{products.length} product{products.length === 1 ? "" : "s"}</td>
                {(["opening", "loaded", "delivered", "sold", "returned", "damaged", "discrepancy", "closing"] as const).map((k) => (
                  <td key={k} className="num">
                    {qtyTotal(products, (r) => r[k], (r) => r.unit)}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
          {deliveries.length > 0 && (
            <>
              <p className="mt-5 mb-1.5 text-[8pt] font-bold tracking-wider uppercase">Deliveries ({deliveries.length})</p>
              <table className="doc-table">
                <thead>
                  <tr>
                    <th className="idx">#</th>
                    <th>Delivery</th>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Status</th>
                    <th className="num">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveries.map((d, i) => (
                    <tr key={d.id}>
                      <td className="idx">{i + 1}</td>
                      <td className="font-mono">{d.number}</td>
                      <td className="font-mono">{d.orderNumber}</td>
                      <td>{d.businessName ?? d.customerName}</td>
                      <td>{DELIVERY_STATUS[d.status].label}</td>
                      <td className="num">{formatMoney(d.deliveredValue)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td />
                    <td colSpan={4}>Delivered value</td>
                    <td className="num">{formatMoney(deliveredValue)}</td>
                  </tr>
                </tfoot>
              </table>
            </>
          )}
          <DocSignatures items={["Team leader", "Inventory manager"]} />
          <DocFooter />
        </PrintPage>
      </PrintPortal>
    </>
  );
}
