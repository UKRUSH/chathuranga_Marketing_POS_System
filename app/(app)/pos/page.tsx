import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Boxes, Receipt, Truck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { posProducts, posVehicle, vehicleDaySales } from "@/lib/data/pos";
import { firstParam } from "@/lib/data/search";
import { returnBlockers } from "@/lib/data/vehicle-stock";
import { formatMoney, todayIso } from "@/lib/format";
import { getPosSettings } from "@/lib/settings";
import { teamHue } from "../deliveries/delivery-table";
import { PosTerminal } from "./pos-terminal";

export const metadata: Metadata = { title: "Field POS" };

export default function PosPage({ searchParams }: PageProps<"/pos">) {
  return (
    <Suspense
      fallback={
        <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
          <Skeleton className="h-96 rounded-xl" />
          <Skeleton className="hidden h-96 rounded-xl lg:block" />
        </div>
      }
    >
      <Pos searchParams={searchParams} />
    </Suspense>
  );
}

async function Pos({ searchParams }: Pick<PageProps<"/pos">, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "pos.use")) return <AccessDenied />;
  const sp = await searchParams;
  const { current, choices, reason } = await posVehicle(user, firstParam(sp.vehicle));
  if (!current) return <Alert variant="warning" title="No vehicle to sell from">{reason}</Alert>;
  const [products, settings, blockers, day] = await Promise.all([
    posProducts(current.vehicleId),
    getPosSettings(),
    returnBlockers(current.vehicleId),
    vehicleDaySales(current.vehicleId, todayIso()),
  ]);

  const stats = [
    { label: "Sales today", value: String(day.count) },
    { label: "Takings today", value: formatMoney(day.value) },
    { label: "Cash", value: formatMoney(day.cash) },
    { label: "On the vehicle", value: `${products.length} product${products.length === 1 ? "" : "s"}` },
  ];

  return (
    <div className="grid gap-4">
      <header className="pos-head surface grid gap-4 rounded-xl p-4 sm:grid-cols-[1fr_auto] sm:items-center" style={{ "--team-hue": teamHue(current.teamName) } as CSSProperties}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="pos-head-badge flex size-11 shrink-0 items-center justify-center rounded-xl" aria-hidden>
            <Truck className="size-5" />
          </span>
          <div className="grid min-w-0 gap-1 leading-tight">
            <h1 className="text-xl font-bold tracking-tight">Field POS</h1>
            <span className="flex flex-wrap items-center gap-2 text-sm text-subtle">
              <span className="truncate font-medium text-foreground">{current.teamName}</span>
              <span className="team-plate">{current.registrationNo}</span>
              <span className="inline-flex items-center gap-1.5">
                <Avatar name={user.fullName} className="size-5 text-[9px]" />
                {user.fullName}
              </span>
            </span>
          </div>
        </div>
        <dl className="pos-stats order-last grid grid-cols-2 gap-2 sm:col-span-2 md:grid-cols-4">
          {stats.map((st) => (
            <div key={st.label} className="pos-stat rounded-lg px-3 py-2">
              <dt className="text-[11px] font-semibold text-subtle">{st.label}</dt>
              <dd className="truncate text-sm font-bold tabular-nums">{st.value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-2 sm:justify-end">
          {choices.length > 1 && (
            <Form action="/pos" className="flex gap-2">
              <Select name="vehicle" defaultValue={current.vehicleId} aria-label="Vehicle" className="h-9 min-w-44">
                {choices.map((c) => (
                  <option key={c.vehicleId} value={c.vehicleId}>
                    {c.teamName} · {c.registrationNo}
                  </option>
                ))}
              </Select>
              <Button type="submit" variant="secondary" size="sm" className="h-9">
                Switch
              </Button>
            </Form>
          )}
          <Link href={`/vehicles/${current.vehicleId}/stock`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Boxes /> Stock
          </Link>
          <Link href="/sales" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Receipt /> Sales
          </Link>
        </div>
      </header>
      {blockers.openReturn ? (
        <Alert variant="warning" title="Selling is closed for today">
          The end-of-day return {blockers.openReturn.number} is being checked.
        </Alert>
      ) : (
        <PosTerminal
          key={current.vehicleId}
          vehicleId={current.vehicleId}
          products={products}
          limitPercent={settings.repDiscountLimitPercent}
          canAuthorize={can(user.role, "discounts.authorize")}
          canCustomers={can(user.role, "customers.view")}
        />
      )}
    </div>
  );
}
