import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { ArrowLeft, ClipboardList, Truck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam, teamOptions } from "@/lib/data/delivery";
import { firstParam } from "@/lib/data/search";
import { loadingPlan } from "@/lib/data/vehicle-stock";
import { VEHICLE_STATUS } from "@/lib/delivery-labels";
import { formatDate, todayIso } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { requestLoading } from "../actions";
import { LoadingForm } from "./loading-form";

export const metadata: Metadata = { title: "Request loading" };

type Props = PageProps<"/transfers/new">;

export default function NewLoadingPage({ searchParams }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6">
      <Link href="/transfers" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Loading
      </Link>
      <PageHeader title="Request loading" description="The goods for the team's assigned orders are added automatically. Add any extra stock to sell, then send it to Inventory." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewLoading searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewLoading({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireUser();
  if (!can(user.role, "transfers.request")) return <AccessDenied />;
  const sp = await searchParams;
  const today = todayIso();
  const requested = firstParam(sp.date);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(requested) && requested >= today ? requested : today;
  const anyTeam = can(user.role, "transfers.approve");

  let teamId: string | null = null;
  let teams: Awaited<ReturnType<typeof teamOptions>> = [];
  if (anyTeam) {
    teams = (await teamOptions()).filter((t) => t.registrationNo);
    const wanted = firstParam(sp.team);
    teamId = teams.find((t) => t.id === wanted)?.id ?? teams[0]?.id ?? null;
  } else {
    const mine = await getMyTeam(user);
    teamId = mine?.isActive ? mine.teamId : null;
  }
  if (!teamId) {
    return <Alert variant="warning" title={anyTeam ? "No team with a vehicle" : "You're not in an active delivery team"}>{anyTeam ? "Give a team a vehicle under Teams & Vehicles first." : "Ask the office to add you to a team."}</Alert>;
  }

  const plan = await loadingPlan(teamId, date);
  if (!plan) return <AccessDenied />;
  if (!plan.vehicle) return <Alert variant="warning" title={`${plan.team.name} has no vehicle`}>Ask the office to give the team a vehicle first.</Alert>;

  return (
    <>
      <Card className="animate-in">
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Truck className="size-5" aria-hidden />
            </span>
            <div className="grid leading-tight">
              <span className="font-semibold">{plan.team.name}</span>
              <span className="flex items-center gap-2 text-sm text-subtle">
                <span className="font-mono">{plan.vehicle.registrationNo}</span> · {VEHICLE_STATUS[plan.vehicle.status].label}
              </span>
            </div>
          </div>
          <Form action="/transfers/new" className="flex flex-wrap items-end gap-2">
            {anyTeam && (
              <div className="grid gap-1.5">
                <Label htmlFor="lteam" className="text-xs">
                  Team
                </Label>
                <Select id="lteam" name="team" defaultValue={teamId} className="min-w-44">
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="ldate" className="text-xs">
                Stock for
              </Label>
              <Input id="ldate" name="date" type="date" min={today} defaultValue={date} />
            </div>
            <Button type="submit" variant="secondary">
              Show
            </Button>
          </Form>
        </CardContent>
      </Card>

      {plan.vehicle.status === "maintenance" && <Alert variant="warning">{plan.vehicle.registrationNo} is in maintenance — Inventory can&apos;t load it until it&apos;s available.</Alert>}

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-4 sm:pb-4">
          <CardTitle className="flex items-center gap-2">
            <ClipboardList className="size-4 text-primary" aria-hidden /> For orders
          </CardTitle>
          <CardDescription>
            {plan.deliveries.length
              ? `${plan.deliveries.length} assigned order${plan.deliveries.length === 1 ? "" : "s"} due by ${formatDate(date)}: ${plan.deliveries.map((d) => d.orderNumber).join(", ")}`
              : `No assigned orders waiting to be loaded for ${formatDate(date)}.`}
          </CardDescription>
        </CardHeader>
        {plan.products.length > 0 && (
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Product</TH>
                <TH className="text-right">Quantity</TH>
              </TR>
            </THead>
            <TBody>
              {plan.products.map((p) => (
                <TR key={p.productId}>
                  <TD>
                    <div className="grid leading-tight">
                      <span className="font-semibold">{p.name}</span>
                      <span className="font-mono text-xs text-subtle">{p.sku}</span>
                    </div>
                  </TD>
                  <TD className="text-right font-semibold tabular-nums">{formatQty(p.quantity, p.unit)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <LoadingForm action={requestLoading.bind(null, teamId)} loadDate={date} hasOrders={plan.deliveries.length > 0} />
    </>
  );
}
