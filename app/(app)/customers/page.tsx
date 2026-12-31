import { PackageSummary } from "./free-packages";
import { customerPackageStates } from "@/lib/sample-rewards";
import { cache, Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownUp,
  ClipboardPlus,
  FileUp,
  HandCoins,
  MapPin,
  MapPinOff,
  Phone,
  Plus,
  RotateCcw,
  Route as RouteIcon,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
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
import { can, type Role } from "@/lib/auth/permissions";
import {
  areaOptions,
  CUSTOMER_PAGE_SIZE,
  CUSTOMER_SORTS,
  customerOverview,
  listCustomers,
  type CustomerSort,
} from "@/lib/data/customers";
import { routeOptions } from "@/lib/data/routes";
import { firstParam, parsePage } from "@/lib/data/search";
import { formatMoney, formatRelative, todayIso } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { CUSTOMER_TYPES } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { LiveForm } from "@/components/live-form";

export const metadata: Metadata = { title: "Customers" };

type Props = PageProps<"/customers">;

/** Tiles and filter chips share the overview: query it once per request. */
const getOverview = cache(customerOverview);

/** Balances are money: only roles that see or collect payments get them. */
const canSeeMoney = (role: Role) =>
  can(role, "payments.view") || can(role, "payments.collect");

const DAY = 86_400_000;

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
      <Suspense fallback={<OverviewSkeleton />}>
        <Overview />
      </Suspense>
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
      <Link
        href="/customers/areas"
        className={buttonVariants({ variant: "outline" })}
      >
        <MapPin /> Areas
      </Link>
      {manage && (
        <Link
          href="/customers/import"
          className={buttonVariants({ variant: "outline" })}
        >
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

/* ---------------- Summary tiles ---------------- */

type Tone = "primary" | "success" | "warning" | "danger" | "muted";

const TONE_ICON: Record<Tone, string> = {
  primary: "bg-primary/12 text-primary",
  success:
    "bg-success/15 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]",
  warning:
    "bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]",
  danger: "bg-destructive/12 text-destructive",
  muted: "bg-foreground/6 text-subtle",
};

async function Overview() {
  const { user, allowed } = await authorize("customers.view");
  if (!allowed) return null;
  const s = await getOverview();
  const money = canSeeMoney(user.role);
  const activePct = s.active
    ? Math.round((s.orderedThisMonth / s.active) * 100)
    : 0;

  const tiles: {
    label: string;
    value: string | number;
    hint: string;
    icon: LucideIcon;
    tone: Tone;
    href?: string;
  }[] = [
    {
      label: "Active customers",
      value: s.active,
      hint: s.newThisMonth
        ? `+${s.newThisMonth} new in the last 30 days`
        : `${s.wholesale} wholesale`,
      icon: Users,
      tone: "primary",
      href: "/customers?sort=newest",
    },
    {
      label: "Ordered this month",
      value: s.orderedThisMonth,
      hint: `${activePct}% of active customers`,
      icon: ShoppingBag,
      tone: "success",
      href: "/customers?sort=recent",
    },
    money
      ? {
          label: "Owing",
          value: formatMoney(s.receivable),
          hint: `${s.owing} customer${s.owing === 1 ? "" : "s"} with a balance`,
          icon: HandCoins,
          tone: s.owing ? "warning" : "muted",
          href: "/customers?owing=1&sort=balance",
        }
      : {
          label: "Wholesale",
          value: s.wholesale,
          hint: "Active wholesale buyers",
          icon: Store,
          tone: "primary",
          href: "/customers?type=wholesale",
        },
    {
      label: "No area",
      value: s.noArea,
      hint: s.noArea
        ? "Assign one for delivery routes"
        : "Every customer has an area",
      icon: MapPinOff,
      tone: s.noArea ? "danger" : "muted",
      href: s.noArea ? "/customers?area=none" : undefined,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => {
        const body = (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-subtle">
                {t.label}
              </span>
              <span
                className={cn(
                  "flex size-8 items-center justify-center rounded-lg",
                  TONE_ICON[t.tone],
                )}
                aria-hidden
              >
                <t.icon className="size-4" />
              </span>
            </span>
            <span className="truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl">
              {t.value}
            </span>
            <span className="truncate text-xs text-subtle">{t.hint}</span>
          </>
        );
        return t.href ? (
          <Link
            key={t.label}
            href={t.href}
            className="cus-tile cus-tile-link surface grid gap-1.5 rounded-xl p-4"
            data-tone={t.tone}
          >
            {body}
          </Link>
        ) : (
          <div
            key={t.label}
            className="cus-tile surface grid gap-1.5 rounded-xl p-4"
            data-tone={t.tone}
          >
            {body}
          </div>
        );
      })}
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-[104px] rounded-xl" />
      ))}
    </div>
  );
}

