"use client";

import { useState, useTransition } from "react";
import { LoaderCircle, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { TEAM_ROLES } from "@/lib/delivery-labels";
import type { TeamMemberRole } from "@/lib/db/schema";
import { addCrewMember, setCrewRole } from "../actions";

const ROLES = Object.entries(TEAM_ROLES) as [TeamMemberRole, string][];

export type CrewCandidate = { id: string; fullName: string; code: string; designation: string | null; plate: string | null; teamName: string | null };

/** Add a person to the crew: people already on a vehicle are listed but can't be picked. */
export function AddCrewMember({ vehicleId, candidates, hasLeader }: { vehicleId: string; candidates: CrewCandidate[]; hasLeader: boolean }) {
  const [employeeId, setEmployeeId] = useState("");
  const [role, setRole] = useState<TeamMemberRole>(hasLeader ? "sales_rep" : "leader");
  const [pending, start] = useTransition();
  function add() {
    start(async () => {
      const result = await addCrewMember(vehicleId, employeeId, role);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setEmployeeId("");
      setRole("sales_rep");
    });
  }
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_auto]">
      <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label="Person to add">
        <option value="">— Add a person —</option>
        {candidates.map((c) => (
          <option key={c.id} value={c.id} disabled={!!c.teamName}>
            {c.fullName} · {c.code}
            {c.designation ? ` · ${c.designation}` : ""}
            {c.teamName ? ` — on ${c.plate ?? c.teamName}` : ""}
          </option>
        ))}
      </Select>
      <Select value={role} onChange={(e) => setRole(e.target.value as TeamMemberRole)} aria-label="Role">
        {ROLES.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
      <Button onClick={add} disabled={pending || !employeeId}>
        {pending ? <LoaderCircle className="animate-spin" /> : <UserPlus />} Add
      </Button>
    </div>
  );
}

/** Change a crew member's role (a new leader turns the old one into a sales rep). */
export function CrewRoleSelect({ vehicleId, memberId, role, name }: { vehicleId: string; memberId: string; role: TeamMemberRole; name: string }) {
  const [current, setCurrent] = useState(role);
  const [pending, start] = useTransition();
  return (
    <span className="relative inline-flex items-center">
      <Select
        value={current}
        disabled={pending}
        aria-label={`Role of ${name}`}
        className="h-8 min-w-36 text-xs"
        onChange={(e) => {
          const next = e.target.value as TeamMemberRole;
          const prev = current;
          setCurrent(next);
          start(async () => {
            const result = await setCrewRole(vehicleId, memberId, next);
            if (result.status === "error") {
              setCurrent(prev);
              toast.error(result.message);
            } else if (result.message) toast.success(result.message);
          });
        }}
      >
        {ROLES.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
      {pending && <LoaderCircle className="absolute -right-5 size-3.5 animate-spin text-subtle" aria-hidden />}
    </span>
  );
}
