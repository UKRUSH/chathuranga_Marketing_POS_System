import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { ArrowLeft, PackageOpen } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam } from "@/lib/data/delivery";
import { firstParam } from "@/lib/data/search";
import { returnBlockers, teamVehicles, vehicleStockRows } from "@/lib/data/vehicle-stock";
import { DeclareForm } from "./declare-form";

export const metadata: Metadata = { title: "Return stock" };

type Props = PageProps<"/returns/new">;

export default function NewReturnPage({ searchParams }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/returns" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Returns
      </Link>
      <PageHeader title="End-of-day return" description="Everything left on the vehicle goes back to the warehouse. Inventory will count it." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewReturn searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewReturn({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  const anyVehicle = can(user.role, "returns.manage");
  if (!anyVehicle && !can(user.role, "transfers.request")) return <AccessDenied />;
  const sp = await searchParams;

  let choices: { vehicleId: string; label: string }[] = [];
  let vehicleId: string | null = null;
  if (anyVehicle) {
    choices = (await teamVehicles()).map((r) => ({ vehicleId: r.vehicleId, label: `${r.teamName} · ${r.registrationNo}` }));
    const wanted = firstParam(sp.vehicle);
    vehicleId = choices.find((c) => c.vehicleId === wanted)?.vehicleId ?? choices[0]?.vehicleId ?? null;
  } else {
    const mine = await getMyTeam(user);
    if (mine?.isActive) vehicleId = (await teamVehicles()).find((x) => x.teamId === mine.teamId)?.vehicleId ?? null;
  }
  if (!vehicleId) return <Alert variant="warning" title="No vehicle">{anyVehicle ? "No team has a vehicle yet." : "Your team has no vehicle."}</Alert>;

  const [stock, blockers] = await Promise.all([vehicleStockRows(vehicleId), returnBlockers(vehicleId)]);
  const open = blockers.openReturn;
  const out = blockers.deliveriesOut > 0;

  return (
    <>
      {anyVehicle && choices.length > 1 && (
        <Card className="animate-in">
          <CardContent>
            <Form action="/returns/new" className="flex flex-wrap items-end gap-2">
              <div className="grid flex-1 gap-1.5">
                <Label htmlFor="rvehicle" className="text-xs">
                  Vehicle
                </Label>
                <Select id="rvehicle" name="vehicle" defaultValue={vehicleId}>
                  {choices.map((c) => (
                    <option key={c.vehicleId} value={c.vehicleId}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" variant="secondary">
                Show
              </Button>
            </Form>
          </CardContent>
        </Card>
      )}
      {open ? (
        <Alert variant="info" title={`A return is already waiting to be checked`}>
          <Link href={`/returns/${open.id}`} className="font-semibold text-primary hover:underline">
            Open {open.number}
          </Link>
        </Alert>
      ) : out ? (
        <Alert variant="warning" title="Deliveries still out">
          Record every delivery (delivered or not delivered) before returning the stock.
        </Alert>
      ) : stock.length === 0 ? (
        <Card className="animate-in">
          <EmptyState icon={PackageOpen} title="The vehicle is empty" description="There's nothing on it to return." />
        </Card>
      ) : (
        <DeclareForm
          vehicleId={vehicleId}
          lines={stock.map((s) => ({ productId: s.productId, name: s.name, sku: s.sku, unit: s.unit, onHand: s.onHand, reserved: s.reserved }))}
        />
      )}
    </>
  );
}
