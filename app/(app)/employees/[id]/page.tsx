import { eq } from "drizzle-orm";
import { getDb, schema, hasOutletTables } from "@/lib/db";
import { assignOutlet } from "@/app/outlat/actions";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarDays, IdCard, Mail, MapPin, Pencil, Phone, Power, PowerOff, StickyNote, UserRound } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { AuditList } from "@/components/audit-list";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { can, ROLE_INFO } from "@/lib/auth/permissions";
import { recentAuditLogs } from "@/lib/data/audit";
import { getEmployee } from "@/lib/data/employees";
import { firstParam } from "@/lib/data/search";
import { formatDate, formatDateTime } from "@/lib/format";
import { setEmployeeStatus } from "../actions";
import { AccessPanel } from "./access-panel";
import { requestTime } from "@/lib/now";

export const metadata: Metadata = { title: "Employee" };

type Props = PageProps<"/employees/[id]">;

export default function EmployeePage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/employees" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Employees
      </Link>
      <Suspense fallback={<DetailSkeleton />}>
        <EmployeeDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="grid gap-6">
      <Skeleton className="h-28 rounded-xl" />
      <div className="grid gap-6 lg:grid-cols-5">
        <CardSkeleton className="lg:col-span-3" />
        <CardSkeleton className="lg:col-span-2" />
      </div>
    </div>
  );
}

function DetailRow({ icon: Icon, label, children }: { icon: typeof Phone; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="surface-muted flex size-9 shrink-0 items-center justify-center rounded-xl text-primary">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="grid min-w-0 gap-0.5">
        <dt className="text-xs font-semibold text-subtle">{label}</dt>
        <dd className="text-sm font-medium break-words">{children}</dd>
      </div>
    </div>
  );
}

