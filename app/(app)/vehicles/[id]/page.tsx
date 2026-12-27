import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Boxes, CalendarClock, CalendarDays, CircleCheck, CircleX, FileText, Gauge, Pencil, Power, PowerOff, Route as RouteIcon, ShieldCheck, StickyNote, Truck, UserMinus, Users, Wrench } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { CardSkeleton, Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getVehicle, listDeliveries } from "@/lib/data/delivery";
import { crewCandidates, routeChoices, vehicleCrew, vehicleRoutePlan, vehicleTrips } from "@/lib/data/fleet";
import { firstParam } from "@/lib/data/search";
import { crewRoleOf, expiryState, TEAM_ROLES, VEHICLE_STATUS, VEHICLE_TYPES } from "@/lib/delivery-labels";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import type { TeamMemberRole } from "@/lib/db/schema";
import { describeVisit } from "@/lib/route-labels";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { DeliveryTable } from "../../deliveries/delivery-table";
import { removeCrewMember, setVehicleActive, setVehicleStatus } from "../actions";
import { removeRouteFromVehicle } from "../../routes/actions";
import { AssignRouteButton } from "../assign-route-button";
import { AddCrewMember } from "./crew-controls";
import { ExpiryDate } from "../expiry-badge";

export const metadata: Metadata = { title: "Vehicle" };

type Props = PageProps<"/vehicles/[id]">;

