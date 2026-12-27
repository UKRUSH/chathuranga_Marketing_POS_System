import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/access-denied";
import { BackLink } from "@/components/back-link";
import { PrintButton, PrintPortal } from "@/components/print-portal";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam, isTeamScoped } from "@/lib/data/delivery";
import { routeDay } from "@/lib/data/route-day";
import { routeVisitDates } from "@/lib/data/routes";
import { firstParam } from "@/lib/data/search";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { formatDate, todayIso } from "@/lib/format";
import { DayCrew, DayPrint, DaySections, DayTiles } from "../day-sheet";
import { DayCrewEditor } from "../day-crew-editor";
import { TripMoneyCard } from "../trip-money";
import { dayCandidates } from "@/lib/day-crew";

export const metadata: Metadata = { title: "Route load sheet" };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function Page(props: Props) {
  return (
    <div className="grid gap-5">
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <DayReport {...props} />
      </Suspense>
    </div>
  );
}

async function DayReport({ params, searchParams }: Props) {
  const user = await requireUser();
  const routeViewer = can(user.role, "routes.view") || can(user.role, "customers.view");
  if (!routeViewer && !can(user.role, "delivery.view") && !can(user.role, "delivery.update")) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const visits = await routeVisitDates(id);
  const today = todayIso();
  const asked = firstParam(sp.date);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : visits.find((d) => d >= today) ?? today;
  const day = await routeDay(id, date);
  if (!day) notFound();
  // A crew member only sees the sheets of the vehicle they are on.
  if (isTeamScoped(user) && !routeViewer) {
    const mine = await getMyTeam(user);
    const [team] = mine ? await (await getDb()).select({ vehicleId: schema.teams.vehicleId }).from(schema.teams).where(eq(schema.teams.id, mine.teamId)) : [];
    const inDayCrew = day.crew.some((m) => m.employeeId === user.employeeId);
    if (!day.vehicle || (team?.vehicleId !== day.vehicle.id && !inDayCrew)) return <AccessDenied />;
  }
  const crewEditable = can(user.role, "delivery.manage") && !!day.vehicle?.isActive && date >= today;
  const near = visits.filter((d) => d >= addDays(today, -31) && d <= addDays(today, 62));
  if (!near.includes(date)) near.push(date);
  near.sort();

  return (
    <>
      <BackLink href={`/routes/${id}`} />
      <Card className="animate-in">
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1">
              <p className="text-xs font-bold tracking-wider text-primary uppercase">Route load sheet</p>
              <h1 className="text-2xl font-extrabold tracking-tight">
                <span className="mr-2 rounded-md bg-foreground/8 px-2 py-0.5 font-mono text-sm text-subtle">{day.route.code}</span>
                {day.route.name} · {formatDate(date)}
              </h1>
              {!day.visit && <p className="text-sm text-destructive">The route does not run on this day.</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <form action={`/routes/${id}/day`} className="flex gap-2">
                <Select name="date" defaultValue={date} key={date} aria-label="Day">
                  {near.map((d) => <option key={d} value={d}>{formatDate(d)}{d === today ? " (today)" : ""}</option>)}
                </Select>
                <Button type="submit" variant="outline" size="sm">Show</Button>
              </form>
              <PrintButton label="Print load sheet" variant="primary" />
              <Link href={`/routes/${id}/day/return?date=${date}`} className={buttonVariants({ variant: "outline", size: "sm" })}>Unload check</Link>
              {routeViewer && <Link href={`/routes/${id}?day=${date}#day-sheet`} className={buttonVariants({ variant: "ghost", size: "sm" })}>Route page</Link>}
            </div>
          </div>
          {crewEditable ? (
            <div className="grid gap-2">
              <DayCrew day={day} vehicleOnly />
              <span className="text-xs font-semibold tracking-[0.06em] text-subtle uppercase">Crew for {formatDate(date)} on {day.vehicle!.registrationNo}</span>
              <DayCrewEditor vehicleId={day.vehicle!.id} plate={day.vehicle!.registrationNo} date={date} custom={day.customCrew}
                members={day.crew.map((m) => ({ employeeId: m.employeeId, fullName: m.fullName, phone: m.phone, role: m.role }))}
                candidates={await dayCandidates(date)} editable />
            </div>
          ) : (
            <DayCrew day={day} />
          )}
          <DayTiles day={day} />
        </CardContent>
      </Card>
      {day.vehicle && <TripMoneyCard vehicleId={day.vehicle.id} plate={day.vehicle.registrationNo} date={date} user={user} />}
      <DaySections day={day} />
      <PrintPortal>
        <DayPrint day={day} />
      </PrintPortal>
    </>
  );
}

function addDays(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
