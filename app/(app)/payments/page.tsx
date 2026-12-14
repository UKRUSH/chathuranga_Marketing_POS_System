import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Plus, RotateCcw, Search, Wallet } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { listPayments, PAYMENT_PAGE_SIZE, paymentStatusCounts } from "@/lib/data/payments";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDateTime, formatMoney } from "@/lib/format";
import { PAYMENT_METHODS, PAYMENT_SOURCE, PAYMENT_STATUS } from "@/lib/payment-labels";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Payments" };

type Props = PageProps<"/payments">;

const TABS = [
  { value: "", label: "All" },
  { value: "pending", label: "Awaiting verification" },
  { value: "confirmed", label: "Confirmed" },
  { value: "rejected", label: "Rejected" },
  { value: "voided", label: "Voided" },
];

export default function PaymentsPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Sales & Money"
        title="Payments"
        description="Money received from customers — at the till, on delivery, in the field and at the office. Bank transfers and cheques wait here until the office verifies them."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-40 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <Payments searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const user = await requireUser();
  if (!can(user.role, "payments.manage") && !can(user.role, "payments.collect")) return null;
  return (
    <Link href="/payments/new" className={buttonVariants()}>
      <Plus /> Record payment
    </Link>
  );
}

async function Payments({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "payments.view") && !can(user.role, "payments.collect")) return <AccessDenied />;
  const sp = await searchParams;
  const f = { status: firstParam(sp.status), method: firstParam(sp.method), q: firstParam(sp.q), from: firstParam(sp.from), to: firstParam(sp.to) };
  const page = parsePage(sp.page);
  const [{ rows, total, value, byMethod }, counts] = await Promise.all([listPayments({ ...f, page }, user), paymentStatusCounts(user)]);
  const filtered = Boolean(f.method || f.q || f.from || f.to);
  const href = (overrides: Record<string, string>) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...overrides })) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/payments?${qs}` : "/payments";
  };

  return (
    <Card className="animate-in overflow-hidden">
      <div className="flex gap-1.5 overflow-x-auto border-b border-border p-4 sm:px-5" role="group" aria-label="Filter by status">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={href({ status: t.value, page: "" })}
            aria-current={f.status === t.value ? "true" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors",
              f.status === t.value ? "bg-secondary text-secondary-foreground" : "border border-border bg-surface text-subtle hover:text-foreground",
            )}
          >
            {t.label}
            {t.value === "pending" && (counts.pending ?? 0) > 0 && <span className="rounded-full bg-warning/30 px-1.5 text-[10px] tabular-nums">{counts.pending}</span>}
          </Link>
        ))}
      </div>
      <Form action="/payments" className="grid gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto]">
        {f.status && <input type="hidden" name="status" value={f.status} />}
        <div className="grid gap-1.5">
          <Label htmlFor="pq" className="text-xs">
            Search
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input id="pq" name="q" type="search" defaultValue={f.q} placeholder="PAY no., customer, reference, cheque…" className="pl-11" />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pmethod" className="text-xs">
            Method
          </Label>
          <Select id="pmethod" name="method" defaultValue={f.method}>
            <option value="">All methods</option>
            {Object.entries(PAYMENT_METHODS).map(([value, m]) => (
              <option key={value} value={value}>
                {m.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pfrom" className="text-xs">
            From
          </Label>
          <Input id="pfrom" name="from" type="date" defaultValue={f.from} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pto" className="text-xs">
            To
          </Label>
          <Input id="pto" name="to" type="date" defaultValue={f.to} />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="secondary" className="h-10 flex-1 xl:flex-none">
            Apply
          </Button>
          {filtered && (
            <Link href={href({ method: "", q: "", from: "", to: "", page: "" })} className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters">
              <RotateCcw />
            </Link>
          )}
        </div>
      </Form>
      <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-border px-5 py-3 text-sm sm:px-6">
        <span>
          <strong className="tabular-nums">{formatMoney(value)}</strong> confirmed
        </span>
        {(Object.keys(PAYMENT_METHODS) as (keyof typeof PAYMENT_METHODS)[])
          .filter((m) => byMethod[m])
          .map((m) => (
            <span key={m} className="text-subtle">
              {PAYMENT_METHODS[m].label} {formatMoney(byMethod[m])}
            </span>
          ))}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Wallet} title={f.status === "pending" ? "Nothing waiting for verification" : "No payments here"} />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Payment</TH>
              <TH>Customer</TH>
              <TH>Method</TH>
              <TH>For</TH>
              <TH>Collected by</TH>
              <TH className="text-right">Amount</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} className="relative">
                <TD>
                  <div className="grid leading-tight">
                    <Link href={`/payments/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                      {r.number}
                    </Link>
                    <span className="text-xs whitespace-nowrap text-subtle">{formatDateTime(r.receivedAt)}</span>
                  </div>
                </TD>
                <TD className="text-sm">{r.customerId ? (r.businessName ?? r.customerName) : <span className="text-subtle">Walk-in</span>}</TD>
                <TD>
                  <div className="grid leading-tight">
                    <span className="text-sm">{PAYMENT_METHODS[r.method].label}</span>
                    {(r.referenceNo || r.chequeNo) && <span className="font-mono text-xs text-subtle">{r.chequeNo ? `Chq ${r.chequeNo}` : r.referenceNo}</span>}
                  </div>
                </TD>
                <TD className="max-w-48 truncate font-mono text-xs text-subtle">{r.documents ?? "Advance"}</TD>
                <TD>
                  <div className="grid leading-tight">
                    <span className="text-sm">{r.collectedByName}</span>
                    <span className="text-xs text-subtle">{PAYMENT_SOURCE[r.source]}</span>
                  </div>
                </TD>
                <TD className={cn("text-right font-semibold whitespace-nowrap tabular-nums", (r.status === "rejected" || r.status === "voided") && "text-subtle line-through")}>{formatMoney(r.amount)}</TD>
                <TD>
                  <Badge variant={PAYMENT_STATUS[r.status].variant}>{PAYMENT_STATUS[r.status].label}</Badge>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {total > 0 && <Pagination page={page} pageSize={PAYMENT_PAGE_SIZE} total={total} hrefFor={(p) => href({ page: p > 1 ? String(p) : "" })} />}
    </Card>
  );
}
