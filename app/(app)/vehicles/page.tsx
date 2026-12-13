import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Plus, RotateCcw, Search, Truck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { listVehicles } from "@/lib/data/delivery";
import { firstParam } from "@/lib/data/search";
import { VEHICLE_STATUS, VEHICLE_TYPES } from "@/lib/delivery-labels";
import { todayIso } from "@/lib/format";
import { ExpiryDate } from "./expiry-badge";

export const metadata: Metadata = { title: "Vehicles" };

type Props = PageProps<"/vehicles">;

export default function VehiclesPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Vehicles"
        description="Lorries, vans and bikes used for deliveries — status, documents and which team drives them."
        actions={
          <Suspense fallback={<Skeleton className="h-10 w-36 rounded-lg" />}>
            <NewButton />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <VehicleTable searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewButton() {
  const { allowed } = await authorize("delivery.manage");
  if (!allowed) return null;
  return (
    <Link href="/vehicles/new" className={buttonVariants()}>
      <Plus /> New vehicle
    </Link>
  );
}

async function VehicleTable({ searchParams }: Pick<Props, "searchParams">) {
  const { user, allowed } = await authorize("delivery.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const f = { q: firstParam(sp.q), status: firstParam(sp.status) };
  const rows = await listVehicles(f);
  const today = todayIso();
  const filtered = Boolean(f.q || f.status);

  return (
    <Card className="animate-in overflow-hidden">
      <Form action="/vehicles" className="grid gap-3 border-b border-border p-4 sm:grid-cols-[1fr_12rem_auto] sm:p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input name="q" type="search" defaultValue={f.q} placeholder="Number plate or model…" aria-label="Search vehicles" className="pl-11" />
        </div>
        <Select name="status" defaultValue={f.status} aria-label="Status">
          <option value="">All active</option>
          {Object.entries(VEHICLE_STATUS).map(([value, s]) => (
            <option key={value} value={value}>
              {s.label}
            </option>
          ))}
          <option value="inactive">Deactivated</option>
          <option value="all">Everything</option>
        </Select>
        <div className="flex gap-2">
          <Button type="submit" variant="secondary" className="flex-1 sm:flex-none">
            Filter
          </Button>
          {filtered && (
            <Link href="/vehicles" className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Clear filters" title="Clear filters">
              <RotateCcw />
            </Link>
          )}
        </div>
      </Form>
      {rows.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={filtered ? "No vehicles match" : "No vehicles yet"}
          description={filtered ? undefined : "Add the vehicles your delivery teams use."}
          action={
            !filtered && can(user.role, "delivery.manage") ? (
              <Link href="/vehicles/new" className={buttonVariants()}>
                <Plus /> New vehicle
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Vehicle</TH>
              <TH>Team</TH>
              <TH className="text-right">Capacity</TH>
              <TH>Status</TH>
              <TH>Insurance</TH>
              <TH>Revenue licence</TH>
              <TH className="text-right">Open deliveries</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map(({ vehicle: v, teamId, teamName, activeDeliveries }) => (
              <TR key={v.id} className="relative">
                <TD>
                  <div className="grid leading-tight">
                    <Link href={`/vehicles/${v.id}`} className="font-mono font-bold whitespace-nowrap after:absolute after:inset-0 hover:text-primary">
                      {v.registrationNo}
                    </Link>
                    <span className="text-xs text-subtle">
                      {VEHICLE_TYPES[v.type] ?? v.type}
                      {v.makeModel ? ` · ${v.makeModel}` : ""}
                    </span>
                  </div>
                </TD>
                <TD className="text-sm">{teamId ? teamName : <span className="text-subtle">Not assigned</span>}</TD>
                <TD className="text-right text-sm whitespace-nowrap tabular-nums">{v.capacityKg ? `${v.capacityKg.toLocaleString("en")} kg` : "—"}</TD>
                <TD>
                  {v.isActive ? <Badge variant={VEHICLE_STATUS[v.status].variant}>{VEHICLE_STATUS[v.status].label}</Badge> : <Badge variant="muted">Deactivated</Badge>}
                </TD>
                <TD className="text-sm">
                  <ExpiryDate date={v.insuranceExpiry} today={today} />
                </TD>
                <TD className="text-sm">
                  <ExpiryDate date={v.licenceExpiry} today={today} />
                </TD>
                <TD className="text-right tabular-nums">{activeDeliveries || <span className="text-subtle">—</span>}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
