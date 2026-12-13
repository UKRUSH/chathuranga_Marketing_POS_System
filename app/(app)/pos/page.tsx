import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Boxes, Receipt } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { posProducts, posVehicle } from "@/lib/data/pos";
import { firstParam } from "@/lib/data/search";
import { returnBlockers } from "@/lib/data/vehicle-stock";
import { getPosSettings } from "@/lib/settings";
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
  const [products, settings, blockers] = await Promise.all([posProducts(current.vehicleId), getPosSettings(), returnBlockers(current.vehicleId)]);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid leading-tight">
          <h1 className="text-xl font-bold tracking-tight">Field POS</h1>
          <p className="text-sm text-subtle">
            {current.teamName} · <span className="font-mono">{current.registrationNo}</span> · {user.fullName}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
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
      </div>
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
