import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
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
import { formatQty } from "@/lib/products";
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
          <div className="mb-4 flex items-start justify-between border-b-2 border-black pb-3">
            <div>
              <p className="text-[14pt] font-bold">Chathuranga Marketing Service</p>
              <p>Daily vehicle report</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-[14pt] font-bold">{v.registrationNo}</p>
              <p>{teamName ?? ""}</p>
              <p>{formatDate(date)}</p>
            </div>
          </div>
          <div className="mb-4 grid grid-cols-3 gap-x-6 gap-y-1">
            {summary.map((s) => (
              <p key={s.label}>
                {s.label}: <strong>{s.value}</strong>
              </p>
            ))}
            {returns.length > 0 && (
              <p>
                Returns: <strong>{returns.map((r) => r.number).join(", ")}</strong>
              </p>
            )}
          </div>
          {table(true)}
          {deliveries.length > 0 && (
            <>
              <p className="mt-5 mb-1 font-bold">Deliveries</p>
              {deliveries.map((d) => (
                <p key={d.id}>
                  {d.number} · {d.orderNumber} · {d.businessName ?? d.customerName} · {DELIVERY_STATUS[d.status].label} · {formatMoney(d.deliveredValue)}
                </p>
              ))}
            </>
          )}
          <div className="mt-14 grid grid-cols-2 gap-10">
            <div className="border-t border-black pt-1">Team leader</div>
            <div className="border-t border-black pt-1">Inventory manager</div>
          </div>
        </PrintPage>
      </PrintPortal>
    </>
  );
}