/* ---------------- Table ---------------- */

type Recency = "fresh" | "recent" | "stale" | "never";

function recency(lastOrderAt: Date | null, now: number): Recency {
  if (!lastOrderAt) return "never";
  const days = (now - lastOrderAt.getTime()) / DAY;
  return days <= 7 ? "fresh" : days <= 30 ? "recent" : "stale";
}

const RECENCY_LABEL: Record<Recency, string> = {
  fresh: "Ordered this week",
  recent: "Ordered this month",
  stale: "No order for over a month",
  never: "Has never ordered",
};

/** Balance with how much of the credit limit it uses. */
function BalanceCell({
  balance,
  creditLimit,
}: {
  balance: number;
  creditLimit: number;
}) {
  if (Math.abs(balance) <= 0.005) return <span className="text-subtle">—</span>;
  if (balance < 0)
    return (
      <span className="grid justify-items-end leading-tight">
        <span className="font-semibold whitespace-nowrap text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))] tabular-nums">
          {formatMoney(-balance)}
        </span>
        <span className="text-[10.5px] text-subtle">in credit</span>
      </span>
    );
  const used = creditLimit > 0 ? balance / creditLimit : 1;
  const state =
    creditLimit <= 0 || used > 1 ? "over" : used >= 0.8 ? "near" : "ok";
  return (
    <span className="grid w-full max-w-36 justify-items-end gap-1 leading-tight">
      <span
        className={cn(
          "font-semibold whitespace-nowrap tabular-nums",
          state === "over" && "text-destructive",
        )}
      >
        {formatMoney(balance)}
      </span>
      {creditLimit > 0 ? (
        <>
          <span className="cus-credit" data-state={state} aria-hidden>
            <span style={{ width: `${Math.min(1, used) * 100}%` }} />
          </span>
          <span className="text-[10.5px] whitespace-nowrap text-subtle">
            {Math.round(used * 100)}% of {formatMoney(creditLimit)}
          </span>
        </>
      ) : (
        <span className="text-[10.5px] font-semibold text-destructive">
          cash only
        </span>
      )}
    </span>
  );
}

