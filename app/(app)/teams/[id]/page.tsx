import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Boxes, CircleCheck, CircleX, Gauge, MapPin, Navigation, Pencil, Phone, Power, PowerOff, Truck, Wallet } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { CardSkeleton, Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, ROLE_INFO } from "@/lib/auth/permissions";
import { getTeam, listDeliveries } from "@/lib/data/delivery";
import { teamSalesBySeller } from "@/lib/data/pos";
import { firstParam } from "@/lib/data/search";
import { TEAM_ROLES, VEHICLE_STATUS, VEHICLE_TYPES } from "@/lib/delivery-labels";
import { formatMoney, todayIso } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { DeliveryTable } from "../../deliveries/delivery-table";
import { ExpiryDate } from "../../vehicles/expiry-badge";
import { setTeamActive } from "../actions";

export const metadata: Metadata = { title: "Team" };

type Props = PageProps<"/teams/[id]">;

export default function TeamPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/teams" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Teams
      </Link>
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-32 rounded-xl" />
            <CardSkeleton />
          </div>
        }
      >
        <TeamDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function TeamDetail({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("delivery.view");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const today = todayIso();
  const data = await getTeam(id, user, today);
  if (!data) notFound();
  const { team, vehicle, members, areas, memberStats } = data;
  const manage = can(user.role, "delivery.manage");
  const done = data.completed + data.failed;
  const leader = members.find((m) => m.role === "leader");
  const statsByUser = new Map(memberStats.map((s) => [s.userId, s]));
  const salesBySeller = new Map((await teamSalesBySeller(team.id, today)).map((x) => [x.sellerId, x]));
  const teamSales = [...salesBySeller.values()].reduce((sum, x) => sum + x.value, 0);

  const tiles = [
    { label: "Delivered · 30 days", value: String(data.completed), icon: CircleCheck },
    { label: "Not delivered · 30 days", value: String(data.failed), icon: CircleX },
    { label: "Success rate", value: done ? `${Math.round((data.completed / done) * 100)}%` : "—", icon: Gauge },
    { label: "Value delivered · 30 days", value: formatMoney(data.deliveredValue), icon: Wallet },
  ];

  return (
    <>
      {firstParam(sp.created) && <Alert variant="success" title="Team created">Assign orders to it from Deliveries → Assign orders.</Alert>}
      {firstParam(sp.updated) && <Alert variant="success">Changes saved.</Alert>}
      {team.isActive && leader && !leader.userId && (
        <Alert variant="warning" title={`${leader.fullName} has no login`}>
          Create a Team Leader login on their employee page so they can run deliveries from their phone.
        </Alert>
      )}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid gap-1">
            <p className="text-xs font-bold tracking-wider text-primary uppercase">Delivery team</p>
            <h1 className="flex flex-wrap items-center gap-3 text-2xl font-extrabold tracking-tight">
              {team.name} {!team.isActive && <Badge variant="muted">Inactive</Badge>}
            </h1>
            <p className="text-sm text-subtle">
              {leader ? `Led by ${leader.fullName}` : "No leader"} · {members.length} {members.length === 1 ? "person" : "people"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {team.isActive && (
              <Link href={`/deliveries/today?team=${team.id}`} className={buttonVariants({ size: "sm" })}>
                <Navigation /> Today&apos;s run
              </Link>
            )}
            {manage && team.isActive && (
              <Link href={`/teams/${team.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Pencil /> Edit
              </Link>
            )}
            {manage &&
              (team.isActive ? (
                <ActionButton
                  variant="destructive-outline"
                  action={setTeamActive.bind(null, team.id, false)}
                  confirm={{
                    title: `Deactivate ${team.name}?`,
                    description: "Its members and vehicle are released so they can join other teams. Its delivery history is kept.",
                    confirmLabel: "Deactivate",
                    destructive: true,
                  }}
                >
                  <PowerOff /> Deactivate
                </ActionButton>
              ) : (
                <ActionButton action={setTeamActive.bind(null, team.id, true)}>
                  <Power /> Reactivate
                </ActionButton>
              ))}
          </div>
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
        <div className="grid content-start gap-6 lg:col-span-2">
          <Card className="animate-in overflow-hidden">
            <CardHeader className="pb-4 sm:pb-4">
              <CardTitle>People</CardTitle>
              <CardDescription>Deliveries each person recorded and their POS sales, last 30 days{teamSales ? ` — team sales ${formatMoney(teamSales)}` : ""}.</CardDescription>
            </CardHeader>
            {members.length === 0 ? (
              <EmptyState icon={CircleX} title="No members" description={manage ? "Edit the team to add a leader and members." : undefined} className="py-10" />
            ) : (
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Name</TH>
                    <TH>Role</TH>
                    <TH>Login</TH>
                    <TH className="text-right">Delivered</TH>
                    <TH className="text-right">Value</TH>
                    <TH className="text-right">POS sales</TH>
                  </TR>
                </THead>
                <TBody>
                  {members.map((m) => {
                    const s = m.userId ? statsByUser.get(m.userId) : undefined;
                    return (
                      <TR key={m.employeeId}>
                        <TD>
                          <div className="flex items-center gap-3">
                            <Avatar name={m.fullName} />
                            <div className="grid leading-tight">
                              {can(user.role, "employees.view") ? (
                                <Link href={`/employees/${m.employeeId}`} className="font-semibold hover:text-primary">
                                  {m.fullName}
                                </Link>
                              ) : (
                                <span className="font-semibold">{m.fullName}</span>
                              )}
                              <a href={`tel:${m.phone}`} className="inline-flex items-center gap-1 font-mono text-xs text-subtle hover:text-primary">
                                <Phone className="size-3" aria-hidden /> {formatPhone(m.phone)}
                              </a>
                            </div>
                          </div>
                        </TD>
                        <TD>
                          <Badge variant={m.role === "leader" ? "default" : "muted"}>{TEAM_ROLES[m.role]}</Badge>
                        </TD>
                        <TD className="text-sm">
                          {m.userId ? (
                            <span className={m.userActive ? "" : "text-subtle line-through"}>{ROLE_INFO[m.userRole!].label}</span>
                          ) : (
                            <span className="text-subtle">No login</span>
                          )}
                        </TD>
                        <TD className="text-right tabular-nums">
                          {s ? (
                            <>
                              {s.completed}
                              {s.failed > 0 && <span className="text-xs text-destructive"> · {s.failed} failed</span>}
                            </>
                          ) : (
                            <span className="text-subtle">—</span>
                          )}
                        </TD>
                        <TD className="text-right whitespace-nowrap tabular-nums">{s ? formatMoney(s.value) : <span className="text-subtle">—</span>}</TD>
                        <TD className="text-right whitespace-nowrap tabular-nums">
                          {m.userId && salesBySeller.get(m.userId) ? formatMoney(salesBySeller.get(m.userId)!.value) : <span className="text-subtle">—</span>}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
          </Card>
          <Suspense fallback={<TableSkeleton rows={5} />}>
            <RecentDeliveries teamId={team.id} />
          </Suspense>
        </div>

        <div className="grid content-start gap-6">
          <Card className="animate-in">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Truck className="size-4 text-primary" aria-hidden /> Vehicle
              </CardTitle>
            </CardHeader>
            <CardContent>
              {vehicle ? (
                <div className="grid gap-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/vehicles/${vehicle.id}`} className="font-mono text-lg font-bold hover:text-primary">
                      {vehicle.registrationNo}
                    </Link>
                    <Badge variant={VEHICLE_STATUS[vehicle.status].variant}>{VEHICLE_STATUS[vehicle.status].label}</Badge>
                  </div>
                  <p className="text-subtle">
                    {VEHICLE_TYPES[vehicle.type] ?? vehicle.type}
                    {vehicle.makeModel ? ` · ${vehicle.makeModel}` : ""}
                    {vehicle.capacityKg ? ` · ${vehicle.capacityKg.toLocaleString("en")} kg` : ""}
                  </p>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
                    <dt className="text-subtle">Insurance</dt>
                    <dd>
                      <ExpiryDate date={vehicle.insuranceExpiry} today={today} />
                    </dd>
                    <dt className="text-subtle">Licence</dt>
                    <dd>
                      <ExpiryDate date={vehicle.licenceExpiry} today={today} />
                    </dd>
                  </dl>
                </div>
              ) : (
                <p className="text-sm text-subtle">No vehicle. {manage ? "Edit the team to give it one." : ""}</p>
              )}
            </CardContent>
          </Card>
          <Card className="animate-in">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MapPin className="size-4 text-primary" aria-hidden /> Areas covered
              </CardTitle>
            </CardHeader>
            <CardContent>
              {areas.length ? (
                <div className="flex flex-wrap gap-2">
                  {areas.map((a) => (
                    <Badge key={a.id} variant={a.isActive ? "default" : "muted"}>
                      {a.name}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-subtle">No areas yet.</p>
              )}
              {team.notes && <p className="mt-4 text-sm whitespace-pre-line text-subtle">{team.notes}</p>}
            </CardContent>
          </Card>
          <Card className="animate-in">
            <CardContent className="flex items-center gap-4">
              <span className="surface-muted flex size-11 shrink-0 items-center justify-center rounded-lg text-primary">
                <Boxes className="size-5" aria-hidden />
              </span>
              <div className="grid gap-0.5">
                <p className="font-semibold">Team stock & sales</p>
                {vehicle ? (
                  <p className="text-sm text-subtle">
                    <Link href={`/vehicles/${vehicle.id}/stock`} className="font-semibold text-primary hover:underline">
                      Stock on {vehicle.registrationNo}
                    </Link>{" "}
                    ·{" "}
                    <Link href={`/vehicles/${vehicle.id}/daily-report`} className="font-semibold text-primary hover:underline">
                      daily report
                    </Link>
                    . POS sales: {formatMoney(teamSales)} in 30 days. Cash collected arrives with Part 8.
                  </p>
                ) : (
                  <p className="text-sm text-subtle">Give the team a vehicle to carry stock.</p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

async function RecentDeliveries({ teamId }: { teamId: string }) {
  const { user } = await authorize("delivery.view");
  const { rows, total } = await listDeliveries({ teamId, status: "", page: 1, pageSize: 10 }, user);
  return (
    <Card className="animate-in overflow-hidden">
      <CardHeader className="flex-row items-start justify-between gap-3 pb-4 sm:pb-4">
        <div className="grid gap-1">
          <CardTitle>Recent deliveries</CardTitle>
          <CardDescription>{total ? `${total} in total` : "Nothing assigned yet"}</CardDescription>
        </div>
        {total > rows.length && (
          <Link href={`/deliveries?team=${teamId}&status=all`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            View all <ArrowRight />
          </Link>
        )}
      </CardHeader>
      {rows.length === 0 ? <EmptyState icon={Truck} title="No deliveries yet" className="py-10" /> : <DeliveryTable rows={rows} showTeam={false} />}
    </Card>
  );
}
