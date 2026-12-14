import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Receipt, RotateCcw, Search, Settings2, ShoppingCart } from "lucide-react";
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
import { isTeamScoped, teamOptions } from "@/lib/data/delivery";
import { listSales, SALE_PAGE_SIZE } from "@/lib/data/pos";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Sales" };

type Props = PageProps<"/sales">;

export default function SalesPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Sales & Money"
        title="Sales"
        description="Every invoice from the field POS. Search by invoice number, customer or seller."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-32 rounded-lg" />}>
            <HeaderActions />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={10} />}>
        <Sales searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function HeaderActions() {
  const user = await requireUser();
  return (
    <>
      {can(user.role, "users.manage") && (
        <Link href="/sales/settings" className={buttonVariants({ variant: "outline" })}>
          <Settings2 /> Discount limit
        </Link>
      )}
      {can(user.role, "pos.use") && (
        <Link href="/pos" className={buttonVariants()}>
          <ShoppingCart /> Open POS
        </Link>
      )}
    </>
  );
}

async function Sales({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "sales.view")) return <AccessDenied />;
  const sp = await searchParams;
  const today = todayIso();
  const scoped = isTeamScoped(user);
  const f = {
    q: firstParam(sp.q),
    status: firstParam(sp.status),
    from: firstParam(sp.from) || today,
    to: firstParam(sp.to) || today,
    teamId: scoped ? "" : firstParam(sp.team),
  };
  const page = parsePage(sp.page);
  const [{ rows, total, value, completed }, teams] = await Promise.all([listSales({ ...f, page }, user), scoped ? Promise.resolve([]) : teamOptions()]);
  const href = (p: number) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: f.q, status: f.status, from: f.from, to: f.to, team: f.teamId })) if (v) params.set(k, v);
    if (p > 1) params.set("page", String(p));
    return `/sales?${params.toString()}`;
  };

  return (
    <Card className="animate-in overflow-hidden">
      <Form action="/sales" className={cn("grid gap-3 border-b border-border p-4 sm:p-5 md:grid-cols-3", scoped ? "xl:grid-cols-[1.4fr_0.8fr_0.8fr_0.8fr_auto]" : "xl:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_0.8fr_auto]")}>
        <div className="grid gap-1.5">
          <Label htmlFor="sq" className="text-xs">
            Search
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input id="sq" name="q" type="search" defaultValue={f.q} placeholder="INV no., customer, seller…" className="pl-11" />
          </div>
        </div>
        {!scoped && (
          <div className="grid gap-1.5">
            <Label htmlFor="steam" className="text-xs">
              Team
            </Label>
            <Select id="steam" name="team" defaultValue={f.teamId}>
              <option value="">All teams</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor="sstatus" className="text-xs">
            Status
          </Label>
          <Select id="sstatus" name="status" defaultValue={f.status}>
            <option value="">All</option>
            <option value="completed">Completed</option>
            <option value="voided">Voided</option>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="sfrom" className="text-xs">
            From
          </Label>
          <Input id="sfrom" name="from" type="date" defaultValue={f.from} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="sto" className="text-xs">
            To
          </Label>
          <Input id="sto" name="to" type="date" defaultValue={f.to} />
        </div>
        <div className="flex items-end gap-2">
          <Button type="submit" variant="secondary" className="h-10 flex-1 xl:flex-none">
            Apply
          </Button>
          <Link href="/sales" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Today" title="Back to today">
            <RotateCcw />
          </Link>
        </div>
      </Form>
      <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-border px-5 py-3 text-sm sm:px-6">
        <span>
          <strong className="tabular-nums">{completed}</strong> sale{completed === 1 ? "" : "s"}
        </span>
        <span>
          <strong className="tabular-nums">{formatMoney(value)}</strong> sold
        </span>
        {total - completed > 0 && <span className="text-subtle">{total - completed} voided</span>}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Receipt} title="No sales in this period" />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Invoice</TH>
              <TH>Customer</TH>
              <TH>Sold by</TH>
              <TH>Payment</TH>
              <TH className="text-right">Items</TH>
              <TH className="text-right">Total</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id} className="relative">
                <TD>
                  <div className="grid leading-tight">
                    <Link href={`/sales/${r.id}`} className="font-mono text-sm font-semibold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                      {r.number}
                    </Link>
                    <span className="text-xs whitespace-nowrap text-subtle">{formatDateTime(r.createdAt)}</span>
                  </div>
                </TD>
                <TD className="text-sm">{r.customerName}</TD>
                <TD>
                  <div className="grid leading-tight">
                    <span className="text-sm">{r.sellerName}</span>
                    <span className="text-xs text-subtle">
                      {r.teamName} · <span className="font-mono">{r.registrationNo}</span>
                    </span>
                  </div>
                </TD>
                <TD className="text-sm">{r.paymentMethod === "cash" ? "Cash" : r.paymentMethod === "card" ? "Card" : "On account"}</TD>
                <TD className="text-right tabular-nums">{r.items}</TD>
                <TD className="text-right whitespace-nowrap">
                  <span className={cn("font-semibold tabular-nums", r.status === "voided" && "text-subtle line-through")}>{formatMoney(r.total)}</span>
                  {r.discountPercent > 0 && <span className="block text-xs text-subtle">{r.discountPercent}% off</span>}
                </TD>
                <TD>{r.status === "voided" ? <Badge variant="destructive">Voided</Badge> : <Badge variant="success">Completed</Badge>}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {total > 0 && <Pagination page={page} pageSize={SALE_PAGE_SIZE} total={total} hrefFor={href} />}
    </Card>
  );
}
