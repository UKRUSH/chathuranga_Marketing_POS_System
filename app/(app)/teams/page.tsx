import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, MapPin, PackageCheck, Pencil, Plus, ShieldAlert, Truck, UserRound, Users, type LucideIcon } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { isTeamScoped, listTeams } from "@/lib/data/delivery";
import { firstParam } from "@/lib/data/search";
import { expiryState, VEHICLE_STATUS, VEHICLE_TYPES } from "@/lib/delivery-labels";
import { formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";
import { teamHue } from "../deliveries/delivery-table";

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
      <Suspense fallback={<TeamsSkeleton />}>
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

type Tone = "primary" | "success" | "warning" | "danger" | "muted";

const TONE_ICON: Record<Tone, string> = {
  primary: "bg-primary/12 text-primary",
  success: "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning: "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
  muted: "bg-foreground/6 text-subtle",
};

/** Success rate as a small ring (stroke-dasharray on a circle of circumference 100). */
function RateRing({ pct }: { pct: number | null }) {
  const state = pct == null ? "none" : pct >= 90 ? "good" : pct >= 75 ? "fair" : "poor";
  return (
    <span className="team-ring" data-state={state}>
      <svg viewBox="0 0 36 36" aria-hidden>
        <circle cx="18" cy="18" r="15.915" className="team-ring-track" />
        {pct != null && <circle cx="18" cy="18" r="15.915" className="team-ring-value" strokeDasharray={`${pct} ${100 - pct}`} />}
      </svg>
      <span className="team-ring-label tabular-nums">{pct == null ? "—" : `${pct}%`}</span>
    </span>
  );
}

async function TeamGrid({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("delivery.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const showInactive = firstParam(sp.status) === "all";
  const today = todayIso();
  const teams = await listTeams(user, { today, status: showInactive ? "all" : "" });
  const manage = can(user.role, "delivery.manage");
  const scoped = isTeamScoped(user);

  if (teams.length === 0) {
    return (
      <Card className="animate-in">
        <EmptyState
          icon={Users}
          title={scoped ? "You're not in a delivery team" : "No delivery teams yet"}
          description={scoped ? "Ask the office to add you to a team." : "Create a team for each vehicle route: a leader, the people who travel with them, the vehicle and its areas."}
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

  const active = teams.filter((r) => r.team.isActive);
  const people = active.reduce((n, r) => n + r.memberCount, 0);
  const onRoad = active.filter((r) => r.vehicleStatus === "on_trip" || r.todayOnRoad > 0).length;
  const completed = active.reduce((n, r) => n + r.completed, 0);
  const failed = active.reduce((n, r) => n + r.failed, 0);
  const value = active.reduce((n, r) => n + r.deliveredValue, 0);
  const noVehicle = active.filter((r) => !r.registrationNo).length;

  const tiles: { label: string; value: string | number; hint: string; icon: LucideIcon; tone: Tone }[] = [
    { label: "Active teams", value: active.length, hint: `${people} ${people === 1 ? "person" : "people"} on teams`, icon: Users, tone: "primary" },
    { label: "On the road", value: onRoad, hint: onRoad ? "Teams out delivering now" : "No team is out right now", icon: Truck, tone: onRoad ? "warning" : "muted" },
    { label: "Delivered · 30 days", value: completed, hint: `${formatMoney(value)} handed over`, icon: PackageCheck, tone: "success" },
    { label: "Without a vehicle", value: noVehicle, hint: noVehicle ? "Assign one before their next run" : "Every team has a vehicle", icon: ShieldAlert, tone: noVehicle ? "danger" : "muted" },
  ];

  return (
    <div className="grid gap-6">
      {!scoped && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {tiles.map((t) => (
            <div key={t.label} className="team-tile surface grid gap-1.5 rounded-xl p-4" data-tone={t.tone}>
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-subtle">{t.label}</span>
                <span className={cn("flex size-8 items-center justify-center rounded-lg", TONE_ICON[t.tone])} aria-hidden>
                  <t.icon className="size-4" />
                </span>
              </span>
              <span className="truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{t.value}</span>
              <span className="truncate text-xs text-subtle">{t.hint}</span>
            </div>
          ))}
        </div>
      )}

      {!scoped && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-subtle">
            {completed + failed > 0 ? (
              <>
                Last 30 days: <strong className="font-semibold text-foreground">{Math.round((completed / (completed + failed)) * 100)}%</strong> delivered first time across all teams.
              </>
            ) : (
              "No finished deliveries in the last 30 days."
            )}
          </p>
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="group" aria-label="Show">
            {[
              { href: "/teams", label: "Active", on: !showInactive },
              { href: "/teams?status=all", label: "Include inactive", on: showInactive },
            ].map((o) => (
              <Link
                key={o.href}
                href={o.href}
                aria-current={o.on ? "page" : undefined}
                className={cn("inline-flex h-8 items-center rounded-md px-3 text-[13px] font-semibold transition-colors", o.on ? "bg-foreground text-background shadow-sm" : "text-subtle hover:bg-accent hover:text-foreground")}
              >
                {o.label}
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {teams.map((row, i) => {
          const { team } = row;
          const finished = row.completed + row.failed;
          const rate = finished ? Math.round((row.completed / finished) * 100) : null;
          const waiting = Math.max(0, row.today - row.todayDone - row.todayFailed - row.todayOnRoad);
          const areas = row.areaNames ? row.areaNames.split(", ") : [];
          const expiry = [expiryState(row.insuranceExpiry, today), expiryState(row.licenceExpiry, today)];
          const papers = expiry.includes("expired") ? "expired" : expiry.includes("soon") ? "soon" : null;
          const state = !team.isActive ? "inactive" : row.vehicleStatus === "on_trip" || row.todayOnRoad > 0 ? "road" : row.todayOpen > 0 ? "pending" : "idle";

          return (
            <article
              key={team.id}
              className="team-card surface relative flex flex-col overflow-hidden rounded-xl"
              data-state={state}
              style={{ "--team-hue": teamHue(team.name), "--i": i } as CSSProperties}
            >
              <header className="team-band flex items-start justify-between gap-3 px-5 pt-5 pb-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="team-badge flex size-11 shrink-0 items-center justify-center rounded-xl" aria-hidden>
                    <Truck className="size-5" />
                  </span>
                  <div className="grid min-w-0 gap-0.5">
                    <Link href={`/teams/${team.id}`} className="truncate text-lg font-bold tracking-tight after:absolute after:inset-0 hover:text-primary">
                      {team.name}
                    </Link>
                    <span className="team-state" data-state={state}>
                      <span className="team-state-dot" aria-hidden />
                      {state === "inactive"
                        ? "Inactive"
                        : state === "road"
                          ? "On the road"
                          : state === "pending"
                            ? `${row.todayOpen} to deliver`
                            : "Free today"}
                    </span>
                  </div>
                </div>
                <RateRing pct={rate} />
              </header>

              <div className="grid flex-1 content-start gap-4 px-5 pt-4 pb-5">
                <div className="flex items-center gap-2.5">
                  {row.leaderName ? <Avatar name={row.leaderName} className="size-8 text-[11px]" /> : <span className="flex size-8 items-center justify-center rounded-full bg-foreground/6 text-subtle"><UserRound className="size-4" aria-hidden /></span>}
                  <div className="grid leading-tight">
                    <span className="text-sm font-semibold">{row.leaderName ?? "No leader"}</span>
                    <span className="text-xs text-subtle">
                      Team leader · {row.memberCount} {row.memberCount === 1 ? "person" : "people"}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {row.registrationNo ? (
                    <>
                      <span className="team-plate">{row.registrationNo}</span>
                      <span className="text-xs text-subtle">{VEHICLE_TYPES[row.vehicleType ?? ""] ?? row.vehicleType}</span>
                      {row.vehicleStatus && row.vehicleStatus !== "available" && (
                        <span className="team-vstatus" data-status={row.vehicleStatus}>
                          {VEHICLE_STATUS[row.vehicleStatus].label}
                        </span>
                      )}
                      {papers && (
                        <span className="team-papers" data-state={papers} title="Insurance or revenue licence">
                          <ShieldAlert className="size-3" aria-hidden />
                          {papers === "expired" ? "Papers expired" : "Papers due soon"}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="team-papers" data-state="expired">
                      <Truck className="size-3" aria-hidden /> No vehicle
                    </span>
                  )}
                </div>

                <div className="flex items-start gap-2">
                  <MapPin className="mt-1 size-3.5 shrink-0 text-subtle" aria-hidden />
                  {areas.length ? (
                    <ul className="flex flex-wrap gap-1">
                      {areas.slice(0, 6).map((a) => (
                        <li key={a} className="team-area">
                          {a}
                        </li>
                      ))}
                      {areas.length > 6 && <li className="team-area">+{areas.length - 6}</li>}
                    </ul>
                  ) : (
                    <span className="text-sm text-subtle">No areas</span>
                  )}
                </div>

                <div className="grid gap-1.5">
                  <span className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <CalendarCheck className="size-3.5 text-subtle" aria-hidden />
                      Today
                    </span>
                    <span className="text-subtle tabular-nums">
                      {row.today ? (
                        <>
                          <strong className="text-foreground">{row.todayDone}</strong> / {row.today} done
                          {row.todayFailed ? ` · ${row.todayFailed} failed` : ""}
                        </>
                      ) : (
                        "Nothing scheduled"
                      )}
                    </span>
                  </span>
                  <span className="dlv-progress" role="img" aria-label={row.today ? `${row.todayDone} delivered, ${row.todayOnRoad} on the road, ${waiting} waiting, ${row.todayFailed} failed` : "Nothing scheduled today"}>
                    {row.todayDone > 0 && <span data-kind="done" style={{ flexGrow: row.todayDone }} />}
                    {row.todayOnRoad > 0 && <span data-kind="road" style={{ flexGrow: row.todayOnRoad }} />}
                    {waiting > 0 && <span data-kind="waiting" style={{ flexGrow: waiting }} />}
                    {row.todayFailed > 0 && <span data-kind="failed" style={{ flexGrow: row.todayFailed }} />}
                  </span>
                </div>
              </div>

              <footer className="team-foot grid grid-cols-3 divide-x divide-border border-t border-border text-center">
                <div className="px-2 py-3">
                  <p className="text-lg font-extrabold tabular-nums">{row.completed}</p>
                  <p className="text-[11px] text-subtle">delivered · 30d</p>
                </div>
                <div className="px-2 py-3">
                  <p className={cn("text-lg font-extrabold tabular-nums", row.failed > 0 && "text-destructive")}>{row.failed}</p>
                  <p className="text-[11px] text-subtle">failed · 30d</p>
                </div>
                <div className="px-2 py-3">
                  <p className="truncate text-sm leading-7 font-extrabold tabular-nums">{formatMoney(row.deliveredValue)}</p>
                  <p className="text-[11px] text-subtle">value · 30d</p>
                </div>
              </footer>

              <div className="team-actions relative z-10 flex gap-1 border-t border-border px-3 py-2">
                <Link href={`/deliveries?status=all&team=${team.id}&from=${today}&to=${today}`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "flex-1")}>
                  <PackageCheck /> Today&apos;s deliveries
                </Link>
                {manage && (
                  <Link href={`/teams/${team.id}/edit`} className={buttonVariants({ variant: "ghost", size: "sm" })} aria-label={`Edit ${team.name}`}>
                    <Pencil /> Edit
                  </Link>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function TeamsSkeleton() {
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-96 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
