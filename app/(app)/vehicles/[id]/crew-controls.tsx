"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { TEAM_ROLES } from "@/lib/delivery-labels";
import type { TeamMemberRole } from "@/lib/db/schema";
import { addCrewMember } from "../actions";

export type CrewCandidate = { id: string; fullName: string; code: string; designation: string | null; plate: string | null; teamName: string | null };

/**
 * Add a person to one role of the crew. Only employees whose designation is that role are offered;
 * people already on a vehicle are listed but can't be picked.
 */
export function AddCrewMember({ vehicleId, role, candidates }: { vehicleId: string; role: TeamMemberRole; candidates: CrewCandidate[] }) {
  const [employeeId, setEmployeeId] = useState("");
  const [pending, start] = useTransition();
  const label = TEAM_ROLES[role];
  function add() {
    if (!employeeId) return;
    start(async () => {
      const result = await addCrewMember(vehicleId, employeeId, role);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setEmployeeId("");
    });
  }
  const free = candidates.filter((c) => !c.teamName).length;
  return (
    <div className="grid gap-1">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label={`${label} to add`} disabled={pending || candidates.length === 0} className="h-9 text-sm">
          <option value="">{candidates.length === 0 ? `No ${label.toLowerCase()}s in Employees` : free === 0 ? `All ${label.toLowerCase()}s are on a vehicle` : `— Add a ${label.toLowerCase()} —`}</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id} disabled={!!c.teamName}>
              {c.fullName} · {c.code}
              {c.teamName ? ` — on ${c.plate ?? c.teamName}` : ""}
            </option>
          ))}
        </Select>
        <Button size="sm" className="h-9" onClick={add} disabled={pending || !employeeId}>
          {pending ? <LoaderCircle className="animate-spin" /> : <UserPlus />} Add
        </Button>
      </div>
    </div>
  );
}
