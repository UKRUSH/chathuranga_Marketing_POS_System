import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  Bike,
  Car,
  CarTaxiFront,
  FileText,
  FileWarning,
  LayoutGrid,
  List,
  Package,
  Pencil,
  Plus,
  Route,
  Search,
  ShieldCheck,
  Truck,
  Users,
  Van,
  Weight,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { listVehicles } from "@/lib/data/delivery";
import { crewSummaries, routeChoices, vehicleRouteToday } from "@/lib/data/fleet";
import { describeVisit } from "@/lib/route-labels";
import { AssignRouteButton } from "./assign-route-button";
import { firstParam } from "@/lib/data/search";
import { expiryState, VEHICLE_STATUS, VEHICLE_TYPES, type ExpiryState } from "@/lib/delivery-labels";
import { formatDate, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";
import { teamHue } from "../deliveries/delivery-table";
import { LiveForm } from "@/components/live-form";

export const metadata: Metadata = { title: "Vehicles" };

type Props = PageProps<"/vehicles">;

const TYPE_ICON: Record<string, LucideIcon> = {
  lorry: Truck,
  truck: Truck,
  van: Van,
  pickup: Car,
  three_wheeler: CarTaxiFront,
  motorcycle: Bike,
};

const FILTERS = [
  { value: "", label: "All active" },
  { value: "available", label: VEHICLE_STATUS.available.label },
  { value: "on_trip", label: VEHICLE_STATUS.on_trip.label },
  { value: "maintenance", label: VEHICLE_STATUS.maintenance.label },
  { value: "papers", label: "Papers to renew" },
  { value: "inactive", label: "Deactivated" },
  { value: "all", label: "Everything" },
] as const;

export default function VehiclesPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Vehicles"
        description="Lorries, vans and bikes — their crew, the route they run each day, documents and trips."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-36 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<VehiclesSkeleton />}>
        <Vehicles searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const { allowed } = await authorize("delivery.manage");
  if (!allowed) return null;
  return (
    <Link href="/vehicles/new" className={buttonVariants()}>
      <Plus /> New vehicle
    </Link>
  );
}

const DAY = 86_400_000;
const daysUntil = (date: string, today: string) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);

