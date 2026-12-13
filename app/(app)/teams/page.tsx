import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, MapPin, Plus, Truck, UserRound, Users } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { isTeamScoped, listTeams } from "@/lib/data/delivery";
import { firstParam } from "@/lib/data/search";
import { VEHICLE_STATUS } from "@/lib/delivery-labels";
import { formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Delivery teams" };

type Props = PageProps<"/teams">;

export default function TeamsPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Delivery teams"
        description="Who delivers where: each team's leader, members, vehicle, areas and the last 30 days' results."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-32 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense
        fallback={
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-64 rounded-xl" />
            ))}
          </div>
        }
      >
        <TeamGrid searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const { allowed } = await authorize("delivery.manage");
  if (!allowed) return null;
  return (
    <Link href="/teams/new" className={buttonVariants()}>
      <Plus /> New team
    </Link>
  );
}

async function TeamGrid({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("delivery.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const showInactive = firstParam(sp.status) === "all";
  const teams = await listTeams(user, { today: todayIso(), status: showInactive ? "all" : "" });
  const manage = can(user.role, "delivery.manage");

  if (teams.length === 0) {
    return (
      <Card className="animate-in">
        <EmptyState
          icon={Users}
          title={isTeamScoped(user) ? "You're not in a delivery team" : "No delivery teams yet"}
          description={isTeamScoped(user) ? "Ask the office to add you to a team." : "Create a team for each vehicle route: a leader, the people who travel with them, the vehicle and its areas."}
          action={
            manage ? (
              <Link href="/teams/new" className={buttonVariants()}>
                <Plus /> New team
              </Link>
            ) : undefined
          }
        />
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {teams.map((row) => {
          const { team } = row;
          const done = row.completed + row.failed;
          return (
            <Card key={team.id} className={cn("animate-in relative flex flex-col transition-shadow hover:shadow-[var(--shadow-card)]", !team.isActive && "opacity-70")}>
              <CardContent className="grid flex-1 content-start gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="grid gap-0.5">
                    <Link href={`/teams/${team.id}`} className="text-lg font-bold tracking-tight after:absolute after:inset-0 hover:text-primary">
                      {team.name}
                    </Link>
                    <p className="flex items-center gap-1.5 text-sm text-subtle">
                      <UserRound className="size-3.5" aria-hidden /> {row.leaderName ?? "No leader"} · {row.memberCount} {row.memberCount === 1 ? "person" : "people"}
                    </p>
                  </div>
                  {!team.isActive ? (
                    <Badge variant="muted">Inactive</Badge>
                  ) : row.todayOpen > 0 ? (
                    <Badge variant="warning">{row.todayOpen} to deliver</Badge>
                  ) : null}
                </div>
                <dl className="grid gap-2 text-sm">
                  <div className="flex items-center gap-2">
                    <Truck className="size-4 shrink-0 text-primary" aria-hidden />
                    <dt className="sr-only">Vehicle</dt>
                    <dd className="flex flex-wrap items-center gap-2">
                      {row.registrationNo ? (
                        <>
                          <span className="font-mono font-semibold">{row.registrationNo}</span>
                          {row.vehicleStatus && <Badge variant={VEHICLE_STATUS[row.vehicleStatus].variant}>{VEHICLE_STATUS[row.vehicleStatus].label}</Badge>}
                        </>
                      ) : (
                        <span className="text-subtle">No vehicle</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex items-start gap-2">
                    <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    <dt className="sr-only">Areas</dt>
                    <dd className={row.areaNames ? "" : "text-subtle"}>{row.areaNames ?? "No areas"}</dd>
                  </div>
                  <div className="flex items-center gap-2">
                    <CalendarCheck className="size-4 shrink-0 text-primary" aria-hidden />
                    <dt className="sr-only">Today</dt>
                    <dd>{row.today ? `${row.today} deliver${row.today === 1 ? "y" : "ies"} scheduled today` : <span className="text-subtle">Nothing scheduled today</span>}</dd>
                  </div>
                </dl>
              </CardContent>
              <div className="grid grid-cols-3 divide-x divide-border border-t border-border text-center">
                <div className="px-2 py-3">
                  <p className="text-lg font-extrabold tabular-nums">{row.completed}</p>
                  <p className="text-[11px] text-subtle">delivered · 30d</p>
                </div>
                <div className="px-2 py-3">
                  <p className="text-lg font-extrabold tabular-nums">{done ? `${Math.round((row.completed / done) * 100)}%` : "—"}</p>
                  <p className="text-[11px] text-subtle">success rate</p>
                </div>
                <div className="px-2 py-3">
                  <p className="truncate text-sm font-extrabold tabular-nums leading-7">{formatMoney(row.deliveredValue)}</p>
                  <p className="text-[11px] text-subtle">value · 30d</p>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
      {!isTeamScoped(user) && (
        <Link href={showInactive ? "/teams" : "/teams?status=all"} className="justify-self-start text-sm font-semibold text-primary hover:underline">
          {showInactive ? "Hide inactive teams" : "Show inactive teams"}
        </Link>
      )}
    </div>
  );
}
