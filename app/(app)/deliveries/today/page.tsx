import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Boxes, ChevronRight, CircleCheck, CircleX, Flag, MapPin, Navigation, PackageCheck, Phone, Truck, Users } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { canWorkOnTeam, getMyTeam, isTeamScoped, teamOptions, teamRun } from "@/lib/data/delivery";
import { vehicleHasStock } from "@/lib/data/vehicle-stock";
import { firstParam } from "@/lib/data/search";
import { DELIVERY_STATUS, FAILURE_REASONS, TEAM_ROLES, VEHICLE_STATUS } from "@/lib/delivery-labels";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { formatQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { endTrip, startRun } from "../actions";
import { serviceTasks } from "@/lib/inquiries";
import { dayCrew, mySheets } from "@/lib/day-crew";
import { ServiceStepButton } from "../../inquiries/controls";
import { ClipboardList, Repeat, Wrench } from "lucide-react";
import { getDb, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";

export const metadata: Metadata = { title: "Today's run" };

type Props = PageProps<"/deliveries/today">;

export default function TodayPage({ searchParams }: Props) {
  return (
    <Suspense
      fallback={
        <div className="grid gap-4">
          <Skeleton className="h-28 rounded-xl" />
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      }
    >
      <Today searchParams={searchParams} />
    </Suspense>
  );
}

async function Today({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "delivery.view") && !can(user.role, "delivery.update")) return <AccessDenied />;
  const sp = await searchParams;
  const today = todayIso();
  const scoped = isTeamScoped(user);

  let teamId: string | null = null;
  let teams: Awaited<ReturnType<typeof teamOptions>> = [];
  if (scoped) {
    const mine = await getMyTeam(user);
    teamId = mine?.isActive ? mine.teamId : null;
  } else {
    teams = await teamOptions();
    const wanted = firstParam(sp.team);
    teamId = teams.find((t) => t.id === wanted)?.id ?? teams[0]?.id ?? null;
  }

  const header = (
    <PageHeader
      eyebrow={formatDate(today)}
      title="Today's run"
      description={scoped ? "Your team's deliveries for today. Tap a delivery to record what was handed over." : "Follow any team's deliveries for today."}
      actions={
        !scoped && teams.length > 1 ? (
          <Form action="/deliveries/today" className="flex gap-2">
            <Select name="team" defaultValue={teamId ?? ""} aria-label="Team" className="min-w-52">
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
            <Button type="submit" variant="secondary">
              Show
            </Button>
          </Form>
        ) : undefined
      }
    />
  );

  const sheets = (await mySheets(user.employeeId, today)).filter((x) => x.date !== today);
  const comingDays = sheets.length > 0 ? (
<Card className="animate-in">
          <CardContent className="grid gap-2 p-4 sm:p-5">
            <h2 className="flex items-center gap-2 font-bold"><ClipboardList className="size-4 text-primary" aria-hidden /> Your coming days</h2>
            <p className="text-xs text-subtle">The days you work on a route. Open a day for what to load, the deliveries (customer, address, package, payment) and the samples.</p>
            <div className="flex flex-wrap gap-2">
              {sheets.map((x) => (
                <Link key={x.date + x.routeId} href={`/routes/${x.routeId}/day?date=${x.date}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  {formatDate(x.date)} · {x.code} {x.name} · <span className="font-mono">{x.plate}</span>
                </Link>
              ))}
            </div>
          </CardContent>
        </Card>
  ) : null;

  if (!teamId) {
    return (
      <>
        {header}
        <Card className="animate-in">
          <EmptyState
            icon={Users}
            title={scoped ? "You're not in a delivery team" : "No active teams"}
            description={scoped ? "Ask the office to add you to a vehicle's crew. Your deliveries will appear here." : "Add a vehicle and its crew under Vehicles."}
            action={
              can(user.role, "delivery.manage") ? (
                <Link href="/vehicles/new" className={buttonVariants()}>
                  New vehicle
                </Link>
              ) : undefined
            }
          />
        </Card>
        {comingDays}
      </>
    );
  }

  const run = await teamRun(teamId, today);
  if (!run) return header;
  const { team, vehicle, deliveries } = run;
  const canAct = await canWorkOnTeam(user, team.id);
  const waiting = deliveries.filter((d) => d.status === "assigned");
  const out = deliveries.filter((d) => d.status === "out_for_delivery");
  const finished = deliveries.filter((d) => d.status !== "assigned" && d.status !== "out_for_delivery");
  const deliveredValue = finished.reduce((s, d) => s + d.deliveredValue, 0);
  const onTrip = vehicle?.status === "on_trip";
  const total = deliveries.length;
  const doneCount = finished.length;
  const hasStock = vehicle ? await vehicleHasStock(vehicle.id) : false;
  const canReturn = canAct && (can(user.role, "transfers.request") || can(user.role, "returns.manage"));
  const service = vehicle ? await serviceTasks(vehicle.id, today) : [];
  const crewToday = vehicle ? await dayCrew(vehicle.id, today) : null;

  // Load sheets: every route this vehicle runs today.
  const todaysRoutes = vehicle
    ? await (await getDb()).select({ id: schema.routes.id, code: schema.routes.code, name: schema.routes.name }).from(schema.routeVisits)
        .innerJoin(schema.routes, eq(schema.routes.id, schema.routeVisits.routeId))
        .where(and(eq(schema.routeVisits.vehicleId, vehicle.id), eq(schema.routeVisits.visitDate, today)))
    : [];
  const replacementTrips = new Set(service.flatMap((x) => (x.trip ? [x.trip.id] : [])));

  return (
    <>
      {header}
      <Card className="animate-in">
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1">
              <p className="text-lg font-bold">{team.name}</p>
              <p className="flex flex-wrap items-center gap-2 text-sm text-subtle">
                <Truck className="size-4" aria-hidden />
                {vehicle ? (
                  <>
                    <span className="font-mono font-semibold text-foreground">{vehicle.registrationNo}</span>
                    <Badge variant={VEHICLE_STATUS[vehicle.status].variant}>{VEHICLE_STATUS[vehicle.status].label}</Badge>
                  </>
                ) : (
                  "No vehicle"
                )}
              </p>
            </div>
            {canAct && (
              <div className="flex flex-wrap gap-2">
                {waiting.length > 0 && (
                  <ActionButton
                    variant="primary"
                    size="md"
                    action={startRun.bind(null, team.id)}
                    confirm={{
                      title: `Start the run with ${waiting.length} deliver${waiting.length === 1 ? "y" : "ies"}?`,
                      description: vehicle ? `${vehicle.registrationNo} will show as on trip until you end the trip.` : "These orders will show as out for delivery.",
                      confirmLabel: "Start run",
                    }}
                  >
                    <Navigation /> Start run
                  </ActionButton>
                )}
                {onTrip && out.length === 0 && waiting.length === 0 && (
                  <ActionButton
                    variant="outline"
                    size="md"
                    action={endTrip.bind(null, team.id)}
                    confirm={{ title: "Back at the depot?", description: `${vehicle?.registrationNo} becomes available again.`, confirmLabel: "End trip" }}
                  >
                    <Flag /> End trip
                  </ActionButton>
                )}
              </div>
            )}
          </div>
          {total > 0 && (
            <div className="grid gap-2">
              <div className="h-2 overflow-hidden rounded-full bg-foreground/8" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={doneCount} aria-label="Deliveries finished">
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.round((doneCount / total) * 100)}%` }} />
              </div>
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
                <span>
                  <strong className="text-foreground">{doneCount}</strong> of {total} finished
                </span>
                {waiting.length > 0 && <span>{waiting.length} waiting to leave</span>}
                {out.length > 0 && <span>{out.length} on the road</span>}
                <span>{formatMoney(deliveredValue)} delivered</span>
              </p>
            </div>
          )}
          {crewToday && crewToday.members.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <Users className="size-4 text-primary" aria-hidden />
              <span className="font-semibold">{crewToday.custom ? "Today's crew:" : "Crew:"}</span>
              {crewToday.members.map((m) => <span key={m.employeeId}><span className="text-subtle">{TEAM_ROLES[m.role]}</span> {m.fullName}</span>)}
            </p>
          )}
          {todaysRoutes.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {todaysRoutes.map((r) => (
                <Link key={r.id} href={`/routes/${r.id}/day?date=${today}`} className={buttonVariants({ variant: "primary", size: "sm" })}>
                  <ClipboardList /> Load sheet · {r.code} {r.name}
                </Link>
              ))}
            </div>
          )}
          {vehicle && (hasStock || canReturn) && (
            <div className="flex flex-wrap gap-2">
              <Link href={`/vehicles/${vehicle.id}/stock`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Boxes /> Stock on board
              </Link>
            </div>
          )}
          {vehicle?.status === "maintenance" && waiting.length > 0 && (
            <Alert variant="warning" title="Vehicle in maintenance">
              The run can&apos;t start until the office marks {vehicle.registrationNo} available.
            </Alert>
          )}
        </CardContent>
      </Card>

      {comingDays}

      {service.length > 0 && (
        <Card className="animate-in border-[color-mix(in_oklch,var(--chart-3)_45%,var(--border))]">
          <CardContent className="grid gap-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <Wrench className="size-4 text-primary" aria-hidden />
              <h2 className="font-bold">Customer service on today&apos;s route</h2>
              <Badge variant="warning">{service.filter((x) => x.dueNow).length} to do</Badge>
            </div>
            <ul className="grid gap-2">
              {service.map((x) => {
                const q = x.inquiry;
                const items = (q.lines ?? []).map((l) => `${l.name} × ${formatQty(l.quantity, l.unit)}`).join(", ");
                const task =
                  q.stage === "deliver_new" ? "Give the NEW product and take the OLD damaged one"
                  : q.stage === "return_old" ? "Return the OLD damaged product to the warehouse"
                  : q.stage === "collect" ? "Collect the damaged product for repair"
                  : q.stage === "repairing" ? "At the office for repair — nothing to do yet"
                  : "Give the FIXED product back to the customer";
                return (
                  <li key={q.id} className={cn("grid gap-1.5 rounded-lg border border-border p-3 text-sm", !x.dueNow && "opacity-70")}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={q.action === "replace" ? "default" : "muted"}>{q.action === "replace" ? <><Repeat className="size-3" /> Replace</> : <><Wrench className="size-3" /> Repair</>}</Badge>
                      <strong>{x.shop ?? x.customer}</strong>
                      {x.stop != null && <span className="text-xs text-subtle">Stop {x.stop}</span>}
                      <span className="font-mono text-xs text-subtle">{x.route} · {x.orderNumber}</span>
                    </div>
                    <p className="font-semibold">{task}</p>
                    <p className="text-subtle">{items}</p>
                    {x.address && <p className="flex items-start gap-1.5 text-xs text-subtle"><MapPin className="mt-0.5 size-3 shrink-0" aria-hidden />{x.address}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={`tel:${x.phone}`} className={buttonVariants({ variant: "outline", size: "sm" })}><Phone /> {formatPhone(x.phone)}</a>
                      {q.stage === "deliver_new" && (x.trip
                        ? <Link href={`/deliveries/${x.trip.id}`} className={buttonVariants({ size: "sm" })}>Open {x.trip.number} — mark delivered when swapped</Link>
                        : <span className="text-xs text-destructive">Replacement not on a delivery yet — ask the office.</span>)}
                      {canAct && q.stage === "return_old" && <ServiceStepButton id={q.id} step="warehouse" variant="primary" />}
                      {canAct && q.stage === "collect" && <ServiceStepButton id={q.id} step="collected" variant="primary" />}
                      {canAct && q.stage === "return" && <ServiceStepButton id={q.id} step="returned" variant="primary" />}
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {total === 0 ? (
        <Card className="animate-in">
          <EmptyState icon={PackageCheck} title="Nothing to deliver today" description="Orders appear here when the office assigns them to this team." />
        </Card>
      ) : (
        <ol className="grid gap-3">
          {deliveries.map((d, i) => {
            const status = DELIVERY_STATUS[d.status];
            const finishedRow = d.status !== "assigned" && d.status !== "out_for_delivery";
            return (
              <li key={d.id}>
                <Card className={cn("animate-in relative transition-shadow hover:shadow-[var(--shadow-card)]", finishedRow && "opacity-75")}>
                  <CardContent className="flex items-start gap-3 p-4 sm:p-5">
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                        d.status === "failed" ? "bg-destructive/12 text-destructive" : finishedRow ? "bg-success/15 text-success" : "bg-primary/12 text-primary",
                      )}
                      aria-hidden
                    >
                      {d.status === "failed" ? <CircleX className="size-4" /> : finishedRow ? <CircleCheck className="size-4" /> : i + 1}
                    </span>
                    <div className="grid min-w-0 flex-1 gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/deliveries/${d.id}`} className="font-semibold after:absolute after:inset-0 hover:text-primary">
                          {d.businessName ?? d.customerName}
                        </Link>
                        <Badge variant={status.variant}>{status.label}</Badge>
                        {!finishedRow && d.deliveryDate < today && <Badge variant="destructive">Overdue</Badge>}
                        {d.onVehicle && <Badge variant="solid">Loaded</Badge>}
                        {replacementTrips.has(d.id) && <Badge variant="warning">Replacement · collect old product</Badge>}
                      </div>
                      <p className="flex items-start gap-1.5 text-sm text-subtle">
                        <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                        <span className="line-clamp-2">
                          {d.deliveryAddress}
                          {d.areaName ? ` · ${d.areaName}` : ""}
                        </span>
                      </p>
                      <p className="text-xs text-subtle">
                        <span className="font-mono">{d.orderNumber}</span> · {d.items} product{d.items === 1 ? "" : "s"}, {formatQty(d.units)} units ·{" "}
                        {finishedRow ? `${formatMoney(d.deliveredValue)} delivered` : formatMoney(d.orderTotal)}
                        {d.status === "failed" && d.failureReason ? ` · ${FAILURE_REASONS[d.failureReason] ?? d.failureReason}` : ""}
                        {d.receiverName ? ` · received by ${d.receiverName}` : ""}
                      </p>
                    </div>
                    <div className="relative z-10 flex shrink-0 items-center gap-1">
                      {!finishedRow && (
                        <a href={`tel:${d.contactPhone}`} className={buttonVariants({ variant: "outline", size: "icon" })} aria-label={`Call ${formatPhone(d.contactPhone)}`} title={formatPhone(d.contactPhone)}>
                          <Phone />
                        </a>
                      )}
                      <ChevronRight className="size-5 text-subtle" aria-hidden />
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
