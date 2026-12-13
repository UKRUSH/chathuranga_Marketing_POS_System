import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { RotateCcw, ScrollText, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { AuditList } from "@/components/audit-list";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { TableSkeleton } from "@/components/ui/skeleton";
import { AUDIT_ACTION_GROUPS } from "@/lib/audit";
import { authorize } from "@/lib/auth/dal";
import { AUDIT_PAGE_SIZE, auditActors, listAuditLogs } from "@/lib/data/audit";
import { firstParam, parsePage } from "@/lib/data/search";
import { todayIso } from "@/lib/format";

export const metadata: Metadata = { title: "Audit Log" };

export default function AuditLogsPage({ searchParams }: PageProps<"/audit-logs">) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Administration"
        title="Audit log"
        description="A permanent record of sign-ins, security events and every change made in the system — who, what, when, from which device."
      />
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <AuditContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AuditContent({ searchParams }: Pick<PageProps<"/audit-logs">, "searchParams">) {
  const { allowed } = await authorize("audit.view");
  if (!allowed) return <AccessDenied />;

  const sp = await searchParams;
  const filters = {
    group: firstParam(sp.group),
    userId: firstParam(sp.user),
    from: firstParam(sp.from),
    to: firstParam(sp.to),
    q: firstParam(sp.q),
    page: parsePage(sp.page),
  };
  const [{ rows, total }, actors] = await Promise.all([listAuditLogs(filters), auditActors()]);
  const filtered = Boolean(filters.group || filters.userId || filters.from || filters.to || filters.q);
  const today = todayIso();

  const hrefFor = (p: number) => {
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.group) params.set("group", filters.group);
    if (filters.userId) params.set("user", filters.userId);
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/audit-logs?${qs}` : "/audit-logs";
  };

  return (
    <Card className="animate-in overflow-hidden">
      <Form action="/audit-logs" className="grid gap-3 border-b border-glass-border p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1fr_0.8fr_0.8fr_auto]">
        <div className="grid gap-1.5">
          <Label htmlFor="q" className="text-xs">
            Search
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input id="q" name="q" type="search" defaultValue={filters.q} placeholder="Text, person or IP…" className="pl-11" />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="group" className="text-xs">
            Event type
          </Label>
          <Select id="group" name="group" defaultValue={filters.group}>
            <option value="">All events</option>
            {Object.entries(AUDIT_ACTION_GROUPS).map(([key, g]) => (
              <option key={key} value={key}>
                {g.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="user" className="text-xs">
            Done by
          </Label>
          <Select id="user" name="user" defaultValue={filters.userId}>
            <option value="">Anyone</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} (@{a.username})
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="from" className="text-xs">
            From
          </Label>
          <Input id="from" name="from" type="date" max={today} defaultValue={filters.from} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="to" className="text-xs">
            To
          </Label>
          <Input id="to" name="to" type="date" max={today} defaultValue={filters.to} />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="secondary" className="h-11 flex-1 xl:flex-none">
            Apply
          </Button>
          {filtered && (
            <Link href="/audit-logs" className={buttonVariants({ variant: "ghost", size: "icon", className: "size-11" })} aria-label="Clear filters" title="Clear filters">
              <RotateCcw />
            </Link>
          )}
        </div>
      </Form>

      {rows.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title={filtered ? "No events match these filters" : "No events recorded yet"}
          description={filtered ? "Widen the date range or clear the filters." : undefined}
        />
      ) : (
        <AuditList entries={rows} />
      )}

      {total > 0 && <Pagination page={filters.page} pageSize={AUDIT_PAGE_SIZE} total={total} hrefFor={hrefFor} />}
    </Card>
  );
}
