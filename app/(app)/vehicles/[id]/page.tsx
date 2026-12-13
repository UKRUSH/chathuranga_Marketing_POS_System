import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Boxes, CalendarClock, CircleCheck, CircleX, Gauge, Pencil, Power, PowerOff, ShieldCheck, StickyNote, Truck, Users, Wrench } from "lucide-react";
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
import { firstParam } from "@/lib/data/search";
import { expiryState, VEHICLE_STATUS, VEHICLE_TYPES } from "@/lib/delivery-labels";
import { formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { DeliveryTable } from "../../deliveries/delivery-table";
import { setVehicleActive, setVehicleStatus } from "../actions";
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
  const { vehicle: v, teamId, teamName, stats } = data;
  const manage = can(user.role, "delivery.manage");
  const today = todayIso();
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
      {firstParam(sp.created) && <Alert variant="success" title="Vehicle saved">Give it to a team from the team&apos;s page (Teams → Edit).</Alert>}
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
          {manage && (
            <div className="flex flex-wrap gap-2">
              <Link href={`/vehicles/${v.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Pencil /> Edit
              </Link>
              {v.isActive && v.status === "available" && (
                <ActionButton
                  action={setVehicleStatus.bind(null, v.id, "maintenance")}
                  confirm={{ title: `Send ${v.registrationNo} to maintenance?`, description: "Its team can't start a delivery run until it's marked available again.", confirmLabel: "Mark in maintenance" }}
                >
                  <Wrench /> Maintenance
                </ActionButton>
              )}
              {v.isActive && v.status !== "available" && (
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
              {v.isActive ? (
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

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid content-start gap-6">
          <Card className="animate-in">
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 text-sm">
                <div className="flex gap-3">
                  <Users className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <div>
                    <dt className="text-xs font-semibold text-subtle">Team</dt>
                    <dd>
                      {teamId ? (
                        <Link href={`/teams/${teamId}`} className="font-semibold hover:text-primary hover:underline">
                          {teamName}
                        </Link>
                      ) : (
                        <span className="text-subtle">Not given to a team</span>
                      )}
                    </dd>
                  </div>
                </div>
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
          <Card className="animate-in">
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
        <div className="lg:col-span-2">
          <Suspense fallback={<TableSkeleton rows={5} />}>
            <RecentDeliveries vehicleId={v.id} />
          </Suspense>
        </div>
      </div>
    </>
  );
}

async function RecentDeliveries({ vehicleId }: { vehicleId: string }) {
  const { user } = await authorize("delivery.view");
  const { rows, total } = await listDeliveries({ vehicleId, page: 1, pageSize: 10 }, user);
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="pb-4 sm:pb-4">
        <CardTitle>Recent deliveries</CardTitle>
        <CardDescription>{total ? `${total} deliver${total === 1 ? "y" : "ies"} with this vehicle` : "Nothing delivered with this vehicle yet"}</CardDescription>
      </CardHeader>
      {rows.length === 0 ? <EmptyState icon={CircleX} title="No deliveries yet" className="py-10" /> : <DeliveryTable rows={rows} />}
    </Card>
  );
}