async function CustomerTable({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("customers.view");
  if (!allowed) return <AccessDenied />;
  const money = canSeeMoney(user.role);
  const canOrder = can(user.role, "orders.create");

  const sp = await searchParams;
  const typeParam = firstParam(sp.type);
  const sortParam = firstParam(sp.sort);
  const f = {
    q: firstParam(sp.q),
    areaId: firstParam(sp.area),
    routeId: firstParam(sp.route),
    type: typeParam === "retail" || typeParam === "wholesale" ? typeParam : "",
    status: firstParam(sp.status),
    owing: money && firstParam(sp.owing) === "1",
    sort: (sortParam in CUSTOMER_SORTS && (money || sortParam !== "balance")
      ? sortParam
      : "name") as CustomerSort,
  };
  const page = parsePage(sp.page);
  const [{ rows, total }, areas, routes, overview] = await Promise.all([
    listCustomers({ ...f, page }),
    areaOptions(),
    routeOptions(todayIso()),
    getOverview(),
  ]);
  const packages = await customerPackageStates(rows.map(r=>r.id));
  const filtered = Boolean(f.q || f.areaId || f.routeId || f.type || f.status || f.owing);
  const now = requestTime();

  const href = (
    o: Partial<{
      q: string;
      area: string;
      route: string;
      type: string;
      status: string;
      owing: boolean;
      sort: string;
      page: number;
    }>,
  ) => {
    const m = {
      q: f.q,
      area: f.areaId,
      route: f.routeId,
      type: f.type,
      status: f.status,
      owing: f.owing,
      sort: f.sort,
      page: 1,
      ...o,
    };
    const params = new URLSearchParams();
    if (m.q) params.set("q", m.q);
    if (m.area) params.set("area", m.area);
    if (m.route) params.set("route", m.route);
    if (m.type) params.set("type", m.type);
    if (m.status) params.set("status", m.status);
    if (m.owing) params.set("owing", "1");
    if (m.sort && m.sort !== "name") params.set("sort", m.sort);
    if (m.page > 1) params.set("page", String(m.page));
    const qs = params.toString();
    return qs ? `/customers?${qs}` : "/customers";
  };

  const areaLabel =
    f.areaId === "none"
      ? "No area"
      : areas.find((a) => a.id === f.areaId)?.label;
  const routeLabel =
    f.routeId === "none"
      ? "No route"
      : routes.find((r) => r.id === f.routeId)?.label;
  const from = total === 0 ? 0 : (page - 1) * CUSTOMER_PAGE_SIZE + 1;
  const to = Math.min(total, page * CUSTOMER_PAGE_SIZE);
  const pills = [
    ...(f.q ? [{ label: `“${f.q}”`, clear: href({ q: "" }) }] : []),
    ...(areaLabel ? [{ label: areaLabel, clear: href({ area: "" }) }] : []),
    ...(routeLabel
      ? [{ label: `Route: ${routeLabel}`, clear: href({ route: "" }) }]
      : []),
    ...(f.status
      ? [
          {
            label: f.status === "inactive" ? "Inactive" : "Active + inactive",
            clear: href({ status: "" }),
          },
        ]
      : []),
  ];
  const chips = [
    {
      key: "all",
      label: "All types",
      href: href({ type: "", owing: false }),
      active: !f.type && !f.owing,
    },
    {
      key: "retail",
      label: CUSTOMER_TYPES.retail,
      href: href({ type: "retail" }),
      active: f.type === "retail",
    },
    {
      key: "wholesale",
      label: CUSTOMER_TYPES.wholesale,
      href: href({ type: "wholesale" }),
      active: f.type === "wholesale",
      count: overview.wholesale,
    },
    ...(money
      ? [
          {
            key: "owing",
            label: "Owing money",
            href: href({ owing: !f.owing, sort: f.owing ? f.sort : "balance" }),
            active: f.owing,
            count: overview.owing,
          },
        ]
      : []),
  ];

  return (
    <Card className="animate-in overflow-hidden">
      <LiveForm
        action="/customers"
        className="cus-toolbar grid gap-3 border-b border-border p-4 sm:p-5"
      >
        {f.type && <input type="hidden" name="type" value={f.type} />}
        {f.owing && <input type="hidden" name="owing" value="1" />}
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle"
              aria-hidden
            />
            <Input
              name="q"
              type="search"
              defaultValue={f.q}
              placeholder="Phone, name, shop, NIC or code…"
              aria-label="Search customers"
              className="pl-11"
              autoComplete="off"
            />
          </div>
          <div className="flex gap-2">
            <Button
              type="submit"
              variant="secondary"
              className="flex-1 sm:flex-none"
            >
              <SlidersHorizontal /> Apply
            </Button>
            {filtered && (
              <Link
                href="/customers"
                className={buttonVariants({ variant: "ghost", size: "icon" })}
                aria-label="Clear filters"
                title="Clear filters"
              >
                <RotateCcw />
              </Link>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Select name="area" defaultValue={f.areaId} aria-label="Area">
            <option value="">All areas</option>
            <option value="none">No area</option>
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </Select>
          <Select name="route" defaultValue={f.routeId} aria-label="Route">
            <option value="">All routes</option>
            <option value="none">No route</option>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </Select>
          <Select name="status" defaultValue={f.status} aria-label="Status">
            <option value="">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">Active + inactive</option>
          </Select>
          <div>
            <Select name="sort" defaultValue={f.sort} aria-label="Sort by">
              {Object.entries(CUSTOMER_SORTS)
                .filter(([k]) => money || k !== "balance")
                .map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
            </Select>
          </div>
        </div>
      </LiveForm>

      <nav
        aria-label="Customer type"
        className="cus-chips flex flex-wrap gap-1.5 border-b border-border bg-[var(--surface-muted-bg)] px-4 py-2.5 sm:px-5"
      >
        {chips.map((c) => (
          <Link
            key={c.key}
            href={c.href}
            aria-current={c.active ? "page" : undefined}
            className="cus-chip"
            data-kind={c.key}
            data-active={c.active ? "" : undefined}
          >
            {c.key === "owing" && (
              <HandCoins className="size-3.5" aria-hidden />
            )}
            {c.label}
            {c.count != null && (
              <span className="cus-chip-count">{c.count}</span>
            )}
          </Link>
        ))}
      </nav>

      {total > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-subtle sm:px-5">
          <span>
            Showing{" "}
            <strong className="font-semibold text-foreground tabular-nums">
              {from}
            </strong>
            –
            <strong className="font-semibold text-foreground tabular-nums">
              {to}
            </strong>{" "}
            of{" "}
            <strong className="font-semibold text-foreground tabular-nums">
              {total}
            </strong>{" "}
            customers
          </span>
          <span className="inline-flex items-center gap-1 text-xs">
            <ArrowDownUp className="size-3.5" aria-hidden />
            {CUSTOMER_SORTS[f.sort]}
          </span>
          {pills.map((p) => (
            <Link
              key={p.label}
              href={p.clear}
              className="cus-filter-pill"
              title="Remove filter"
            >
              {p.label} <X className="size-3" aria-hidden />
              <span className="sr-only">Remove filter</span>
            </Link>
          ))}
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={Store}
          title={filtered ? "No customers match" : "No customers yet"}
          description={
            filtered && f.q
              ? "Not found? Add them as a new customer."
              : filtered
                ? "Try other filters."
                : "Add customers one by one or import them from a spreadsheet."
          }
          action={
            can(user.role, "customers.manage") ? (
              <Link
                href={`/customers/new${/\d{6,}/.test(f.q) ? `?phone=${encodeURIComponent(f.q)}` : ""}`}
                className={buttonVariants({ size: "sm" })}
              >
                <Plus /> New customer
              </Link>
            ) : filtered ? (
              <Link
                href="/customers"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <RotateCcw /> Clear filters
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="pt-3">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Customer</TH>
                <TH>Free Package Status / Order ID</TH>
                <TH>Phone</TH>
                <TH>Area · route</TH>
                <TH>Type</TH>
                <TH className="text-right">Orders</TH>
                <TH>Last order</TH>
                {money && <TH className="text-right">Remaining · paid</TH>}
                {canOrder && (
                  <TH className="w-12">
                    <span className="sr-only">Actions</span>
                  </TH>
                )}
              </TR>
            </THead>
            <TBody>
              {rows.map((r, i) => {
                const name = r.businessName ?? r.name;
                const rec = recency(r.lastOrderAt, now);
                const isNew = now - new Date(r.createdAt).getTime() <= 14 * DAY;
                return (
                  <TR
                    key={r.id}
                    className={cn(
                      "cus-row relative",
                      !r.isActive && "opacity-60",
                    )}
                    style={{ "--i": i } as CSSProperties}
                  >
                    <TD>
                      <div className="flex min-w-52 items-center gap-3">
                        <Avatar name={name} className="cus-avatar" />
                        <div className="grid min-w-0 leading-tight">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/customers/${r.id}`}
                              className="font-semibold after:absolute after:inset-0 hover:text-primary"
                            >
                              {name}
                            </Link>
                            {isNew && <span className="cus-new">New</span>}
                            {!r.isActive && (
                              <Badge variant="muted">Inactive</Badge>
                            )}
                          </span>
                          <span className="truncate text-xs text-subtle">
                            {r.businessName ? `${r.name} · ` : ""}
                            <span className="font-mono">{r.code}</span>
                          </span>
                        </div>
                      </div>
                    </TD>
                    <TD><PackageSummary state={packages[i]}/></TD>
                    <TD className="whitespace-nowrap">
                      <a
                        href={`tel:${r.phone}`}
                        className="cus-phone relative z-10"
                        title={`Call ${name}`}
                      >
                        <Phone className="size-3.5" aria-hidden />
                        {formatPhone(r.phone)}
                      </a>
                    </TD>
                    <TD className="text-sm whitespace-nowrap text-subtle">
                      {r.areaName ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3.5 opacity-60" aria-hidden />
                          {r.areaName}
                        </span>
                      ) : (
                        <span className="text-destructive/80">No area</span>
                      )}
                      {r.routeName && r.routeId && (
                        <Link
                          href={`/routes/${r.routeId}`}
                          className="relative z-10 flex items-center gap-1 text-xs hover:text-primary"
                          title={`Route: ${r.routeCode} ${r.routeName}`}
                        >
                          <RouteIcon className="size-3 opacity-60" aria-hidden />
                          {r.routeCode}
                        </Link>
                      )}
                    </TD>
                    <TD>
                      <span className="cus-type" data-type={r.type}>
                        {r.type === "wholesale" ? (
                          <Store className="size-3.5" aria-hidden />
                        ) : (
                          <ShoppingBag className="size-3.5" aria-hidden />
                        )}
                        {CUSTOMER_TYPES[r.type]}
                      </span>
                    </TD>
                    <TD className="text-right font-semibold tabular-nums">
                      {r.orderCount || (
                        <span className="font-normal text-subtle">0</span>
                      )}
                    </TD>
                    <TD className="text-xs whitespace-nowrap">
                      <span
                        className="cus-recency"
                        data-recency={rec}
                        title={RECENCY_LABEL[rec]}
                      >
                        <span className="cus-recency-dot" aria-hidden />
                        {r.lastOrderAt
                          ? formatRelative(r.lastOrderAt, now)
                          : "Never"}
                        <span className="sr-only"> ({RECENCY_LABEL[rec]})</span>
                      </span>
                    </TD>
                    {money && (
                      <TD className="text-right">
                        <div className="grid justify-items-end gap-0.5">
                          <BalanceCell
                            balance={r.balance}
                            creditLimit={r.creditLimit}
                          />
                          {r.billed > 0 && (
                            <span className="text-[11px] whitespace-nowrap text-subtle tabular-nums" title="Billed to date · paid to date">
                              billed {formatMoney(r.billed)} · paid {formatMoney(r.paid)}
                            </span>
                          )}
                        </div>
                      </TD>
                    )}
                    {canOrder && (
                      <TD className="text-right">
                        {r.isActive && (
                          <Link
                            href={`/orders/new?customer=${r.id}`}
                            className={cn(
                              buttonVariants({
                                variant: "ghost",
                                size: "icon-sm",
                              }),
                              "cus-action relative z-10",
                            )}
                            title={`New order for ${name}`}
                            aria-label={`New order for ${name}`}
                          >
                            <ClipboardPlus />
                          </Link>
                        )}
                      </TD>
                    )}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </div>
      )}
      {total > 0 && (
        <Pagination
          page={page}
          pageSize={CUSTOMER_PAGE_SIZE}
          total={total}
          hrefFor={(p) => href({ page: p })}
        />
      )}
    </Card>
  );
}