/** Document line with a "days left" meter over a year. */
function DocRow({ label, date, today }: { label: string; date: string | null; today: string }) {
  const state: ExpiryState = expiryState(date, today);
  const days = date ? daysUntil(date, today) : null;
  return (
    <div className="veh-doc grid gap-1" data-state={state}>
      <span className="flex items-baseline justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          {state === "expired" || state === "soon" ? <FileWarning className="size-3.5" aria-hidden /> : <FileText className="size-3.5 text-subtle" aria-hidden />}
          {label}
        </span>
        <span className="veh-doc-when tabular-nums">
          {days == null ? "Not recorded" : days < 0 ? `Expired ${-days}d ago` : days === 0 ? "Expires today" : `${formatDate(date)} · ${days}d left`}
        </span>
      </span>
      <span className="veh-doc-meter" aria-hidden>
        <span style={{ width: `${days == null ? 0 : Math.max(0, Math.min(1, days / 365)) * 100}%` }} />
      </span>
    </div>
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

async function Vehicles({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("delivery.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const q = firstParam(sp.q).trim();
  const statusParam = firstParam(sp.status);
  const status = FILTERS.some((x) => x.value === statusParam) ? statusParam : "";
  const today = todayIso();
  const manage = can(user.role, "delivery.manage");
  const plan = manage || can(user.role, "routes.manage");
  const view = firstParam(sp.view) === "grid" ? "grid" : "table";
  const typeParam = firstParam(sp.type);
  const type = typeParam in VEHICLE_TYPES ? typeParam : "";
  const routeParam = firstParam(sp.route);
  const routeFilter = routeParam === "today" || routeParam === "none" ? routeParam : "";

  // A fleet is small: load it once and filter here, so the tiles and chip counts always agree.
  const [fleet, crews, routes] = await Promise.all([listVehicles({ status: "all" }), crewSummaries(), plan ? routeChoices() : Promise.resolve([])]);
  const routeDays = await vehicleRouteToday(fleet.map((r) => r.vehicle.id), today);
  const papersDue = (r: (typeof fleet)[number]) => [r.vehicle.insuranceExpiry, r.vehicle.licenceExpiry].some((dt) => ["expired", "soon"].includes(expiryState(dt, today)));
  const active = fleet.filter((r) => r.vehicle.isActive);
  const counts: Record<string, number> = {
    "": active.length,
    available: active.filter((r) => r.vehicle.status === "available").length,
    on_trip: active.filter((r) => r.vehicle.status === "on_trip").length,
    maintenance: active.filter((r) => r.vehicle.status === "maintenance").length,
    papers: active.filter(papersDue).length,
    inactive: fleet.length - active.length,
    all: fleet.length,
  };
  const needle = q.toLowerCase();
  const rows = fleet.filter((r) => {
    const v = r.vehicle;
    if (needle && !`${v.registrationNo} ${v.makeModel ?? ""} ${r.teamName ?? ""} ${crews.get(v.id)?.leader ?? ""}`.toLowerCase().includes(needle)) return false;
    if (type && v.type !== type) return false;
    if (routeFilter === "today" && !routeDays.get(v.id)?.today) return false;
    if (routeFilter === "none" && routeDays.get(v.id)?.today) return false;
    if (status === "all") return true;
    if (status === "inactive") return !v.isActive;
    if (!v.isActive) return false;
    if (status === "papers") return papersDue(r);
    return !status || v.status === status;
  });

  const byType = Object.entries(
    active.reduce<Record<string, number>>((m, r) => {
      m[r.vehicle.type] = (m[r.vehicle.type] ?? 0) + 1;
      return m;
    }, {}),
  )
    .sort((a, b) => b[1] - a[1])
    .map(([type, n]) => `${n} ${(VEHICLE_TYPES[type] ?? type).toLowerCase()}`)
    .join(" · ");
  const unassigned = active.filter((r) => !crews.get(r.vehicle.id)?.members).length;
  const onRouteToday = active.filter((r) => routeDays.get(r.vehicle.id)?.today).length;
  /** Same filters, other overrides — keeps search, filters and view across links. */
  const hrefWith = (o: Partial<{ q: string; status: string; type: string; route: string; view: string }>) => {
    const m = { q, status, type, route: routeFilter, view, ...o };
    const params = new URLSearchParams();
    if (m.q) params.set("q", m.q);
    if (m.status) params.set("status", m.status);
    if (m.type) params.set("type", m.type);
    if (m.route) params.set("route", m.route);
    if (m.view === "grid") params.set("view", "grid");
    const qs = params.toString();
    return qs ? `/vehicles?${qs}` : "/vehicles";
  };
  const capacity = active.reduce((n, r) => n + (r.vehicle.capacityKg ?? 0), 0);

  const tiles: { label: string; value: number | string; hint: string; icon: LucideIcon; tone: Tone; href: string }[] = [
    { label: "Fleet", value: active.length, hint: byType || "No vehicles yet", icon: Truck, tone: "primary", href: "/vehicles" },
    { label: "On a route today", value: onRouteToday, hint: `${counts.on_trip} on trip · ${counts.available} available`, icon: Route, tone: onRouteToday ? "primary" : "muted", href: "/vehicles?route=today" },
    { label: "In maintenance", value: counts.maintenance, hint: counts.maintenance ? "Can't start a run" : "None in the garage", icon: Wrench, tone: counts.maintenance ? "danger" : "muted", href: "/vehicles?status=maintenance" },
    { label: "Papers to renew", value: counts.papers, hint: counts.papers ? "Insurance or licence due" : "All documents valid", icon: counts.papers ? FileWarning : ShieldCheck, tone: counts.papers ? "danger" : "success", href: "/vehicles?status=papers" },
  ];

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="veh-tile surface grid gap-1.5 rounded-xl p-4" data-tone={t.tone}>
            <span className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-subtle">{t.label}</span>
              <span className={cn("flex size-8 items-center justify-center rounded-lg", TONE_ICON[t.tone])} aria-hidden>
                <t.icon className="size-4" />
              </span>
            </span>
            <span className="truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl">{t.value}</span>
            <span className="truncate text-xs text-subtle" title={t.hint}>
              {t.hint}
            </span>
          </Link>
        ))}
      </div>

      <Card className="animate-in overflow-hidden">
        <LiveForm action="/vehicles" className="veh-toolbar grid gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_11rem_12rem_auto]">
          {status && <input type="hidden" name="status" value={status} />}
          {view === "grid" && <input type="hidden" name="view" value="grid" />}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input name="q" type="search" defaultValue={q} placeholder="Number plate, model or crew leader…" aria-label="Search vehicles" className="pl-11" autoComplete="off" />
          </div>
          <Select name="type" defaultValue={type} aria-label="Vehicle type">
            <option value="">All types</option>
            {Object.entries(VEHICLE_TYPES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select name="route" defaultValue={routeFilter} aria-label="Route today">
            <option value="">Any route</option>
            <option value="today">On a route today</option>
            <option value="none">No route today</option>
          </Select>
          <Button type="submit" variant="secondary">
            <Search /> Apply
          </Button>
        </LiveForm>
        <nav aria-label="Filter vehicles" className="flex flex-wrap gap-1.5 border-b border-border bg-[var(--surface-muted-bg)] px-4 py-2.5 sm:px-5">
          {FILTERS.map((x) => {
            return (
              <Link
                key={x.value || "active"}
                href={hrefWith({ status: x.value })}
                aria-current={status === x.value ? "page" : undefined}
                className="veh-chip"
                data-kind={x.value || "active"}
                data-active={status === x.value ? "" : undefined}
              >
                {x.label}
                <span className="veh-chip-count">{counts[x.value]}</span>
              </Link>
            );
          })}
        </nav>

        {fleet.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-subtle sm:px-5">
            <span>
              <strong className="font-semibold text-foreground tabular-nums">{rows.length}</strong> vehicle{rows.length === 1 ? "" : "s"}
              {capacity > 0 && ` · ${capacity.toLocaleString("en")} kg total active capacity`}
              {unassigned > 0 && ` · ${unassigned} without a crew`}
            </span>
            {q && (
              <Link href={hrefWith({ q: "" })} className="veh-filter-pill" title="Clear search">
                “{q}” <X className="size-3" aria-hidden />
                <span className="sr-only">Clear search</span>
              </Link>
            )}
            {type && (
              <Link href={hrefWith({ type: "" })} className="veh-filter-pill" title="Remove filter">
                {VEHICLE_TYPES[type]} <X className="size-3" aria-hidden />
              </Link>
            )}
            {routeFilter && (
              <Link href={hrefWith({ route: "" })} className="veh-filter-pill" title="Remove filter">
                {routeFilter === "today" ? "On a route today" : "No route today"} <X className="size-3" aria-hidden />
              </Link>
            )}
            <span className="ml-auto inline-flex rounded-lg border border-border p-0.5" role="group" aria-label="View">
              <Link href={hrefWith({ view: "table" })} aria-current={view === "table" ? "page" : undefined} className={cn(buttonVariants({ variant: view === "table" ? "secondary" : "ghost", size: "sm" }), "h-7")}>
                <List /> Table
              </Link>
              <Link href={hrefWith({ view: "grid" })} aria-current={view === "grid" ? "page" : undefined} className={cn(buttonVariants({ variant: view === "grid" ? "secondary" : "ghost", size: "sm" }), "h-7")}>
                <LayoutGrid /> Grid
              </Link>
            </span>
          </div>
        )}

        {rows.length === 0 ? (
          <EmptyState
            icon={Truck}
            title={fleet.length ? "No vehicles match" : "No vehicles yet"}
            description={fleet.length ? "Try another search or filter." : "Add the vehicles your delivery teams use."}
            action={
              fleet.length ? (
                <Link href="/vehicles" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  Show all active
                </Link>
              ) : manage ? (
                <Link href="/vehicles/new" className={buttonVariants({ size: "sm" })}>
                  <Plus /> New vehicle
                </Link>
              ) : undefined
            }
          />
        ) : view === "table" ? (
          <div className="pt-3">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Vehicle</TH>
                  <TH>Crew</TH>
                  <TH>Route</TH>
                  <TH>Status</TH>
                  <TH>Activity</TH>
                  <TH className="text-right">
                    <span className="sr-only">Actions</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {rows.map(({ vehicle: v, activeDeliveries, stockLines, trips30 }) => {
                  const Icon = TYPE_ICON[v.type] ?? Truck;
                  const state = v.isActive ? v.status : "inactive";
                  const crew = crews.get(v.id);
                  const day = routeDays.get(v.id);
                  const papers = [
                    { label: "Insurance", st: expiryState(v.insuranceExpiry, today) },
                    { label: "Licence", st: expiryState(v.licenceExpiry, today) },
                  ];
                  return (
                    <TR key={v.id} className={cn("relative", !v.isActive && "opacity-60")}>
                      <TD>
                        <div className="flex min-w-44 items-center gap-3">
                          <span className="veh-icon flex size-9 shrink-0 items-center justify-center rounded-lg" data-status={state} aria-hidden>
                            <Icon className="size-4" />
                          </span>
                          <div className="grid leading-tight">
                            <Link href={`/vehicles/${v.id}`} className="font-mono font-bold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                              {v.registrationNo}
                            </Link>
                            <span className="text-xs whitespace-nowrap text-subtle">
                              {VEHICLE_TYPES[v.type] ?? v.type}
                              {v.makeModel ? ` · ${v.makeModel}` : ""}
                            </span>
                          </div>
                        </div>
                      </TD>
                      <TD className="text-sm">
                        {crew?.members ? (
                          <span className="grid leading-tight">
                            <span className="font-medium whitespace-nowrap">{crew.leader ?? "No leader"}</span>
                            <span className="inline-flex items-center gap-1 text-xs text-subtle">
                              <Users className="size-3" aria-hidden />
                              {crew.members} {crew.members === 1 ? "person" : "people"}
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-subtle">No crew</span>
                        )}
                      </TD>
                      <TD className="text-sm">
                        {day?.today ? (
                          <span className="grid max-w-52 leading-tight">
                            <span className="font-semibold">
                              <span className="font-mono text-xs">{day.today.code}</span> {day.today.name}
                            </span>
                            <span className="text-xs text-primary">Today</span>
                          </span>
                        ) : day?.next ? (
                          <span className="grid max-w-52 leading-tight text-subtle">
                            <span>
                              <span className="font-mono text-xs">{day.next.code}</span> {day.next.name}
                            </span>
                            <span className="text-xs">{describeVisit(day.next.date, today)}</span>
                          </span>
                        ) : (
                          <span className="text-xs text-subtle">No route planned</span>
                        )}
                      </TD>
                      <TD>
                        <span className="grid justify-items-start gap-1">
                          <span className="veh-status" data-status={state}>
                            <span className="veh-status-dot" aria-hidden />
                            {v.isActive ? VEHICLE_STATUS[v.status].label : "Deactivated"}
                          </span>
                          {/* Papers: only shown when something needs renewing. */}
                          {papers
                            .filter((x) => x.st === "expired" || x.st === "soon")
                            .map((x) => (
                              <span key={x.label} className={cn("inline-flex items-center gap-1 text-[11px] font-semibold", x.st === "expired" ? "text-destructive" : "text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]")}>
                                <FileWarning className="size-3" aria-hidden />
                                {x.label} {x.st === "expired" ? "expired" : "due soon"}
                              </span>
                            ))}
                        </span>
                      </TD>
                      <TD className="text-xs whitespace-nowrap">
                        <span className="grid leading-snug">
                          <span className={activeDeliveries ? "font-semibold" : "text-subtle"}>{activeDeliveries} open deliver{activeDeliveries === 1 ? "y" : "ies"}</span>
                          <span className="text-subtle">
                            {stockLines} on board · {trips30} delivered 30d
                          </span>
                        </span>
                      </TD>
                      <TD>
                        <div className="relative z-10 flex justify-end gap-1">
                          {plan && v.isActive && <AssignRouteButton vehicleId={v.id} plate={v.registrationNo} routes={routes} today={today} variant="ghost" iconOnly />}
                          <Link href={`/vehicles/${v.id}/daily-report`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} title="Today's trip report" aria-label={`Today's trip report for ${v.registrationNo}`}>
                            <FileText />
                          </Link>
                          {manage && (
                            <Link href={`/vehicles/${v.id}/edit`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label={`Edit ${v.registrationNo}`} title="Edit">
                              <Pencil />
                            </Link>
                          )}
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </div>
        ) : (
          <ul className="grid gap-4 p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-3">
            {rows.map(({ vehicle: v, teamName, activeDeliveries, stockLines, trips30 }, i) => {
              const Icon = TYPE_ICON[v.type] ?? Truck;
              const state = v.isActive ? v.status : "inactive";
              return (
                <li key={v.id} className="veh-card relative flex flex-col rounded-xl" data-status={state} style={{ "--i": i } as CSSProperties}>
                  <div className="flex items-start gap-3 p-4 pb-3">
                    <span className="veh-icon flex size-11 shrink-0 items-center justify-center rounded-xl" aria-hidden>
                      <Icon className="size-5" />
                    </span>
                    <div className="grid min-w-0 flex-1 gap-1">
                      <Link href={`/vehicles/${v.id}`} className="veh-plate justify-self-start after:absolute after:inset-0">
                        {v.registrationNo}
                      </Link>
                      <span className="truncate text-xs text-subtle">
                        {VEHICLE_TYPES[v.type] ?? v.type}
                        {v.makeModel ? ` · ${v.makeModel}` : ""}
                      </span>
                    </div>
                    <span className="veh-status" data-status={state}>
                      <span className="veh-status-dot" aria-hidden />
                      {v.isActive ? VEHICLE_STATUS[v.status].label : "Deactivated"}
                    </span>
                  </div>

                  <div className="grid gap-3 px-4 pb-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {crews.get(v.id)?.members ? (
                        <Link href={`/vehicles/${v.id}`} className="dlv-team relative z-10" style={{ "--team-hue": teamHue(teamName ?? v.registrationNo) } as CSSProperties}>
                          <Users className="size-3.5" aria-hidden />
                          {crews.get(v.id)?.leader ?? "No leader"} · {crews.get(v.id)?.members}
                        </Link>
                      ) : (
                        <span className="veh-noteam">No crew</span>
                      )}
                      {routeDays.get(v.id)?.today ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-primary">
                          <Route className="size-3.5" aria-hidden />
                          {routeDays.get(v.id)!.today!.code} today
                        </span>
                      ) : routeDays.get(v.id)?.next ? (
                        <span className="inline-flex items-center gap-1 text-subtle">
                          <Route className="size-3.5" aria-hidden />
                          {routeDays.get(v.id)!.next!.code} · {describeVisit(routeDays.get(v.id)!.next!.date, today)}
                        </span>
                      ) : null}
                      {v.capacityKg ? (
                        <span className="inline-flex items-center gap-1 text-subtle">
                          <Weight className="size-3.5" aria-hidden />
                          {v.capacityKg.toLocaleString("en")} kg
                        </span>
                      ) : null}
                    </div>
                    <DocRow label="Insurance" date={v.insuranceExpiry} today={today} />
                    <DocRow label="Revenue licence" date={v.licenceExpiry} today={today} />
                  </div>

                  <div className="veh-foot mt-auto grid grid-cols-3 divide-x divide-border border-t border-border text-center">
                    <div className="px-2 py-2.5">
                      <p className={cn("text-base font-extrabold tabular-nums", activeDeliveries > 0 && "text-[color-mix(in_oklch,var(--chart-3)_55%,var(--foreground))]")}>{activeDeliveries}</p>
                      <p className="text-[11px] text-subtle">open deliveries</p>
                    </div>
                    <div className="px-2 py-2.5">
                      <p className="text-base font-extrabold tabular-nums">{stockLines}</p>
                      <p className="text-[11px] text-subtle">products on board</p>
                    </div>
                    <div className="px-2 py-2.5">
                      <p className="text-base font-extrabold tabular-nums">{trips30}</p>
                      <p className="text-[11px] text-subtle">delivered · 30d</p>
                    </div>
                  </div>
                  <div className="veh-actions relative z-10 flex gap-1 border-t border-border px-2 py-1.5">
                    <Link href={`/vehicles/${v.id}/stock`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "flex-1")}>
                      <Package /> Stock
                    </Link>
                    <Link href={`/vehicles/${v.id}/daily-report`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "flex-1")}>
                      <FileText /> Trip report
                    </Link>
                    {plan && v.isActive && <AssignRouteButton vehicleId={v.id} plate={v.registrationNo} routes={routes} today={today} variant="ghost" label="Route" />}
                    {manage && (
                      <Link href={`/vehicles/${v.id}/edit`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label={`Edit ${v.registrationNo}`} title="Edit">
                        <Pencil />
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

function VehiclesSkeleton() {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[104px] rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-80 rounded-xl" />
        ))}
      </div>
    </>
  );
}
