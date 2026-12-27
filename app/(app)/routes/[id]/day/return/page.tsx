import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { CircleCheck, PackageOpen } from "lucide-react";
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
import { routeDay, routeDayReturns } from "@/lib/data/route-day";
import { firstParam } from "@/lib/data/search";
import { getDb, schema } from "@/lib/db";
import { DELIVERY_STATUS, FAILURE_REASONS, TEAM_ROLES } from "@/lib/delivery-labels";
import { formatDate, todayIso } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";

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

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-3 sm:pb-3">
          <CardTitle className="flex items-center gap-2"><PackageOpen className="size-4 text-primary" aria-hidden /> Products to come back ({back.toReturn.length})</CardTitle>
          <CardDescription>Loaded for this trip but not handed to a customer — count each one when the vehicle unloads.</CardDescription>
        </CardHeader>
        {back.toReturn.length ? (
          <Table aria-label="Products to come back">
            <THead><TR><TH>Product</TH><TH className="text-right">Loaded</TH><TH className="text-right">Delivered</TH><TH className="text-right">Should come back</TH></TR></THead>
            <TBody>
              {back.toReturn.map((x) => (
                <TR key={x.productId + x.unit}>
                  <TD><strong>{x.name}</strong>{x.sku && <span className="block font-mono text-xs text-subtle">{x.sku}</span>}</TD>
                  <TD className="text-right tabular-nums">{formatQty(x.loaded, x.unit)}</TD>
                  <TD className="text-right tabular-nums">{formatQty(x.delivered, x.unit)}</TD>
                  <TD className="text-right text-xl font-extrabold tabular-nums text-primary">{formatQty(x.back, x.unit)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <CardContent className="flex items-center gap-2 text-sm text-success"><CircleCheck className="size-4" aria-hidden /> Everything loaded was delivered — nothing should come back.</CardContent>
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

      {back.samples.length > 0 && (
        <Card className="animate-in overflow-hidden">
          <CardHeader className="pb-3 sm:pb-3">
            <CardTitle>Samples not delivered ({back.samples.length})</CardTitle>
          </CardHeader>
          <Table>
            <THead><TR><TH>Sample</TH><TH>Customer</TH><TH>Products</TH></TR></THead>
            <TBody>
              {back.samples.map((s) => (
                <TR key={s.id}>
                  <TD className="font-mono font-semibold">SMP-{s.number}</TD>
                  <TD><strong>{s.customer.shop || s.customer.name}</strong><span className="block text-xs text-subtle">{formatPhone(s.customer.phone)}</span></TD>
                  <TD>{s.lines.map((l) => <div key={l.productId} className="whitespace-nowrap">{l.name} <strong>× {formatQty(l.quantity, l.unit)}</strong></div>)}</TD>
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
            { title: "To check", lines: [`${back.toReturn.length} products`, `${back.drops.length} deliveries not fully handed over`, `${back.samples.length} samples not delivered`] },
          ]} />
          <table className="doc-table">
            <thead><tr><th className="idx">#</th><th>Product</th><th className="num">Loaded</th><th className="num">Delivered</th><th className="num">Should come back</th><th className="num w-20">Counted</th><th className="num w-12">✓</th></tr></thead>
            <tbody>
              {back.toReturn.length ? back.toReturn.map((x, i) => (
                <tr key={x.productId + x.unit}>
                  <td className="idx">{i + 1}</td>
                  <td><span className="font-semibold">{x.name}</span>{x.sku && <span className="sub font-mono">{x.sku}</span>}</td>
                  <td className="num">{formatQty(x.loaded, x.unit)}</td>
                  <td className="num">{formatQty(x.delivered, x.unit)}</td>
                  <td className="num text-[12pt] font-extrabold">{formatQty(x.back, x.unit)}</td>
                  <td className="num box" />
                  <td className="num box" />
                </tr>
              )) : <tr><td colSpan={7}>Everything loaded was delivered — nothing should come back.</td></tr>}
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
          {back.samples.length > 0 && (
            <>
              <h2 className="mt-5 mb-1 text-[9pt] font-bold uppercase">Samples not delivered</h2>
              <table className="doc-table">
                <thead><tr><th>Sample</th><th>Customer</th><th>Products</th></tr></thead>
                <tbody>
                  {back.samples.map((s) => (
                    <tr key={s.id}><td className="font-mono">SMP-{s.number}</td><td>{s.customer.shop || s.customer.name}</td><td>{s.lines.map((l) => <div key={l.productId}>{l.name} × {formatQty(l.quantity, l.unit)}</div>)}</td></tr>
                  ))}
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
