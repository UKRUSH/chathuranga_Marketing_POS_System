import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { FileUp, MapPin, Plus, RotateCcw, Search, Store } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { areaOptions, CUSTOMER_PAGE_SIZE, listCustomers } from "@/lib/data/customers";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatRelative } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { CUSTOMER_TYPES } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";

export const metadata: Metadata = { title: "Customers" };

type Props = PageProps<"/customers">;

export default function CustomersPage({ searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Customers"
        description="Shops and buyers. Search by phone when a customer calls — however the number is typed."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-40 rounded-lg" />}>
            <HeaderActions />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <CustomerTable searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function HeaderActions() {
  const { user, allowed } = await authorize("customers.view");
  if (!allowed) return null;
  const manage = can(user.role, "customers.manage");
  return (
    <>
      <Link href="/customers/areas" className={buttonVariants({ variant: "outline" })}>
        <MapPin /> Areas
      </Link>
      {manage && (
        <Link href="/customers/import" className={buttonVariants({ variant: "outline" })}>
          <FileUp /> Import
        </Link>
      )}
      {manage && (
        <Link href="/customers/new" className={buttonVariants()}>
          <Plus /> New customer
        </Link>
      )}
    </>
  );
}

async function CustomerTable({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("customers.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const f = { q: firstParam(sp.q), areaId: firstParam(sp.area), type: firstParam(sp.type), status: firstParam(sp.status) };
  const page = parsePage(sp.page);
  const [{ rows, total }, areas] = await Promise.all([listCustomers({ ...f, page }), areaOptions()]);
  const filtered = Boolean(f.q || f.areaId || f.type || f.status);
  const now = requestTime();

  const hrefFor = (p: number) => {
    const params = new URLSearchParams();
    if (f.q) params.set("q", f.q);
    if (f.areaId) params.set("area", f.areaId);
    if (f.type) params.set("type", f.type);
    if (f.status) params.set("status", f.status);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/customers?${qs}` : "/customers";
  };

  return (
    <Card className="animate-in overflow-hidden">
      <Form action="/customers" className="grid gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-[1fr_12rem_10rem_9rem_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input name="q" type="search" defaultValue={f.q} placeholder="Phone, name, shop or code…" aria-label="Search customers" className="pl-11" />
        </div>
        <Select name="area" defaultValue={f.areaId} aria-label="Area">
          <option value="">All areas</option>
          <option value="none">No area</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </Select>
        <Select name="type" defaultValue={f.type} aria-label="Type">
          <option value="">All types</option>
          {Object.entries(CUSTOMER_TYPES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Select name="status" defaultValue={f.status} aria-label="Status">
          <option value="">Active</option>
          <option value="inactive">Inactive</option>
          <option value="all">All</option>
        </Select>
        <div className="flex gap-2">
          <Button type="submit" variant="secondary" className="flex-1 md:flex-none">
            Filter
          </Button>
          {filtered && (
            <Link href="/customers" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
              <RotateCcw />
            </Link>
          )}
        </div>
      </Form>

      {rows.length === 0 ? (
        <EmptyState
          icon={Store}
          title={filtered ? "No customers match" : "No customers yet"}
          description={filtered && f.q ? "Not found? Add them as a new customer." : undefined}
          action={
            can(user.role, "customers.manage") ? (
              <Link href={`/customers/new${/\d{6,}/.test(f.q) ? `?phone=${encodeURIComponent(f.q)}` : ""}`} className={buttonVariants()}>
                <Plus /> New customer
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Customer</TH>
              <TH>Phone</TH>
              <TH>Area</TH>
              <TH>Type</TH>
              <TH className="text-right">Orders</TH>
              <TH>Last order</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} className="relative">
                <TD>
                  <div className="flex items-center gap-3">
                    <Avatar name={r.businessName ?? r.name} />
                    <div className="grid leading-tight">
                      <Link href={`/customers/${r.id}`} className="font-semibold after:absolute after:inset-0 hover:text-primary">
                        {r.businessName ?? r.name}
                      </Link>
                      <span className="text-xs text-subtle">
                        {r.businessName ? `${r.name} · ` : ""}
                        <span className="font-mono">{r.code}</span>
                        {!r.isActive && " · inactive"}
                      </span>
                    </div>
                  </div>
                </TD>
                <TD className="font-mono text-xs whitespace-nowrap">{formatPhone(r.phone)}</TD>
                <TD className="text-sm text-subtle">{r.areaName ?? "—"}</TD>
                <TD>
                  <Badge variant={r.type === "wholesale" ? "default" : "muted"}>{CUSTOMER_TYPES[r.type]}</Badge>
                </TD>
                <TD className="text-right tabular-nums">{r.orderCount}</TD>
                <TD className="text-xs whitespace-nowrap text-subtle">{r.lastOrderAt ? formatRelative(r.lastOrderAt, now) : "Never"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {total > 0 && <Pagination page={page} pageSize={CUSTOMER_PAGE_SIZE} total={total} hrefFor={hrefFor} />}
    </Card>
  );
}
