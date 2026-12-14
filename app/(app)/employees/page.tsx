import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { ChevronRight, FileUp, Lock, Plus, RotateCcw, Search, UserRound } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { ROLE_INFO, ROLES, type Role } from "@/lib/auth/permissions";
import { EMPLOYEE_PAGE_SIZE, listEmployees } from "@/lib/data/employees";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatRelative } from "@/lib/format";
import { requestTime } from "@/lib/now";

export const metadata: Metadata = { title: "Employees" };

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
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <EmployeesTable searchParams={searchParams} />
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

type AccountInfo = {
  userId: string | null;
  role: Role | null;
  isActive: boolean | null;
  lockedUntil: Date | null;
};

function AccessBadge({ row, now }: { row: AccountInfo; now: number }) {
  if (!row.userId || !row.role) return <Badge variant="muted">No login</Badge>;
  if (!row.isActive) return <Badge variant="destructive">Login disabled</Badge>;
  if (row.lockedUntil && row.lockedUntil.getTime() > now)
    return (
      <Badge variant="warning">
        <Lock /> Locked
      </Badge>
    );
  return <Badge>{ROLE_INFO[row.role].label}</Badge>;
}

async function EmployeesTable({ searchParams }: Pick<PageProps<"/employees">, "searchParams">) {
  const { allowed } = await authorize("employees.view");
  if (!allowed) return <AccessDenied />;

  const sp = await searchParams;
  const q = firstParam(sp.q);
  const status = firstParam(sp.status);
  const access = firstParam(sp.access);
  const page = parsePage(sp.page);
  const { rows, total } = await listEmployees({ q, status, access, page });
  const filtered = Boolean(q || status || access);
  const now = requestTime();

  const hrefFor = (p: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (status) params.set("status", status);
    if (access) params.set("access", access);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/employees?${qs}` : "/employees";
  };

  return (
    <Card className="animate-in overflow-hidden">
      <Form action="/employees" className="grid gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-[1fr_11rem_12rem_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input
            name="q"
            type="search"
            defaultValue={q}
            placeholder="Search name, code, phone, NIC, username…"
            aria-label="Search employees"
            className="pl-11"
          />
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
        <div className="flex gap-2">
          <Button type="submit" variant="secondary" className="flex-1 md:flex-none">
            Filter
          </Button>
          {filtered && (
            <Link href="/employees" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
              <RotateCcw />
            </Link>
          )}
        </div>
      </Form>

      {rows.length === 0 ? (
        <EmptyState
          icon={UserRound}
          title={filtered ? "No employees match these filters" : "No employees yet"}
          description={filtered ? "Try a different search or clear the filters." : "Add your first employee to get started."}
        />
      ) : (
        <>
          {/* Desktop / tablet: table */}
          <div className="hidden md:block">
            <Table>
              <THead>
                <TR className="hover:bg-transparent">
                  <TH>Employee</TH>
                  <TH>Designation</TH>
                  <TH>Phone</TH>
                  <TH>System access</TH>
                  <TH>Last sign-in</TH>
                  <TH>Status</TH>
                  <TH className="w-10">
                    <span className="sr-only">Open</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((row) => (
                  <TR key={row.id} className="group relative">
                    <TD>
                      <div className="flex items-center gap-3">
                        <Avatar name={row.fullName} />
                        <div className="grid leading-tight">
                          <Link
                            href={`/employees/${row.id}`}
                            className="font-semibold after:absolute after:inset-0 focus-visible:outline-none group-focus-within:text-primary"
                          >
                            {row.fullName}
                          </Link>
                          <span className="font-mono text-xs text-subtle">
                            {row.code}
                            {row.username ? ` · @${row.username}` : ""}
                          </span>
                        </div>
                      </div>
                    </TD>
                    <TD className="text-subtle">{row.designation}</TD>
                    <TD className="font-mono text-xs">{row.phone}</TD>
                    <TD>
                      <AccessBadge row={row} now={now} />
                    </TD>
                    <TD className="text-xs text-subtle">{row.lastLoginAt ? formatRelative(row.lastLoginAt, now) : "Never"}</TD>
                    <TD>
                      <Badge variant={row.status === "active" ? "success" : "muted"}>
                        {row.status === "active" ? "Active" : "Inactive"}
                      </Badge>
                    </TD>
                    <TD>
                      <ChevronRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>

          {/* Phone: cards */}
          <ul className="divide-y divide-border md:hidden">
            {rows.map((row) => (
              <li key={row.id}>
                <Link href={`/employees/${row.id}`} className="flex items-center gap-3 px-4 py-3.5 active:bg-accent/60">
                  <Avatar name={row.fullName} />
                  <div className="grid min-w-0 flex-1 gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">{row.fullName}</span>
                      <Badge variant={row.status === "active" ? "success" : "muted"}>
                        {row.status === "active" ? "Active" : "Inactive"}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-subtle">
                      <span className="truncate">
                        {row.designation} · {row.phone}
                      </span>
                      <AccessBadge row={row} now={now} />
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {total > 0 && <Pagination page={page} pageSize={EMPLOYEE_PAGE_SIZE} total={total} hrefFor={hrefFor} />}
    </Card>
  );
}
