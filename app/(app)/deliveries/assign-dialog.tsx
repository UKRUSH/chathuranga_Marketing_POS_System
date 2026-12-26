"use client";

import { useState, useTransition, type ReactNode } from "react";
import { LoaderCircle, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { VEHICLE_STATUS } from "@/lib/delivery-labels";
import type { VehicleStatus } from "@/lib/db/schema";
import { assignOrders } from "./actions";

export type TeamChoice = {
  id: string;
  name: string;
  leaderName: string | null;
  registrationNo: string | null;
  vehicleStatus: VehicleStatus | null;
  areaIds: string[];
};

export function teamLabel(t: TeamChoice, areaId?: string | null) {
  const covers = areaId && t.areaIds.includes(areaId) ? " ★ covers this area" : "";
  const vehicle = t.registrationNo ? ` · ${t.registrationNo}${t.vehicleStatus && t.vehicleStatus !== "available" ? ` (${VEHICLE_STATUS[t.vehicleStatus].label.toLowerCase()})` : ""}` : " · no vehicle";
  return `${t.name}${vehicle}${covers}`;
}

/** Assign one order to a team (or move it to another team) from the order or delivery page. */
export function AssignDialogButton({
  orderId,
  orderNumber,
  areaId,
  teams,
  currentTeamId,
  defaultDate,
  minDate,
  label,
  variant = "primary",
  icon = <Truck />,
}: {
  orderId: string;
  orderNumber: string;
  areaId: string | null;
  teams: TeamChoice[];
  currentTeamId?: string | null;
  defaultDate: string;
  minDate: string;
  label: string;
  variant?: ButtonVariant;
  icon?: ReactNode;
}) {
  const suggested = teams.find((t) => t.id !== currentTeamId && areaId && t.areaIds.includes(areaId));
  const [open, setOpen] = useState(false);
  const [teamId, setTeamId] = useState(suggested?.id ?? "");
  const [date, setDate] = useState(defaultDate < minDate ? minDate : defaultDate);
  const [pending, start] = useTransition();
  const sorted = [...teams].sort((a, b) => Number(!!areaId && b.areaIds.includes(areaId)) - Number(!!areaId && a.areaIds.includes(areaId)) || a.name.localeCompare(b.name));

  function submit() {
    start(async () => {
      const result = await assignOrders([orderId], teamId, date);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setOpen(false);
    });
  }

  return (
    <>
      <Button variant={variant} size="sm" onClick={() => setOpen(true)}>
        {icon} {label}
      </Button>
      <Dialog open={open} onClose={() => !pending && setOpen(false)} title={`${label} — ${orderNumber}`} description="The stock stays reserved for this order.">
        <div className="grid gap-4">
          <Field id="assign-team" label="Team" required hint={teams.length ? "★ = covers the order's area" : "Add a vehicle and its crew under Vehicles first."}>
            <Select id="assign-team" value={teamId} onChange={(e) => setTeamId(e.target.value)} autoFocus>
              <option value="">— Choose a team —</option>
              {sorted.map((t) => (
                <option key={t.id} value={t.id} disabled={t.id === currentTeamId}>
                  {teamLabel(t, areaId)}
                  {t.id === currentTeamId ? " (current)" : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="assign-date" label="Delivery date" required>
            <Input id="assign-date" type="date" value={date} min={minDate} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={pending || !teamId || !date}>
              {pending && <LoaderCircle className="animate-spin" />} {label}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
