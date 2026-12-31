import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Gift, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { parsePage } from "@/lib/data/search";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import { sampleFilter, sampleLabels } from "@/lib/sample-labels";
import { listSamples, sampleStatusCounts } from "@/lib/samples";
import { OrderTabsFor } from "../order-tabs";
import { getRoute } from "@/lib/data/routes";
import { MarkSampleDelivered, UndoSampleDelivered } from "./delivery-controls";
import { getMyTeam, isTeamScoped } from "@/lib/data/delivery";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { ScrollNav } from "@/components/scroll-nav";
import { LiveForm } from "@/components/live-form";

export const metadata: Metadata = { title: "Sample deliveries" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const SIZE = 50;
const CHIPS: { value: "" | keyof typeof sampleLabels; label: string }[] = [
  { value: "", label: "All" },
  { value: "issued", label: "Not used yet" },
  { value: "used", label: "Used for a month" },
  { value: "first", label: "First package" },
  { value: "free", label: "Released free" },
  { value: "returned", label: "Returned" },
];
const monthName = (date: string) => new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export default function Page(props: Props) {
  return (
    <div className="grid gap-6">
      <PageHeader eyebrow="Operations" title="Orders and samples" description="Every sample package handed to a customer — who, where, what, and what happened to it." />
      <Suspense fallback={null}>
        <OrderTabsFor />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <SampleDeliveries {...props} />
      </Suspense>
    </div>
  );
}

async function SampleDeliveries({ searchParams }: Props) {
  const { allowed, user } = await authorize("samples.manage");
  const scoped = isTeamScoped(user);
  if (!allowed && !scoped) return <AccessDenied />;
  // A crew sees the samples given on its vehicle's route days (as on its load sheet).
  let vehicleId: string | undefined;
  if (!allowed) {
    const mine = await getMyTeam(user);
    const [team] = mine ? await (await getDb()).select({ vehicleId: schema.teams.vehicleId }).from(schema.teams).where(eq(schema.teams.id, mine.teamId)) : [];
    if (!team?.vehicleId) return <p className="text-sm text-subtle">You&apos;re not on a vehicle yet — ask the office to add you to a crew.</p>;
    vehicleId = team.vehicleId;
  }
  const params = await searchParams;
  const parsed = sampleFilter.safeParse(params);
  if (!parsed.success) return <p>Check the dates and filters. <Link className="text-primary" href="/orders/samples">Clear filters</Link></p>;
  const f = { ...parsed.data, vehicleId };
  const page = Math.min(100000, parsePage(params.page));
  const [rows, counts, routeRow] = await Promise.all([listSamples(f, page, { includeFirst: true, size: SIZE }), sampleStatusCounts(f, true), f.route ? getRoute(f.route) : null]);
  const total = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
  const href = (next: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: f.q ?? "", from: f.from ?? "", to: f.to ?? "", status: f.status ?? "", route: f.route ?? "", delivered: f.delivered ?? "", ...next })) if (v) p.set(k, v);
    return "/orders/samples" + (p.size ? "?" + p : "");
  };

  return (
    <section className="surface min-w-0 overflow-hidden rounded-xl">
      <LiveForm action="/orders/samples" className="flex flex-wrap items-end gap-3 p-4 text-sm">
        <label className="grid min-w-44 flex-1 gap-1">Search<Input name="q" maxLength={100} defaultValue={f.q} placeholder="Sample, customer, phone, route, package or bill" /></label>
        <label className="grid gap-1">Issued from<Input type="date" name="from" defaultValue={f.from} /></label>
        <label className="grid gap-1">To<Input type="date" name="to" defaultValue={f.to} /></label>
        {f.status && <input type="hidden" name="status" value={f.status} />}
        {f.route && <input type="hidden" name="route" value={f.route} />}
        {f.delivered && <input type="hidden" name="delivered" value={f.delivered} />}
        <Button type="submit" variant="outline"><Search /> Apply</Button>
        {routeRow && <Link href={href({ route: "", page: "" })} className="ord-filter-pill self-center" title="Remove route filter">Route {routeRow.route.code} {routeRow.route.name} ✕</Link>}
        {(f.q || f.from || f.to || f.status || f.route) && <Link href="/orders/samples" className={buttonVariants({ variant: "ghost" })}>Clear</Link>}
        {allowed && <a href={"/samples/report?" + new URLSearchParams(Object.entries(parsed.data).filter(([, v]) => v) as [string, string][])} className={buttonVariants({ variant: "ghost" })}>Sample PDF</a>}
      </LiveForm>
      <ScrollNav current={f.delivered ?? ""} aria-label="Delivered or not" className="prod-chips flex gap-1.5 overflow-x-auto border-t border-border px-4 pt-2.5">
        {[{ value: "", label: "Delivered and not" }, { value: "no", label: "Not delivered yet" }, { value: "yes", label: "Delivered" }].map((x) => {
          const active = (f.delivered ?? "") === x.value;
          return <Link key={x.value || "any"} href={href({ delivered: x.value, page: "" })} scroll={false} className="prod-chip" aria-current={active ? "page" : undefined} data-active={active ? "" : undefined}>{x.label}</Link>;
        })}
      </ScrollNav>
      <ScrollNav current={f.status ?? ""} aria-label="Filter by status" className="prod-chips flex gap-1.5 overflow-x-auto border-b border-border px-4 py-2.5">
        {CHIPS.map((c) => {
          const active = (f.status ?? "") === c.value;
          return (
            <Link key={c.value || "all"} href={href({ status: c.value, page: "" })} scroll={false} className="prod-chip" aria-current={active ? "page" : undefined} data-active={active ? "" : undefined}>
              {c.label}<span className="prod-chip-count">{c.value ? counts[c.value] ?? 0 : total}</span>
            </Link>
          );
        })}
      </ScrollNav>
      <Table aria-label="Sample deliveries">
        <THead>
          <TR>
            <TH>Sample</TH>
            <TH>Issued</TH>
            <TH>Customer</TH>
            <TH>Contact &amp; address</TH>
            <TH>Route</TH>
            <TH>Package &amp; products</TH>
            <TH>Status</TH>
            <TH>Order / plan</TH>
            <TH>Outcome</TH>
            <TH>Delivery</TH>
            <TH className="text-right">Action</TH>
          </TR>
        </THead>
        <TBody>
          {!rows.length && (
            <TR><TD colSpan={11}><div className="grid justify-items-center gap-2 p-8 text-sm text-subtle"><Gift className="size-7 text-primary" />No samples found.</div></TD></TR>
          )}
          {rows.slice(0, SIZE).map(({ sample: s, plan, bill, usedMonth, freeOrder, openDelivery, orderStatus }) => {
            const c = s.customer;
            return (
              <TR key={s.id}>
                <TD className="whitespace-nowrap">
                  {allowed ? <Link href={`/samples?id=${s.id}`} className="font-mono font-semibold text-primary">SMP-{s.number}</Link> : <span className="font-mono font-semibold">SMP-{s.number}</span>}
                </TD>
                <TD className="whitespace-nowrap">
                  <time dateTime={s.issuedAt.toISOString()}>{formatDateTime(s.issuedAt)}</time>
                  <span className="block text-xs text-subtle">by {s.issuer}</span>
                </TD>
                <TD>
                  {allowed ? <Link href={`/customers/${s.customerId}`} className="font-semibold hover:text-primary">{c.shop || c.name}</Link> : <strong>{c.shop || c.name}</strong>}
                  <span className="block text-xs whitespace-nowrap text-subtle">{c.code}{c.shop ? ` · ${c.name}` : ""} · {c.type}</span>
                  {c.nic && <span className="block text-xs text-subtle">NIC {c.nic}</span>}
                </TD>
                <TD className="text-xs">
                  <span className="block whitespace-nowrap">{[c.phone, c.phone2].filter(Boolean).map((x) => formatPhone(x!)).join(" / ")}</span>
                  <span className="block max-w-52 text-subtle">{[c.address, c.area].filter(Boolean).join(", ") || "No address"}</span>
                </TD>
                <TD className="text-xs whitespace-nowrap">
                  {c.routeCode ? <><strong>{c.routeCode}</strong> {c.route}</> : <span className="text-subtle">Unassigned</span>}
                  {c.stop != null && <span className="block text-subtle">Stop {c.stop}</span>}
                </TD>
                <TD>
                  <span className="font-medium">{s.packageName}</span>
                  {s.lines.map((l) => <span key={l.productId} className="block text-xs whitespace-nowrap text-subtle">{l.name} × {formatQty(l.quantity, l.unit)}</span>)}
                </TD>
                <TD><Badge variant={s.status === "issued" ? "warning" : s.status === "returned" ? "muted" : "success"}>{s.status === "issued" ? "Not used yet" : sampleLabels[s.status]}</Badge></TD>
                <TD className="text-xs whitespace-nowrap">
                  {s.orderId ? <Link href={`/orders/${s.orderId}`} className="font-mono text-primary">{bill}</Link> : s.saleId ? <Link href={`/sales/${s.saleId}`} className="font-mono text-primary">{bill}</Link> : <span className="text-subtle">Not linked</span>}
                  {plan && <span className="block text-subtle">Plan {plan}</span>}
                </TD>
                <TD className="text-xs">
                  {usedMonth && <span className="block whitespace-nowrap">Used for {monthName(usedMonth)}</span>}
                  {s.freeOrderId && <Link href={`/orders/${s.freeOrderId}`} className="block whitespace-nowrap text-primary">Free package {freeOrder}</Link>}
                  {s.completedAt ? <span className="block whitespace-nowrap text-subtle">{sampleLabels[s.status]} {formatDate(s.completedAt)}{s.handler ? ` · ${s.handler}` : ""}</span> : !usedMonth && !s.freeOrderId && <span className="text-subtle">—</span>}
                </TD>
                <TD className="text-xs">
                  {s.deliveredAt ? (
                    <>
                      <Badge variant="success">Sample delivered</Badge>
                      <span className="mt-1 block whitespace-nowrap">{formatDateTime(s.deliveredAt)}</span>
                      <span className="block whitespace-nowrap text-subtle">to {s.receiverName} · by {s.deliveredBy}</span>
                    </>
                  ) : s.status === "returned" ? <span className="text-subtle">—</span> : <Badge variant="warning">Not delivered yet</Badge>}
                  {orderStatus && (
                    <span className="mt-1 block whitespace-nowrap text-subtle">Order: <strong className="text-foreground">{orderStatus === "delivered" ? "products delivered" : orderStatus.replaceAll("_", " ")}</strong></span>
                  )}
                </TD>
                <TD className="text-right">
                  <div className="flex flex-col items-end gap-1">
                    {!s.deliveredAt && s.status !== "returned" && <MarkSampleDelivered id={s.id} number={s.number} customer={c.shop || c.name} />}
                    {s.deliveredAt && allowed && <UndoSampleDelivered id={s.id} number={s.number} />}
                    {openDelivery && <Link href={`/deliveries/${openDelivery}`} className={buttonVariants({ size: "sm", variant: "outline" })}>Record order delivery</Link>}
                  </div>
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
      {(page > 1 || rows.length > SIZE) && (
        <nav className="flex items-center justify-end gap-3 border-t border-border p-4 text-sm">
          {page > 1 && <Link href={href({ page: String(page - 1) })}>Previous</Link>} Page {page}
          {rows.length > SIZE && <Link href={href({ page: String(page + 1) })}>Next</Link>}
        </nav>
      )}
    </section>
  );
}
