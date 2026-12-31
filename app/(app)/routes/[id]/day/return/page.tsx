import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { CircleCheck, Gift, PackageOpen, TriangleAlert } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { BackLink } from "@/components/back-link";
import { DocFooter, DocHeader, DocPanels, DocSignatures } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam, isTeamScoped } from "@/lib/data/delivery";
import { routeDay, routeDayReturns, unloadChecks, unloadResult } from "@/lib/data/route-day";
import { firstParam } from "@/lib/data/search";
import { getDb, schema } from "@/lib/db";
import { DELIVERY_STATUS, FAILURE_REASONS, TEAM_ROLES } from "@/lib/delivery-labels";
import { formatDate, todayIso } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import { ProductCheck, SampleCheck } from "./unload-check";

export const metadata: Metadata = { title: "Unload check" };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function Page(props: Props) {
  return (
    <div className="grid gap-5">
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Unload {...props} />
      </Suspense>
    </div>
  );
}

async function Unload({ params, searchParams }: Props) {
  const user = await requireUser();
  const routeViewer = can(user.role, "routes.view") || can(user.role, "customers.view");
  if (!routeViewer && !can(user.role, "delivery.view") && !can(user.role, "delivery.update")) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const asked = firstParam(sp.date);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : todayIso();
  const day = await routeDay(id, date);
  if (!day) notFound();
  if (isTeamScoped(user) && !routeViewer) {
    const mine = await getMyTeam(user);
    const [team] = mine ? await (await getDb()).select({ vehicleId: schema.teams.vehicleId }).from(schema.teams).where(eq(schema.teams.id, mine.teamId)) : [];
    if (!day.vehicle || (team?.vehicleId !== day.vehicle.id && !day.crew.some((m) => m.employeeId === user.employeeId))) return <AccessDenied />;
  }
  const back = routeDayReturns(day);
  const check = unloadResult(back, await unloadChecks(id, date));
  // The store checks what comes back once the day has started.
  const started = date <= todayIso();
  const canCheckProducts = started && can(user.role, "returns.manage");
  const canCheckSamples = started && (can(user.role, "returns.manage") || can(user.role, "samples.manage"));
  const crewText = day.crew.length ? day.crew.map((m) => `${TEAM_ROLES[m.role]}: ${m.fullName}`).join(", ") : "No crew";

  return (
    <>
      <BackLink href={`/routes/${id}/day?date=${date}`} />
      <Card className="animate-in">
        <CardContent className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-1">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Unload check</p>
            <h1 className="text-2xl font-extrabold tracking-tight">
              <span className="mr-2 rounded-md bg-foreground/8 px-2 py-0.5 font-mono text-sm text-subtle">{day.route.code}</span>
              {day.route.name} · {formatDate(date)}
            </h1>
            <p className="text-sm text-subtle">{day.vehicle?.registrationNo ?? "No vehicle"} · {crewText}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <PrintButton label="Print unload sheet" variant="primary" />
            <Link href={`/routes/${id}/day?date=${date}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Load sheet</Link>
          </div>
        </CardContent>
      </Card>

      {back.open > 0 && (
        <Alert variant="warning" title={`${back.open} deliver${back.open === 1 ? "y is" : "ies are"} not finished yet`}>
          Until the team records them, their products count as coming back. Check again after the team has finished.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: "Delivery products", value: check.products.length === 0 ? "Nothing to check" : check.productsChecked ? "Checked" : "Not checked yet", ok: check.products.length === 0 || check.productsChecked },
          { label: "Samples", value: check.samples.length === 0 ? "None to check" : check.samplesChecked ? "Checked" : `${check.samples.filter((x) => x.state === "pending").length} not checked`, ok: check.samplesChecked },
          { label: "Missing", value: check.missing.length ? `${check.missing.length} product${check.missing.length === 1 ? "" : "s"}` : "Nothing missing", ok: check.missing.length === 0, bad: check.missing.length > 0 },
        ].map((x) => (
          <Card key={x.label} className={x.bad ? "border-destructive/40 bg-destructive/5" : undefined}>
            <CardContent className="grid gap-0.5 p-4">
              <span className="text-xs text-subtle">{x.label}</span>
              <span className={`text-lg font-extrabold ${x.bad ? "text-destructive" : x.ok ? "text-success" : ""}`}>{x.value}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      {check.missing.length > 0 && (
        <Card className="animate-in overflow-hidden border-destructive/40">
          <CardHeader className="pb-3 sm:pb-3">
            <CardTitle className="flex items-center gap-2 text-destructive"><TriangleAlert className="size-4" aria-hidden /> Missing products ({check.missing.length})</CardTitle>
            <CardDescription>Should have come back from this trip but were not found at the unload.</CardDescription>
          </CardHeader>
          <Table aria-label="Missing products">
            <THead><TR><TH>Product</TH><TH>From</TH><TH className="text-right">Missing</TH></TR></THead>
            <TBody>
              {check.missing.map((m) => (
                <TR key={m.key}>
                  <TD><strong>{m.name}</strong>{m.sku && <span className="block font-mono text-xs text-subtle">{m.sku}</span>}</TD>
                  <TD>{m.from}</TD>
                  <TD className="text-right text-lg font-extrabold tabular-nums text-destructive">{formatQty(m.quantity, m.unit)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-3 sm:pb-3">
          <CardTitle className="flex items-center gap-2"><PackageOpen className="size-4 text-primary" aria-hidden /> Delivery products to come back ({check.products.length})</CardTitle>
          <CardDescription>Loaded for this trip&apos;s deliveries but not handed to a customer. Count each one when the vehicle unloads and check them in.</CardDescription>
        </CardHeader>
        {check.products.length ? (
          <ProductCheck
            routeId={id}
            date={date}
            canCheck={canCheckProducts}
            rows={check.products.map((x) => ({
              productId: x.productId, unit: x.unit, name: x.name, sku: x.sku, loaded: x.loaded, delivered: x.delivered, back: x.back,
              counted: x.check?.counted ?? null, missing: x.missing, extra: x.extra, by: x.check?.by ?? null,
            }))}
          />
        ) : (
          <CardContent className="flex items-center gap-2 text-sm text-success"><CircleCheck className="size-4" aria-hidden /> Every delivery product was handed over — nothing should come back.</CardContent>
        )}
      </Card>

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-3 sm:pb-3">
          <CardTitle className="flex items-center gap-2"><Gift className="size-4 text-primary" aria-hidden /> Samples to come back ({check.samples.length})</CardTitle>
          <CardDescription>Samples not delivered on this trip. Return each one to inventory, or mark it missing if it is not on the vehicle.</CardDescription>
        </CardHeader>
        {check.samples.length ? (
          <SampleCheck
            routeId={id}
            date={date}
            canCheck={canCheckSamples}
            rows={check.samples.map((s) => ({
              id: s.id, number: s.number, customer: s.customer.shop || s.customer.name, phone: formatPhone(s.customer.phone), lines: s.lines,
              state: s.state, by: s.check?.by ?? null,
            }))}
          />
        ) : (
          <CardContent className="flex items-center gap-2 text-sm text-success"><CircleCheck className="size-4" aria-hidden /> Every sample was delivered — none should come back.</CardContent>
        )}
      </Card>

      {back.drops.length > 0 && (
        <Card className="animate-in overflow-hidden">
          <CardHeader className="pb-3 sm:pb-3">
            <CardTitle>Deliveries not fully handed over ({back.drops.length})</CardTitle>
          </CardHeader>
          <Table>
            <THead><TR><TH>Customer</TH><TH>Delivery</TH><TH>Why</TH><TH>Not delivered</TH></TR></THead>
            <TBody>
              {back.drops.map((x) => (
                <TR key={x.id}>
                  <TD><strong>{x.shop ?? x.customer}</strong><span className="block text-xs text-subtle">{formatPhone(x.phone)}</span></TD>
                  <TD className="whitespace-nowrap"><Link href={`/deliveries/${x.id}`} className="font-mono text-primary">{x.number}</Link><div><Badge variant={DELIVERY_STATUS[x.status].variant}>{DELIVERY_STATUS[x.status].label}</Badge></div></TD>
                  <TD className="text-xs">{x.status === "failed" ? (FAILURE_REASONS[x.failureReason ?? ""] ?? x.failureReason ?? "Failed") : x.status === "partially_delivered" ? "Customer took less" : "Not recorded yet"}{x.note ? ` · ${x.note}` : ""}</TD>
                  <TD>{x.missing.map((m, n) => <div key={n} className="whitespace-nowrap">{m.name} <strong>× {formatQty(m.quantity, m.unit)}</strong></div>)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      <PrintPortal>
        <PrintPage>
          <DocHeader title="Unload check sheet" number={day.route.code} lines={[day.route.name, `Trip of ${formatDate(date)}`]} />
          <DocPanels panels={[
            { title: "Vehicle", lines: [day.vehicle?.registrationNo ?? "Not set"] },
            { title: "Crew", lines: day.crew.length ? day.crew.map((m) => `${TEAM_ROLES[m.role]}: ${m.fullName}`) : ["No crew"] },
            { title: "To check", lines: [`${check.products.length} delivery products`, `${check.samples.length} samples not delivered`, check.missing.length ? `${check.missing.length} missing` : "Nothing missing"] },
          ]} />
          <table className="doc-table">
            <thead><tr><th className="idx">#</th><th>Product</th><th className="num">Loaded</th><th className="num">Delivered</th><th className="num">Should come back</th><th className="num w-20">Counted</th><th className="num w-12">✓</th></tr></thead>
            <tbody>
              {check.products.length ? check.products.map((x, i) => (
                <tr key={x.productId + x.unit}>
                  <td className="idx">{i + 1}</td>
                  <td><span className="font-semibold">{x.name}</span>{x.sku && <span className="sub font-mono">{x.sku}</span>}</td>
                  <td className="num">{formatQty(x.loaded, x.unit)}</td>
                  <td className="num">{formatQty(x.delivered, x.unit)}</td>
                  <td className="num text-[12pt] font-extrabold">{formatQty(x.back, x.unit)}</td>
                  <td className="num box">{x.check ? formatQty(x.check.counted, x.unit) : ""}</td>
                  <td className="num box">{x.check ? (x.missing > 0 ? `−${formatQty(x.missing, x.unit)}` : "✓") : ""}</td>
                </tr>
              )) : <tr><td colSpan={7}>Every delivery product was handed over — nothing should come back.</td></tr>}
            </tbody>
          </table>
          {back.drops.length > 0 && (
            <>
              <h2 className="mt-5 mb-1 text-[9pt] font-bold uppercase">Deliveries not fully handed over</h2>
              <table className="doc-table">
                <thead><tr><th>Customer</th><th>Delivery</th><th>Why</th><th>Not delivered</th></tr></thead>
                <tbody>
                  {back.drops.map((x) => (
                    <tr key={x.id}>
                      <td><span className="font-semibold">{x.shop ?? x.customer}</span><span className="sub">{formatPhone(x.phone)}</span></td>
                      <td className="font-mono">{x.number}</td>
                      <td>{x.status === "failed" ? (FAILURE_REASONS[x.failureReason ?? ""] ?? "Failed") : x.status === "partially_delivered" ? "Customer took less" : "Not recorded yet"}</td>
                      <td>{x.missing.map((m, n) => <div key={n}>{m.name} × {formatQty(m.quantity, m.unit)}</div>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {check.samples.length > 0 && (
            <>
              <h2 className="mt-5 mb-1 text-[9pt] font-bold uppercase">Samples not delivered</h2>
              <table className="doc-table">
                <thead><tr><th>Sample</th><th>Customer</th><th>Products</th><th>Result</th></tr></thead>
                <tbody>
                  {check.samples.map((s) => (
                    <tr key={s.id}>
                      <td className="font-mono">SMP-{s.number}</td>
                      <td>{s.customer.shop || s.customer.name}</td>
                      <td>{s.lines.map((l) => <div key={l.productId}>{l.name} × {formatQty(l.quantity, l.unit)}</div>)}</td>
                      <td>{s.state === "returned" ? "Returned to inventory" : s.state === "missing" ? "Missing" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {check.missing.length > 0 && (
            <>
              <h2 className="mt-5 mb-1 text-[9pt] font-bold uppercase">Missing products</h2>
              <table className="doc-table">
                <thead><tr><th>Product</th><th>From</th><th className="num">Missing</th></tr></thead>
                <tbody>
                  {check.missing.map((m) => <tr key={m.key}><td className="font-semibold">{m.name}</td><td>{m.from}</td><td className="num font-bold">{formatQty(m.quantity, m.unit)}</td></tr>)}
                </tbody>
              </table>
            </>
          )}
          <DocSignatures items={["Unloaded by (team leader)", "Checked by (admin / store)"]} />
          <DocFooter />
        </PrintPage>
      </PrintPortal>
    </>
  );
}