async function EmployeeDetail({ params, searchParams }: Props) {
  const { user, allowed } = await authorize("employees.view");
  if (!allowed) return <AccessDenied />;

  const { id } = await params;
  const sp = await searchParams;
  const data = await getEmployee(id);
  if (!data) notFound();

  const { employee, account, createdByName, activeSessions } = data;
  const canManage = can(user.role, "employees.manage");
  const canManageUsers = can(user.role, "users.manage");
  const isSelf = account?.id === user.id;
  const active = employee.status === "active";
  const now = requestTime();

  return (
    <div className="grid gap-6">
      {firstParam(sp.created) && <Alert variant="success" title="Employee saved">{employee.fullName} was added as {employee.code}.{canManageUsers ? " You can now create a system login below." : ""}</Alert>}
      {firstParam(sp.updated) && <Alert variant="success">Changes saved.</Alert>}

      <Card className="animate-in">
        <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar name={employee.fullName} className="size-16 text-lg" />
            <div className="grid gap-1">
              <h1 className="text-2xl font-extrabold tracking-tight">{employee.fullName}</h1>
              <div className="flex flex-wrap items-center gap-2 text-sm text-subtle">
                <span className="font-mono text-xs">{employee.code}</span>
                <span aria-hidden>·</span>
                <span>{employee.designation}</span>
                <Badge variant={active ? "success" : "muted"}>{active ? "Active" : "Inactive"}</Badge>
                {account && <Badge>{ROLE_INFO[account.role].label}</Badge>}
              </div>
            </div>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <Link href={`/employees/${employee.id}/edit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Pencil /> Edit
              </Link>
              {active ? (
                !isSelf && (
                  <ActionButton
                    variant="destructive-outline"
                    action={setEmployeeStatus.bind(null, employee.id, "inactive")}
                    confirm={{
                      title: `Deactivate ${employee.fullName}?`,
                      description:
                        "They will be signed out and can't sign in. Their records and history are kept, and you can reactivate them any time.",
                      confirmLabel: "Deactivate",
                      destructive: true,
                    }}
                  >
                    <PowerOff /> Deactivate
                  </ActionButton>
                )
              ) : (
                <ActionButton action={setEmployeeStatus.bind(null, employee.id, "active")}>
                  <Power /> Reactivate
                </ActionButton>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="grid content-start gap-6 lg:col-span-3">
          <Card className="animate-in">
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-5 sm:grid-cols-2">
                <DetailRow icon={Phone} label="Mobile">
                  <a href={`tel:${employee.phone}`} className="text-primary hover:underline">
                    {employee.phone}
                  </a>
                </DetailRow>
                <DetailRow icon={IdCard} label="NIC">
                  {employee.nic ?? "—"}
                </DetailRow>
                <DetailRow icon={Mail} label="Email">
                  {employee.email ? (
                    <a href={`mailto:${employee.email}`} className="text-primary hover:underline">
                      {employee.email}
                    </a>
                  ) : (
                    "—"
                  )}
                </DetailRow>
                <DetailRow icon={CalendarDays} label="Joined on">
                  {formatDate(employee.joinedOn)}
                </DetailRow>
                <DetailRow icon={MapPin} label="Address">
                  {employee.address ?? "—"}
                </DetailRow>
                <DetailRow icon={UserRound} label="Record created">
                  {formatDateTime(employee.createdAt)}
                  {createdByName ? ` by ${createdByName}` : ""}
                </DetailRow>
                {employee.notes && (
                  <div className="sm:col-span-2">
                    <DetailRow icon={StickyNote} label="Notes">
                      <span className="whitespace-pre-line">{employee.notes}</span>
                    </DetailRow>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>

          <Suspense fallback={<CardSkeleton />}>
            <EmployeeActivity employeeId={employee.id} userId={account?.id ?? null} canSeeAll={can(user.role, "audit.view")} />
          </Suspense>
        </div>

        <div className="grid content-start gap-6 lg:col-span-2">
          {user.role === "admin" && account && <OutletAssignment employeeId={employee.id} admin={account.role === "admin"} />}
          {canManageUsers ? (
            <AccessPanel
              employeeId={employee.id}
              employeeName={employee.fullName}
              employeeActive={active}
              account={account}
              activeSessions={activeSessions}
              isSelf={isSelf}
              now={now}
            />
          ) : (
            <Card className="animate-in">
              <CardHeader>
                <CardTitle>System access</CardTitle>
                <CardDescription>Only administrators can change logins.</CardDescription>
              </CardHeader>
              <CardContent className="text-sm">
                {account ? (
                  <p>
                    Signs in as <span className="font-mono font-semibold">@{account.username}</span> with the{" "}
                    <span className="font-semibold">{ROLE_INFO[account.role].label}</span> role
                    {account.isActive ? "." : " (login disabled)."}
                  </p>
                ) : (
                  <p className="text-subtle">No system login.</p>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

async function EmployeeActivity({ employeeId, userId, canSeeAll }: { employeeId: string; userId: string | null; canSeeAll: boolean }) {
  if (!canSeeAll) return null;
  const [byEmployee, byUser] = await Promise.all([
    recentAuditLogs(10, { entityType: "employee", entityId: employeeId }),
    userId ? recentAuditLogs(10, { entityType: "user", entityId: userId }) : Promise.resolve([]),
  ]);
  const entries = [...byEmployee, ...byUser].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 10);

  return (
    <Card className="animate-in">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="grid gap-1">
          <CardTitle>History</CardTitle>
          <CardDescription>Changes to this employee and their login</CardDescription>
        </div>
        {userId && (
          <Link href={`/audit-logs?user=${userId}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Their actions
          </Link>
        )}
      </CardHeader>
      <CardContent className="pt-2">
        {entries.length === 0 ? <p className="py-4 text-sm text-subtle">No history yet.</p> : <AuditList entries={entries} compact />}
      </CardContent>
    </Card>
  );
}

async function OutletAssignment({employeeId,admin}:{employeeId:string;admin:boolean}) {
  const db = await getDb();
  if (!(await hasOutletTables(db))) return null;
  const [assigned] = await db.select().from(schema.outletAssignments).where(eq(schema.outletAssignments.employeeId,employeeId));
  if (admin && !assigned) return null;
  const outlets = await db.select().from(schema.outlets).orderBy(schema.outlets.name);
  return <Card>
    <CardHeader><CardTitle>Outlat access</CardTitle></CardHeader>
    <CardContent>
      <form action={assignOutlet.bind(null,employeeId)} className="grid gap-3">
        <Select name="outlet" aria-label="Assigned outlet" defaultValue={assigned?.outletId ?? ""}>
          <option value="">No outlet assigned</option>
          {!admin && outlets.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
        <p className="text-sm text-subtle">Assigning an outlet limits this login to that location. Saving signs the employee out. Without an assignment, Outlet Employees wait for access. Other roles regain their usual permissions.</p>
        <Button type="submit">Save outlet access</Button>
      </form>
    </CardContent>
  </Card>;
}
