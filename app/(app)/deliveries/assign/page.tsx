import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import { AccessDenied } from "@/components/access-denied";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { TableSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { areaOptions } from "@/lib/data/customers";
import { assignableOrders, teamOptions } from "@/lib/data/delivery";
import { firstParam } from "@/lib/data/search";
import { todayIso } from "@/lib/format";
import { AssignBoard } from "./assign-board";

export const metadata: Metadata = { title: "Assign orders" };

type Props = PageProps<"/deliveries/assign">;

export default function AssignPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Assign orders to teams"
        description="Plan a day's runs: pick the orders (overdue and failed ones included) and give them to a team. Teams covering an order's area are suggested."
      />
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <Board searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Board({ searchParams }: Pick<Props, "searchParams">) {
  const { allowed } = await authorize("delivery.manage");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const today = todayIso();
  const requested = firstParam(sp.date);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(requested) && requested >= today ? requested : today;
  const areaId = firstParam(sp.area);
  const [orders, teams, areas] = await Promise.all([assignableOrders({ date, areaId }), teamOptions(), areaOptions()]);

  return (
    <>
      <Card className="animate-in">
        <Form action="/deliveries/assign" className="grid gap-3 p-4 sm:grid-cols-[12rem_14rem_auto] sm:items-end sm:p-5">
          <div className="grid gap-1.5">
            <Label htmlFor="adate" className="text-xs">
              Delivery run on
            </Label>
            <Input id="adate" name="date" type="date" min={today} defaultValue={date} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="aarea" className="text-xs">
              Area
            </Label>
            <Select id="aarea" name="area" defaultValue={areaId}>
              <option value="">All areas</option>
              <option value="none">No area</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          </div>
          <Button type="submit" variant="secondary">
            Show orders
          </Button>
        </Form>
      </Card>
      <AssignBoard key={`${date}|${areaId}`} orders={orders} teams={teams} date={date} />
    </>
  );
}
