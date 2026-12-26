"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { LoaderCircle, Truck, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Label, Select } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { FAILURE_REASONS } from "@/lib/delivery-labels";
import type { OrderStatus } from "@/lib/db/schema";
import { formatDate, formatMoney } from "@/lib/format";
import { ORDER_STATUS } from "@/lib/order-labels";
import { formatPhone } from "@/lib/phone";
import { assignOrders } from "../actions";
import { teamLabel, type TeamChoice } from "../assign-dialog";

export type BoardOrder = {
  id: string;
  number: string;
  status: OrderStatus;
  deliveryDate: string;
  total: number;
  deliveryAddress: string;
  areaId: string | null;
  areaName: string | null;
  customerName: string;
  businessName: string | null;
  phone: string;
  items: number;
  lastFailure: string | null;
  /** Lines still waiting for stock — such an order can't be assigned yet. */
  shortLines: number;
};

export function AssignBoard({ orders, teams, date }: { orders: BoardOrder[]; teams: TeamChoice[]; date: string }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [teamId, setTeamId] = useState("");
  const [pending, start] = useTransition();
  const team = teams.find((t) => t.id === teamId);
  const suggestions = useMemo(() => {
    const map = new Map<string, TeamChoice[]>();
    for (const o of orders) map.set(o.id, o.areaId ? teams.filter((t) => t.areaIds.includes(o.areaId!)) : []);
    return map;
  }, [orders, teams]);

  // Orders still waiting for stock are listed but can't be picked.
  const ready = orders.filter((o) => o.shortLines === 0);
  const allChecked = ready.length > 0 && selected.size === ready.length;
  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectedValue = orders.filter((o) => selected.has(o.id)).reduce((s, o) => s + o.total, 0);

  function pickTeamAreas() {
    if (!team) return;
    setSelected(new Set(ready.filter((o) => o.areaId && team.areaIds.includes(o.areaId)).map((o) => o.id)));
  }

  function submit() {
    start(async () => {
      const result = await assignOrders([...selected], teamId, date);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setSelected(new Set());
    });
  }

  if (orders.length === 0) {
    return (
      <Card className="animate-in">
        <EmptyState icon={Truck} title="Every order is with a team" description={`No confirmed orders are waiting for delivery on or before ${formatDate(date)}.`} />
      </Card>
    );
  }

  return (
    <Card className="animate-in overflow-hidden">
      {teams.length === 0 && (
        <p className="border-b border-border px-5 py-3 text-sm text-subtle">
          No active teams yet —{" "}
          <Link href="/vehicles/new" className="font-semibold text-primary hover:underline">
            create one
          </Link>
          .
        </p>
      )}
      <Table>
        <THead>
          <TR className="hover:bg-transparent">
            <TH className="w-10">
              <input
                type="checkbox"
                aria-label="Select all orders"
                checked={allChecked}
                onChange={() => setSelected(allChecked ? new Set() : new Set(ready.map((o) => o.id)))}
                className="size-4 accent-[var(--primary)]"
              />
            </TH>
            <TH>Order</TH>
            <TH>Customer</TH>
            <TH>Area</TH>
            <TH>Due</TH>
            <TH className="text-right">Total</TH>
            <TH>Suggested team</TH>
          </TR>
        </THead>
        <TBody>
          {orders.map((o) => {
            const suggested = suggestions.get(o.id) ?? [];
            return (
              <TR key={o.id} className={selected.has(o.id) ? "bg-primary/6" : o.shortLines ? "opacity-70" : undefined}>
                <TD>
                  <input
                    type="checkbox"
                    aria-label={`Select ${o.number}`}
                    checked={selected.has(o.id)}
                    onChange={() => toggle(o.id)}
                    disabled={o.shortLines > 0}
                    title={o.shortLines ? "Waiting for stock — can be assigned once the warehouse has filled it" : undefined}
                    className="size-4 accent-[var(--primary)] disabled:cursor-not-allowed"
                  />
                </TD>
                <TD>
                  <div className="grid justify-items-start gap-0.5 leading-tight">
                    <Link href={`/orders/${o.id}`} className="font-mono text-sm font-semibold whitespace-nowrap hover:text-primary">
                      {o.number}
                    </Link>
                    {o.shortLines > 0 && (
                      <Badge variant="warning" title="Not enough stock yet — filled automatically when stock arrives">
                        Waiting for stock · {o.shortLines} item{o.shortLines === 1 ? "" : "s"}
                      </Badge>
                    )}
                    {o.status === "failed" && (
                      <Badge variant={ORDER_STATUS.failed.variant} title={o.lastFailure ? FAILURE_REASONS[o.lastFailure] : undefined}>
                        Retry{o.lastFailure ? ` · ${FAILURE_REASONS[o.lastFailure] ?? o.lastFailure}` : ""}
                      </Badge>
                    )}
                  </div>
                </TD>
                <TD>
                  <div className="grid max-w-64 leading-tight">
                    <span className="truncate font-medium">{o.businessName ?? o.customerName}</span>
                    <span className="truncate text-xs text-subtle">
                      <span className="font-mono">{formatPhone(o.phone)}</span> · {o.deliveryAddress}
                    </span>
                  </div>
                </TD>
                <TD className="text-sm">{o.areaName ?? <span className="text-subtle">—</span>}</TD>
                <TD className="text-sm whitespace-nowrap">
                  {o.deliveryDate < date ? <span className="font-semibold text-destructive">{formatDate(o.deliveryDate)}</span> : formatDate(o.deliveryDate)}
                </TD>
                <TD className="text-right font-semibold whitespace-nowrap tabular-nums">{formatMoney(o.total)}</TD>
                <TD className="text-sm">
                  {suggested.length ? (
                    <div className="flex flex-wrap gap-1">
                      {suggested.map((t) => (
                        <button key={t.id} type="button" onClick={() => setTeamId(t.id)} className="rounded-md" title={`Choose ${t.name}`}>
                          <Badge variant={t.id === teamId ? "solid" : "default"}>{t.name}</Badge>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="text-subtle">—</span>
                  )}
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
      <div className="sticky bottom-0 z-10 grid gap-3 border-t border-border bg-surface/95 p-4 backdrop-blur sm:p-5 lg:grid-cols-[1fr_auto] lg:items-end">
        <div className="grid gap-1.5">
          <Label htmlFor="board-team" className="text-xs">
            Give the selected orders to
          </Label>
          <div className="flex flex-wrap gap-2">
            <Select id="board-team" value={teamId} onChange={(e) => setTeamId(e.target.value)} className="min-w-64">
              <option value="">— Choose a team —</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {teamLabel(t)}
                </option>
              ))}
            </Select>
            <Button variant="outline" onClick={pickTeamAreas} disabled={!team || !team.areaIds.length} title="Select the orders in this team's areas">
              <Wand2 /> Select its areas
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-subtle">
            <strong className="text-foreground">{selected.size}</strong> selected · {formatMoney(selectedValue)}
          </p>
          <Button onClick={submit} disabled={pending || !teamId || selected.size === 0}>
            {pending ? <LoaderCircle className="animate-spin" /> : <Truck />} Assign {selected.size || ""} for {formatDate(date)}
          </Button>
        </div>
      </div>
    </Card>
  );
}
