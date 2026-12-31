import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, FileUp, KeyRound, Lock, Plus, RotateCcw, Search, ShieldAlert, SlidersHorizontal, Truck, UserPlus, UserRound, Users, X } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, ROLE_INFO, ROLES, type Role } from "@/lib/auth/permissions";
import { EMPLOYEE_PAGE_SIZE, employeeOverview, listEmployees, roleCounts } from "@/lib/data/employees";
import { firstParam, parsePage } from "@/lib/data/search";
import { TEAM_ROLES } from "@/lib/delivery-labels";
import type { TeamMemberRole } from "@/lib/db/schema";
import { formatDate, formatRelative } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { cn } from "@/lib/utils";
import { teamHue } from "../deliveries/delivery-table";
import { StockTiles, type StockTile } from "../transfers/stock-ui";
import { LiveForm } from "@/components/live-form";

export const metadata: Metadata = { title: "Employees" };

const DAY = 86_400_000;

export default function EmployeesPage({ searchParams }: PageProps<"/employees">) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Administration"
        title="Employees"
        description="Everyone who works for the business, and their system logins. Employees are deactivated, never deleted, so their history stays intact."
        actions={
          <Suspense fallback={null}>
            <NewEmployeeButton />
          </Suspense>
        }
      />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-[104px] rounded-xl" />
              ))}
            </div>
            <TableSkeleton rows={8} />
          </div>
        }
      >
        <Employees searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewEmployeeButton() {
  const { allowed } = await authorize("employees.manage");
  if (!allowed) return null;
  return (
    <>
      <Link href="/employees/import" className={buttonVariants({ variant: "outline" })}>
        <FileUp /> Import
      </Link>
      <Link href="/employees/new" className={buttonVariants()}>
        <Plus /> New employee
      </Link>
    </>
  );
}

type AccountInfo = { userId: string | null; role: Role | null; isActive: boolean | null; lockedUntil: Date | null };
type Access = "none" | "disabled" | "locked" | Role;

function accessOf(row: AccountInfo, now: number): Access {
  if (!row.userId || !row.role) return "none";
  if (!row.isActive) return "disabled";
  if (row.lockedUntil && row.lockedUntil.getTime() > now) return "locked";
  return row.role;
}

function AccessPill({ access }: { access: Access }) {
  return (
    <span className="emp-role" data-access={access}>
      {access === "locked" ? <Lock className="size-3" aria-hidden /> : access === "disabled" ? <ShieldAlert className="size-3" aria-hidden /> : access === "none" ? null : <KeyRound className="size-3" aria-hidden />}
      {access === "none" ? "No login" : access === "disabled" ? "Login disabled" : access === "locked" ? "Locked" : ROLE_INFO[access].label}
    </span>
  );
}

/** "2 yrs", "5 mo", "3 wks" since a YYYY-MM-DD date. */
function tenure(joinedOn: string | null, now: number) {
  if (!joinedOn) return null;
  const days = Math.floor((now - Date.parse(`${joinedOn}T00:00:00Z`)) / DAY);
  if (days < 0) return "starts soon";
  if (days < 14) return `${days} day${days === 1 ? "" : "s"}`;
  if (days < 60) return `${Math.floor(days / 7)} wks`;
  if (days < 730) return `${Math.floor(days / 30)} mo`;
  return `${Math.floor(days / 365)} yrs`;
}