export default function VehiclePage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/vehicles" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Vehicles
      </Link>
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-32 rounded-xl" />
            <CardSkeleton />
          </div>
        }
      >
        <VehicleDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function VehicleDetail({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("delivery.view");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getVehicle(id);
  if (!data) notFound();
  const { vehicle: v, teamName, stats } = data;
  const manage = can(user.role, "delivery.manage");
  const plan = manage || can(user.role, "routes.manage");
  const today = todayIso();
  const routes = plan && v.isActive ? await routeChoices() : [];
  const status = VEHICLE_STATUS[v.status];
  const docProblems = [
    expiryState(v.insuranceExpiry, today) === "expired" && "insurance has expired",
    expiryState(v.licenceExpiry, today) === "expired" && "revenue licence has expired",
  ].filter(Boolean);
  const done = stats.completed + stats.failed;

  const tiles = [
    { label: "Deliveries completed", value: String(stats.completed), icon: CircleCheck },
    { label: "Success rate", value: done ? `${Math.round((stats.completed / done) * 100)}%` : "—", icon: Gauge },
    { label: "Value delivered", value: formatMoney(stats.value), icon: Truck },
    { label: "Last run", value: stats.lastRunAt ? formatDateTime(stats.lastRunAt) : "Never", icon: CalendarClock },
  ];

  return (
    <>
      {firstParam(sp.created) && <Alert variant="success" title="Vehicle saved">Add its crew below, then assign it a route for the days it runs.</Alert>}
      {firstParam(sp.updated) && <Alert variant="success">Changes saved.</Alert>}
      {docProblems.length > 0 && (
        <Alert variant="error" title="Documents expired">
          The {docProblems.join(" and the ")}. Renew before the next run.
        </Alert>
      )}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Truck className="size-7" aria-hidden />
            </span>
            <div className="grid gap-1">
              <h1 className="font-mono text-2xl font-extrabold tracking-tight">{v.registrationNo}</h1>
              <div className="flex flex-wrap items-center gap-2 text-sm text-subtle">
                <span>
                  {VEHICLE_TYPES[v.type] ?? v.type}
                  {v.makeModel ? ` · ${v.makeModel}` : ""}
                </span>
                {v.isActive ? <Badge variant={status.variant}>{status.label}</Badge> : <Badge variant="muted">Deactivated</Badge>}
              </div>
            </div>
          </div>
          {(manage || plan) && (
            <div className="flex flex-wrap gap-2">
              {plan && v.isActive && <AssignRouteButton vehicleId={v.id} plate={v.registrationNo} routes={routes} today={today} variant="primary" />}
              {manage && (
              <Link href={`/vehicles/${v.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Pencil /> Edit
              </Link>
              )}
              {manage && v.isActive && v.status === "available" && (
                <ActionButton
                  action={setVehicleStatus.bind(null, v.id, "maintenance")}
                  confirm={{ title: `Send ${v.registrationNo} to maintenance?`, description: "Its team can't start a delivery run until it's marked available again.", confirmLabel: "Mark in maintenance" }}
                >
                  <Wrench /> Maintenance
                </ActionButton>
              )}
              {manage && v.isActive && v.status !== "available" && (
                <ActionButton
                  action={setVehicleStatus.bind(null, v.id, "available")}
                  confirm={{
                    title: `Mark ${v.registrationNo} available?`,
                    description: v.status === "on_trip" ? "Only do this if the team forgot to end its trip. Deliveries still out must be recorded first." : "It's back from the garage and ready for runs.",
                    confirmLabel: "Mark available",
                  }}
                >
                  <CircleCheck /> Mark available
                </ActionButton>
              )}
              {!manage ? null : v.isActive ? (
                <ActionButton
                  variant="destructive-outline"
                  action={setVehicleActive.bind(null, v.id, false)}
                  confirm={{ title: `Deactivate ${v.registrationNo}?`, description: "For sold or scrapped vehicles. Its delivery history is kept.", confirmLabel: "Deactivate", destructive: true }}
                >
                  <PowerOff /> Deactivate
                </ActionButton>
              ) : (
                <ActionButton action={setVehicleActive.bind(null, v.id, true)}>
                  <Power /> Reactivate
                </ActionButton>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map(({ label, value, icon: Icon }) => (
          <Card key={label} className="animate-in">
            <CardContent className="flex items-center gap-3 p-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="grid min-w-0 leading-tight">
                <span className="truncate text-lg font-extrabold tabular-nums">{value}</span>
                <span className="text-xs text-subtle">{label}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Details and stock side by side; the deliveries table gets the full width below. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="animate-in">
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 text-sm">
              <div className="flex gap-3">
                <Gauge className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs font-semibold text-subtle">Load capacity</dt>
                  <dd>{v.capacityKg ? `${v.capacityKg.toLocaleString("en")} kg` : "—"}</dd>
                </div>
              </div>
              <div className="flex gap-3">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div className="grid gap-1">
                  <dt className="text-xs font-semibold text-subtle">Insurance expires</dt>
                  <dd>
                    <ExpiryDate date={v.insuranceExpiry} today={today} />
                  </dd>
                  <dt className="text-xs font-semibold text-subtle">Revenue licence expires</dt>
                  <dd>
                    <ExpiryDate date={v.licenceExpiry} today={today} />
                  </dd>
                </div>
              </div>
              {v.notes && (
                <div className="flex gap-3">
                  <StickyNote className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <div>
                    <dt className="text-xs font-semibold text-subtle">Notes</dt>
                    <dd className="whitespace-pre-line">{v.notes}</dd>
                  </div>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>
        <Card className="animate-in content-start">
          <CardContent className="grid gap-3">
            <div className="flex items-center gap-3">
              <span className="surface-muted flex size-11 shrink-0 items-center justify-center rounded-lg text-primary">
                <Boxes className="size-5" aria-hidden />
              </span>
              <div className="grid gap-0.5">
                <p className="font-semibold">Vehicle stock</p>
                <p className="text-sm text-subtle">What&apos;s on board, every movement, and the daily report.</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/vehicles/${v.id}/stock`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Boxes /> Stock on board
              </Link>
              <Link href={`/vehicles/${v.id}/daily-report`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <CalendarClock /> Daily report
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Suspense fallback={<CardSkeleton />}>
          <CrewCard vehicleId={v.id} active={v.isActive} manage={manage} />
        </Suspense>
        <Suspense fallback={<CardSkeleton />}>
          <RoutePlanCard vehicleId={v.id} plate={v.registrationNo} today={today} plan={plan && v.isActive} routes={routes} />
        </Suspense>
      </div>
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <TripsCard vehicleId={v.id} today={today} />
      </Suspense>
      <Suspense fallback={<TableSkeleton rows={5} />}>
        <RecentDeliveries vehicleId={v.id} teamName={teamName} />
      </Suspense>
    </>
  );
}

async function RecentDeliveries({ vehicleId, teamName }: { vehicleId: string; teamName: string | null }) {
  const { user } = await authorize("delivery.view");
  const { rows, total } = await listDeliveries({ vehicleId, page: 1, pageSize: 10 }, user);
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>Recent deliveries</CardTitle>
        <CardDescription>{total ? `${total} deliver${total === 1 ? "y" : "ies"} with this vehicle` : "Nothing delivered with this vehicle yet"}</CardDescription>
      </CardHeader>
      {rows.length === 0 ? (
        <EmptyState icon={CircleX} title="No deliveries yet" className="py-10" />
      ) : (
        // Compact: area under the customer. The team column only matters when some went out with another team.
        <DeliveryTable rows={rows} compact showTeam={rows.some((r) => r.teamName !== teamName)} />
      )}
    </Card>
  );
}

/* ---------------- Crew ---------------- */

async function CrewCard({ vehicleId, active, manage }: { vehicleId: string; active: boolean; manage: boolean }) {
  const editable = manage && active;
  const [{ members }, candidates] = await Promise.all([vehicleCrew(vehicleId), editable ? crewCandidates() : Promise.resolve([])]);
  const leader = members.find((m) => m.role === "leader");
  const roles = Object.keys(TEAM_ROLES) as TeamMemberRole[];
  return (
    <Card className="animate-in content-start" id="crew">
      <CardHeader className="pb-3 sm:pb-3">
        <CardTitle className="flex items-center gap-2">
          <Users className="size-4 text-primary" aria-hidden /> Crew
        </CardTitle>
        <CardDescription>
          {members.length
            ? `${members.length} ${members.length === 1 ? "person" : "people"}${leader ? ` · led by ${leader.fullName}` : " · no leader yet"}`
            : active
              ? "Nobody on this vehicle yet. Add people to each role — only employees with that designation are listed."
              : "Deactivated — no crew."}
          {!active && members.length > 0 && " · Deactivated: the crew is kept as it is."}
        </CardDescription>
      </CardHeader>
      {(members.length > 0 || editable) && (
        <div className="divide-y divide-border border-t border-border">
          {roles.map((role) => {
            const inRole = members.filter((m) => m.role === role);
            if (!editable && inRole.length === 0) return null;
            return (
              <section key={role} className="grid gap-2 px-5 py-3 sm:px-6" aria-label={TEAM_ROLES[role]}>
                <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-subtle">
                  {TEAM_ROLES[role]}
                  <Badge variant={role === "leader" ? "default" : "muted"}>{inRole.length}</Badge>
                </h3>
                {inRole.length > 0 && (
                  <ul className="grid gap-1.5">
                    {inRole.map((m) => (
                      <li key={m.id} className="flex items-center justify-between gap-3">
                        <span className="grid min-w-0 leading-tight">
                          <Link href={`/employees/${m.employeeId}`} className="font-semibold hover:text-primary">
                            {m.fullName}
                          </Link>
                          <span className="text-xs text-subtle">
                            <span className="font-mono">{m.code}</span>
                            {m.phone ? ` · ${formatPhone(m.phone)}` : ""}
                            {m.username ? ` · login ${m.username}` : " · no login"}
                          </span>
                        </span>
                        {manage && (
                          <ActionButton
                            variant="ghost"
                            size="icon-sm"
                            className="text-destructive hover:bg-destructive/8 hover:text-destructive"
                            action={removeCrewMember.bind(null, vehicleId, m.id)}
                            confirm={{ title: `Remove ${m.fullName} from this crew?`, description: "They can then join another vehicle.", confirmLabel: "Remove", destructive: true }}
                          >
                            <UserMinus />
                            <span className="sr-only">Remove {m.fullName}</span>
                          </ActionButton>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {editable && !(role === "leader" && leader) && (
                  <AddCrewMember vehicleId={vehicleId} role={role} candidates={candidates.filter((c) => crewRoleOf(c.designation) === role)} />
                )}
              </section>
            );
          })}
        </div>
      )}
    </Card>
  );
}

/* ---------------- Route plan ---------------- */

async function RoutePlanCard({ vehicleId, plate, today, plan, routes }: { vehicleId: string; plate: string; today: string; plan: boolean; routes: { id: string; code: string; name: string }[] }) {
  const days = await vehicleRoutePlan(vehicleId, today);
  return (
    <Card className="animate-in content-start">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 pb-3 sm:pb-3">
        <div className="grid gap-1">
          <CardTitle className="flex items-center gap-2">
            <RouteIcon className="size-4 text-primary" aria-hidden /> Route plan
          </CardTitle>
          <CardDescription>{days.length ? `${days.length} route day${days.length === 1 ? "" : "s"} ahead` : "No route assigned for the coming days."}</CardDescription>
        </div>
        {plan && <AssignRouteButton vehicleId={vehicleId} plate={plate} routes={routes} today={today} />}
      </CardHeader>
      {days.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {days.map((d) => (
            <li key={`${d.date}-${d.routeId}`} className="flex items-center justify-between gap-3 px-5 py-2.5 sm:px-6">
              <span className="flex min-w-0 items-center gap-3">
                <span className={d.date === today ? "w-24 shrink-0 text-sm font-bold text-primary" : "w-24 shrink-0 text-sm font-semibold"}>{describeVisit(d.date, today)}</span>
                <Link href={`/routes/${d.routeId}`} className="min-w-0 truncate text-sm hover:text-primary">
                  <span className="font-mono text-xs font-semibold text-subtle">{d.code}</span> {d.name}
                  <span className="text-xs text-subtle"> · {d.stops} stop{d.stops === 1 ? "" : "s"}</span>
                </Link>
              </span>
              {plan && (
                <ActionButton
                  variant="ghost"
                  size="icon-sm"
                  action={removeRouteFromVehicle.bind(null, vehicleId, d.routeId, d.date)}
                  confirm={{ title: `Take ${plate} off ${d.code} on ${formatDate(d.date)}?`, description: "The route keeps the day, without a vehicle.", confirmLabel: "Take off" }}
                >
                  <CircleX />
                  <span className="sr-only">Take off this route day</span>
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ---------------- Trips (one per working day) ---------------- */

async function TripsCard({ vehicleId, today }: { vehicleId: string; today: string }) {
  const trips = await vehicleTrips(vehicleId, today, 30);
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle className="flex items-center gap-2">
          <CalendarDays className="size-4 text-primary" aria-hidden /> Trips
        </CardTitle>
        <CardDescription>Each day the vehicle worked — route, stock, deliveries, sales and money. Open a day for its full report.</CardDescription>
      </CardHeader>
      {trips.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No trips yet" className="py-10" />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Date · route</TH>
              <TH className="text-right">Loaded</TH>
              <TH className="text-right">Deliveries</TH>
              <TH className="text-right">Delivered value</TH>
              <TH className="text-right">POS sales</TH>
              <TH className="text-right">Collected</TH>
              <TH>Return</TH>
              <TH className="text-right">
                <span className="sr-only">Report</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {trips.map((t) => (
              <TR key={t.date} className="relative">
                <TD>
                  <div className="grid min-w-40 leading-tight">
                    <Link href={`/vehicles/${vehicleId}/daily-report?date=${t.date}`} className="font-semibold after:absolute after:inset-0 hover:text-primary">
                      {t.date === today ? "Today" : formatDate(t.date)}
                    </Link>
                    <span className="text-xs text-subtle">{t.routes ?? "No route"}</span>
                  </div>
                </TD>
                <TD className="text-right tabular-nums">{t.loads ? <span title={`${t.loads} loading${t.loads === 1 ? "" : "s"}`}>{formatQty(t.loadedQty)}</span> : <span className="text-subtle">—</span>}</TD>
                <TD className="text-right whitespace-nowrap tabular-nums">
                  {t.deliveries ? (
                    <span className="grid justify-items-end leading-tight">
                      <span className="font-semibold">
                        {t.delivered} / {t.deliveries}
                      </span>
                      {t.failed > 0 && <span className="text-xs text-destructive">{t.failed} failed</span>}
                    </span>
                  ) : (
                    <span className="text-subtle">—</span>
                  )}
                </TD>
                <TD className="text-right whitespace-nowrap tabular-nums">{t.deliveredValue ? formatMoney(t.deliveredValue) : <span className="text-subtle">—</span>}</TD>
                <TD className="text-right whitespace-nowrap tabular-nums">
                  {t.sales ? (
                    <span className="grid justify-items-end leading-tight">
                      <span className="font-semibold">{formatMoney(t.salesValue)}</span>
                      <span className="text-xs text-subtle">
                        {t.sales} invoice{t.sales === 1 ? "" : "s"}
                      </span>
                    </span>
                  ) : (
                    <span className="text-subtle">—</span>
                  )}
                </TD>
                <TD className="text-right whitespace-nowrap tabular-nums">{t.collected ? formatMoney(t.collected) : <span className="text-subtle">—</span>}</TD>
                <TD className="whitespace-nowrap">
                  {t.returnStatus === "posted" ? (
                    <Badge variant={t.discrepancies ? "warning" : "success"}>{t.discrepancies ? `Checked · ${t.discrepancies} diff.` : "Checked"}</Badge>
                  ) : t.returnStatus === "pending" ? (
                    <Badge variant="warning">To check</Badge>
                  ) : (
                    <span className="text-xs text-subtle">—</span>
                  )}
                </TD>
                <TD className="text-right">
                  <span className={buttonVariants({ variant: "ghost", size: "sm" })}>
                    <FileText /> Report
                  </span>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
