"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, RotateCcw, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { CREW_ROLES, TEAM_ROLES } from "@/lib/delivery-labels";
import type { TeamMemberRole } from "@/lib/db/schema";
import { formatPhone } from "@/lib/phone";
import { addDayCrewMember, removeDayCrewMember, restoreRegularCrew } from "../day-crew-actions";

export type DayCandidate = { id: string; fullName: string; code: string; role: TeamMemberRole; busyOn: string | null; regularOn: string | null };
type Member = { employeeId: string; fullName: string; phone: string | null; role: TeamMemberRole };

/** The crew for one vehicle on one day: starts from the regular crew; changes apply to that day only. */
export function DayCrewEditor({ vehicleId, plate, date, custom, members, candidates, editable }: {
  vehicleId: string; plate: string; date: string; custom: boolean; members: Member[]; candidates: DayCandidate[]; editable: boolean;
}) {
  const [busy, start] = useTransition();
  const run = (work: () => Promise<{ status: string; message?: string }>) =>
    start(async () => {
      const result = await work();
      if (result.status === "error") toast.error(result.message ?? "Could not save.");
      else toast.success(result.message ?? "Saved.");
    });
  const roles = !editable && members.some((m) => m.role === "sales_rep") ? [...CREW_ROLES, "sales_rep" as const] : CREW_ROLES;
  const leader = members.find((m) => m.role === "leader");
  return (
    <div className="grid gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={custom ? "warning" : "muted"}>{custom ? "Crew set for this day" : "Regular crew"}</Badge>
        {busy && <LoaderCircle className="size-4 animate-spin text-subtle" aria-hidden />}
        {editable && custom && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm(`Use ${plate}'s regular crew on this day again?`)) run(() => restoreRegularCrew(vehicleId, date)); }}>
            <RotateCcw /> Use regular crew
          </Button>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {roles.map((role) => {
          const inRole = members.filter((m) => m.role === role);
          const pool = candidates.filter((c) => c.role === role && !members.some((m) => m.employeeId === c.id));
          return (
            <section key={role} className="grid content-start gap-1.5 rounded-lg border border-border p-2.5" aria-label={TEAM_ROLES[role]}>
              <h4 className="text-xs font-semibold tracking-wide text-subtle uppercase">{TEAM_ROLES[role]}</h4>
              {inRole.map((m) => (
                <div key={m.employeeId} className="flex items-center justify-between gap-2">
                  <span><strong>{m.fullName}</strong>{m.phone && <span className="text-xs text-subtle"> · {formatPhone(m.phone)}</span>}</span>
                  {editable && (
                    <Button size="icon-sm" variant="ghost" className="text-destructive" disabled={busy} aria-label={`Remove ${m.fullName} for this day`}
                      onClick={() => run(() => removeDayCrewMember(vehicleId, date, m.employeeId))}>
                      <UserMinus />
                    </Button>
                  )}
                </div>
              ))}
              {!inRole.length && <span className="text-xs text-subtle">Nobody</span>}
              {editable && !(role === "leader" && leader) && <AddRow role={role} pool={pool} busy={busy} onAdd={(id) => run(() => addDayCrewMember(vehicleId, date, id, role))} />}
            </section>
          );
        })}
      </div>
      {editable && <p className="text-xs text-subtle">Changes apply to {plate} on this day only — its regular crew stays as it is. On this day these people work as {plate}&apos;s team (run, deliveries, payments).</p>}
    </div>
  );
}

function AddRow({ role, pool, busy, onAdd }: { role: TeamMemberRole; pool: DayCandidate[]; busy: boolean; onAdd: (id: string) => void }) {
  const [id, setId] = useState("");
  const label = TEAM_ROLES[role].toLowerCase();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
      <Select value={id} onChange={(e) => setId(e.target.value)} className="h-8 text-xs" aria-label={`Add ${label} for this day`} disabled={busy || !pool.length}>
        <option value="">{pool.length ? `Add ${label}…` : `No other ${label}s`}</option>
        {pool.map((c) => <option key={c.id} value={c.id} disabled={!!c.busyOn}>{c.fullName} · {c.code}{c.busyOn ? ` — on ${c.busyOn} that day` : c.regularOn ? ` — regular on ${c.regularOn}` : ""}</option>)}
      </Select>
      <Button size="sm" className="h-8" disabled={busy || !id} onClick={() => { onAdd(id); setId(""); }}><UserPlus /></Button>
    </div>
  );
}