async function Employees({ searchParams }: Pick<PageProps<"/employees">, "searchParams">) {
  const { user, allowed } = await authorize("employees.view");
  if (!allowed) return <AccessDenied />;

  const sp = await searchParams;
  const q = firstParam(sp.q);
  const status = firstParam(sp.status);
  const access = firstParam(sp.access);
  const page = parsePage(sp.page);
  const [{ rows, total }, o, roles] = await Promise.all([listEmployees({ q, status, access, page }), employeeOverview(), roleCounts()]);
  const filtered = Boolean(q || status || access);
  const now = requestTime();
  const manage = can(user.role, "employees.manage");

  const href = (over: Partial<Record<"q" | "status" | "access", string>> & { page?: number } = {}) => {
    const m = { q, status, access, ...over };
    const params = new URLSearchParams();
    for (const k of ["q", "status", "access"] as const) if (m[k]) params.set(k, m[k]!);
    if (over.page && over.page > 1) params.set("page", String(over.page));
    const qs = params.toString();
    return qs ? `/employees?${qs}` : "/employees";
  };

  const loginRate = o.active ? Math.round((o.withLogin / o.active) * 100) : 0;
  const tiles: StockTile[] = [
    { label: "Active employees", value: String(o.active), hint: o.joined30 ? `+${o.joined30} added in the last 30 days` : `${o.inactive} inactive`, icon: Users, tone: "primary", href: href({ status: "active", access: "" }) },
    { label: "With a login", value: String(o.withLogin), hint: o.neverSignedIn ? `${o.neverSignedIn} never signed in` : `${loginRate}% of active staff`, icon: KeyRound, tone: o.neverSignedIn ? "warning" : "success", href: href({ access: "with" }) },
    {
      label: "Login problems",
      value: String(o.locked + o.disabled),
      hint: o.locked || o.disabled ? `${o.locked} locked · ${o.disabled} disabled` : "Every login is working",
      icon: ShieldAlert,
      tone: o.locked ? "danger" : o.disabled ? "warning" : "success",
    },
    { label: "In delivery teams", value: String(o.inTeam), hint: `${Math.max(0, o.active - o.inTeam)} active staff not in a team`, icon: Truck, tone: "muted", href: "/vehicles" },
  ];
  const roleTotal = ROLES.reduce((n, r) => n + roles[r], 0);
  const pills = [
    ...(q ? [{ label: `“${q}”`, clear: href({ q: "" }) }] : []),
    ...(status ? [{ label: status === "active" ? "Active" : "Inactive", clear: href({ status: "" }) }] : []),
    ...(access ? [{ label: access === "with" ? "Has a login" : access === "without" ? "No login" : `Role: ${ROLE_INFO[access as Role]?.label ?? access}`, clear: href({ access: "" }) }] : []),
  ];

  return (
    <div className="grid gap-6">
      <StockTiles tiles={tiles} />

      {roleTotal > 0 && (
        <section aria-label="Logins by role" className="surface grid gap-3 rounded-xl p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">Active logins by role</h2>
            <span className="text-xs text-subtle">{roleTotal} people can sign in</span>
          </div>
          <div className="emp-split" aria-hidden>
            {ROLES.map((r) => (roles[r] ? <span key={r} data-access={r} style={{ flexGrow: roles[r] }} title={`${ROLE_INFO[r].label}: ${roles[r]}`} /> : null))}
          </div>
          <ul className="flex flex-wrap gap-1.5">
            {ROLES.map((r) => (
              <li key={r}>
                <Link href={href({ access: access === r ? "" : r })} className="emp-role-chip" data-access={r} data-active={access === r ? "" : undefined} title={ROLE_INFO[r].description}>
                  <span className="emp-dot" aria-hidden />
                  {ROLE_INFO[r].label}
                  <span className="tabular-nums">{roles[r]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Card className="animate-in overflow-hidden">
        <LiveForm action="/employees" className="emp-toolbar grid grid-cols-2 gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-[1fr_11rem_12rem_auto]">
          <div className="relative col-span-2 md:col-span-1">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input name="q" type="search" defaultValue={q} placeholder="Search name, code, phone, NIC, username…" aria-label="Search employees" className="pl-11" autoComplete="off" />
          </div>
          <Select name="status" defaultValue={status} aria-label="Status">
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
          <Select name="access" defaultValue={access} aria-label="System access">
            <option value="">Any access</option>
            <option value="with">Has a login</option>
            <option value="without">No login</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                Role: {ROLE_INFO[r].label}
              </option>
            ))}
          </Select>
          <div className="col-span-2 flex gap-2 md:col-span-1">
            <Button type="submit" variant="secondary" className="flex-1 md:flex-none">
              <SlidersHorizontal /> Apply
            </Button>
            {filtered && (
              <Link href="/employees" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
                <RotateCcw />
              </Link>
            )}
          </div>
        </LiveForm>

        {total > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-subtle sm:px-5">
            <span>
              <strong className="font-semibold text-foreground tabular-nums">{total}</strong> employee{total === 1 ? "" : "s"}
            </span>
            {pills.map((p) => (
              <Link key={p.label} href={p.clear} className="sal-pill" title="Remove filter">
                {p.label} <X className="size-3" aria-hidden />
              </Link>
            ))}
          </div>
        )}

        {rows.length === 0 ? (
          <EmptyState
            icon={UserRound}
            title={filtered ? "No employees match these filters" : "No employees yet"}
            description={filtered ? "Try a different search or clear the filters." : "Add your first employee to get started."}
            action={
              !filtered && manage ? (
                <Link href="/employees/new" className={buttonVariants({ size: "sm" })}>
                  <UserPlus /> New employee
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Desktop / tablet: table */}
            <div className="hidden pt-3 md:block">
              <Table>
                <THead>
                  <TR className="hover:bg-transparent">
                    <TH>Employee</TH>
                    <TH>Designation</TH>
                    <TH>Team</TH>
                    <TH>System access</TH>
                    <TH>Last sign-in</TH>
                    <TH className="w-10">
                      <span className="sr-only">Open</span>
                    </TH>
                  </TR>
                </THead>
                <TBody>
                  {rows.map((row, i) => {
                    const acc = accessOf(row, now);
                    const recent = row.lastLoginAt && now - row.lastLoginAt.getTime() < DAY;
                    const t = tenure(row.joinedOn, now);
                    return (
                      <TR key={row.id} className="emp-row group relative" data-inactive={row.status === "active" ? undefined : ""} style={{ "--i": i } as CSSProperties}>
                        <TD>
                          <div className="flex items-center gap-3">
                            <span className="relative">
                              <Avatar name={row.fullName} className="emp-avatar" />
                              {recent && <span className="emp-online" title="Signed in within the last day" />}
                            </span>
                            <div className="grid leading-tight">
                              <span className="flex items-center gap-1.5">
                                <Link href={`/employees/${row.id}`} className="font-semibold after:absolute after:inset-0 focus-visible:outline-none group-focus-within:text-primary">
                                  {row.fullName}
                                </Link>
                                {row.status !== "active" && <span className="emp-inactive">Inactive</span>}
                              </span>
                              <span className="font-mono text-xs text-subtle">
                                {row.code}
                                {row.username ? ` · @${row.username}` : ""}
                              </span>
                            </div>
                          </div>
                        </TD>
                        <TD>
                          <span className="grid leading-tight">
                            <span className="text-sm">{row.designation}</span>
                            <span className="text-[11px] text-subtle">
                              <span className="font-mono">{row.phone}</span>
                              {t ? ` · ${t}` : ""}
                            </span>
                          </span>
                        </TD>
                        <TD>
                          {row.teamName ? (
                            <span className="grid justify-items-start gap-0.5">
                              <span className="dlv-team" style={{ "--team-hue": teamHue(row.teamName) } as CSSProperties}>
                                <Truck className="size-3" aria-hidden />
                                {row.teamName}
                              </span>
                              {row.teamRole && <span className="text-[11px] text-subtle">{TEAM_ROLES[row.teamRole as TeamMemberRole] ?? row.teamRole}</span>}
                            </span>
                          ) : (
                            <span className="text-xs text-subtle">—</span>
                          )}
                        </TD>
                        <TD>
                          <AccessPill access={acc} />
                        </TD>
                        <TD className="text-xs whitespace-nowrap text-subtle">
                          {row.lastLoginAt ? (
                            <span className={cn(recent && "font-semibold text-[color-mix(in_oklch,var(--chart-4)_65%,var(--foreground))]")} title={formatDate(row.lastLoginAt)}>
                              {formatRelative(row.lastLoginAt, now)}
                            </span>
                          ) : row.userId ? (
                            <span className="emp-never">Never</span>
                          ) : (
                            "—"
                          )}
                        </TD>
                        <TD>
                          <ChevronRight className="emp-chevron size-4 text-subtle" aria-hidden />
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </div>

            {/* Phone: cards */}
            <ul className="grid grid-cols-1 gap-2 p-3 md:hidden">
              {rows.map((row) => {
                const acc = accessOf(row, now);
                const recent = row.lastLoginAt && now - row.lastLoginAt.getTime() < DAY;
                return (
                  <li key={row.id} className="min-w-0">
                    <Link href={`/employees/${row.id}`} className="emp-card flex min-w-0 items-center gap-3 rounded-xl p-3" data-inactive={row.status === "active" ? undefined : ""}>
                      <span className="relative">
                        <Avatar name={row.fullName} className="emp-avatar" />
                        {recent && <span className="emp-online" />}
                      </span>
                      <div className="grid min-w-0 flex-1 gap-1">
                        <div className="flex min-w-0 items-center justify-between gap-2">
                          <span className="min-w-0 truncate font-semibold">{row.fullName}</span>
                          <span className="shrink-0">
                            <AccessPill access={acc} />
                          </span>
                        </div>
                        <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-subtle">
                          <span className="min-w-0 truncate">
                            {row.designation}
                            {row.teamName ? ` · ${row.teamName}` : ""}
                          </span>
                          {row.status !== "active" && <span className="emp-inactive">Inactive</span>}
                        </div>
                      </div>
                      <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {total > 0 && <Pagination page={page} pageSize={EMPLOYEE_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p })} />}
      </Card>
    </div>
  );
}
