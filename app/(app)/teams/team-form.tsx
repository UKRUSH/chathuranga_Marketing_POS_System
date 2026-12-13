"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Save, Trash2, UserPlus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { ROLE_INFO, type Role } from "@/lib/auth/permissions";
import { MEMBER_ROLES, TEAM_ROLES, VEHICLE_STATUS, VEHICLE_TYPES } from "@/lib/delivery-labels";
import type { VehicleStatus } from "@/lib/db/schema";
import { useFormAction } from "@/lib/use-form-action";
import type { FormState } from "@/lib/validation";

type MemberRole = (typeof MEMBER_ROLES)[number];

export type TeamFormEmployee = {
  id: string;
  fullName: string;
  code: string;
  designation: string;
  userRole: Role | null;
  otherTeam: string | null;
};

export type TeamFormValues = {
  name: string;
  leaderId: string;
  vehicleId: string;
  notes: string;
  members: { employeeId: string; role: MemberRole }[];
  areaIds: string[];
};

/** Best guess of someone's team role from their job title. */
function roleFromDesignation(designation: string): MemberRole {
  const d = designation.toLowerCase();
  if (d.includes("driver")) return "driver";
  if (d.includes("helper")) return "helper";
  return "sales_rep";
}

function parseJson<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function TeamForm({
  action,
  defaults,
  employees,
  vehicles,
  areas,
  submitLabel,
  cancelHref,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  defaults: TeamFormValues;
  employees: TeamFormEmployee[];
  vehicles: { id: string; registrationNo: string; type: string; status: VehicleStatus }[];
  areas: { id: string; name: string; isActive: boolean }[];
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, formAction, pending, formKey] = useFormAction(action);
  // Remount after every submission so the echoed values (including members) are restored.
  return (
    <TeamFormBody
      key={formKey}
      state={state}
      formAction={formAction}
      pending={pending}
      defaults={defaults}
      employees={employees}
      vehicles={vehicles}
      areas={areas}
      submitLabel={submitLabel}
      cancelHref={cancelHref}
    />
  );
}

function TeamFormBody({
  state,
  formAction,
  pending,
  defaults,
  employees,
  vehicles,
  areas,
  submitLabel,
  cancelHref,
}: {
  state: FormState;
  formAction: (formData: FormData) => void;
  pending: boolean;
  defaults: TeamFormValues;
  employees: TeamFormEmployee[];
  vehicles: { id: string; registrationNo: string; type: string; status: VehicleStatus }[];
  areas: { id: string; name: string; isActive: boolean }[];
  submitLabel: string;
  cancelHref: string;
}) {
  const errors = state.fieldErrors ?? {};
  const echoed = state.values;
  const [leaderId, setLeaderId] = useState(echoed?.leaderId ?? defaults.leaderId);
  const [members, setMembers] = useState<{ employeeId: string; role: MemberRole }[]>(() => parseJson(echoed?.members, defaults.members));
  const checkedAreas = new Set(parseJson<string[]>(echoed?.areaIds, defaults.areaIds));
  const byId = new Map(employees.map((e) => [e.id, e]));
  const taken = new Set([leaderId, ...members.map((m) => m.employeeId)].filter(Boolean));

  const describe = (e: TeamFormEmployee) =>
    `${e.fullName} — ${e.designation}${e.userRole ? ` (${ROLE_INFO[e.userRole].label} login)` : " (no login)"}${e.otherTeam ? ` · in ${e.otherTeam}` : ""}`;

  const update = (i: number, patch: Partial<{ employeeId: string; role: MemberRole }>) =>
    setMembers((list) => list.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  const leader = byId.get(leaderId);
  const membersWithoutLogin = members.filter((m) => m.role === "sales_rep" && m.employeeId && !byId.get(m.employeeId)?.userRole);

  return (
    <form action={formAction} noValidate>
      <input type="hidden" name="members" value={JSON.stringify(members.filter((m) => m.employeeId))} />
      <Card className="animate-in">
        <CardContent className="grid gap-8">
          {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}

          <fieldset className="grid gap-5 sm:grid-cols-2">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Team</legend>
            <Field id="name" label="Team name" error={errors.name} hint="e.g. Malabe Route, Team A" required>
              <Input id="name" name="name" defaultValue={echoed?.name ?? defaults.name} autoFocus required aria-invalid={!!errors.name} />
            </Field>
            <Field id="vehicleId" label="Vehicle" error={errors.vehicleId} hint={vehicles.length ? "One vehicle per team" : "Add vehicles under Teams & Vehicles → Vehicles"}>
              <Select id="vehicleId" name="vehicleId" defaultValue={echoed?.vehicleId ?? defaults.vehicleId} aria-invalid={!!errors.vehicleId}>
                <option value="">— No vehicle —</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registrationNo} · {VEHICLE_TYPES[v.type] ?? v.type}
                    {v.status !== "available" ? ` (${VEHICLE_STATUS[v.status].label.toLowerCase()})` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="leaderId"
              label="Team leader"
              error={errors.leaderId}
              required
              className="sm:col-span-2"
              hint={leader && leader.userRole !== "team_leader" ? "Tip: give the leader a Team Leader login so they can run deliveries on their phone." : undefined}
            >
              <Select id="leaderId" name="leaderId" value={leaderId} onChange={(e) => setLeaderId(e.target.value)} aria-invalid={!!errors.leaderId}>
                <option value="">— Choose the leader —</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id} disabled={!!e.otherTeam || (taken.has(e.id) && e.id !== leaderId)}>
                    {describe(e)}
                  </option>
                ))}
              </Select>
            </Field>
          </fieldset>

          <fieldset className="grid gap-3">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Members</legend>
            {members.length === 0 && <p className="text-sm text-subtle">Add the sales reps, drivers and helpers who travel with this team.</p>}
            {members.map((m, i) => (
              <div key={i} className="surface-muted grid gap-2 rounded-lg p-3 sm:grid-cols-[1fr_11rem_auto] sm:items-center">
                <Select
                  aria-label={`Member ${i + 1}`}
                  value={m.employeeId}
                  onChange={(e) => {
                    const person = byId.get(e.target.value);
                    update(i, { employeeId: e.target.value, ...(person ? { role: roleFromDesignation(person.designation) } : {}) });
                  }}
                >
                  <option value="">— Choose an employee —</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id} disabled={!!e.otherTeam || (taken.has(e.id) && e.id !== m.employeeId)}>
                      {describe(e)}
                    </option>
                  ))}
                </Select>
                <Select aria-label={`Role of member ${i + 1}`} value={m.role} onChange={(e) => update(i, { role: e.target.value as MemberRole })}>
                  {MEMBER_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {TEAM_ROLES[r]}
                    </option>
                  ))}
                </Select>
                <Button variant="ghost" size="icon" className="justify-self-end" onClick={() => setMembers((list) => list.filter((_, j) => j !== i))} aria-label={`Remove member ${i + 1}`}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" size="sm" onClick={() => setMembers((list) => [...list, { employeeId: "", role: "sales_rep" }])} disabled={members.length >= 20}>
                <UserPlus /> Add member
              </Button>
              {membersWithoutLogin.length > 0 && (
                <p className="text-xs text-subtle">
                  {membersWithoutLogin.map((m) => byId.get(m.employeeId)?.fullName).join(", ")} {membersWithoutLogin.length === 1 ? "has" : "have"} no login yet — they won&apos;t see the
                  team&apos;s deliveries until one is created.
                </p>
              )}
            </div>
          </fieldset>

          <fieldset className="grid gap-3">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Areas covered</legend>
            {errors.areaIds && (
              <p className="text-xs font-medium text-destructive" role="alert">
                {errors.areaIds[0]}
              </p>
            )}
            {areas.length === 0 ? (
              <p className="text-sm text-subtle">
                No areas yet. Create them under{" "}
                <Link href="/customers/areas" className="text-primary hover:underline">
                  Customers → Areas
                </Link>
                .
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {areas
                  .filter((a) => a.isActive || checkedAreas.has(a.id))
                  .map((a) => (
                    <label key={a.id} className="surface-muted flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm has-checked:bg-primary/10 has-checked:font-semibold">
                      <input type="checkbox" name="areaIds" value={a.id} defaultChecked={checkedAreas.has(a.id)} className="size-4 accent-[var(--primary)]" />
                      {a.name}
                    </label>
                  ))}
              </div>
            )}
            <p className="text-xs text-subtle">Used to suggest this team when the office assigns orders in these areas.</p>
          </fieldset>

          <Field id="notes" label="Notes" error={errors.notes}>
            <Textarea id="notes" name="notes" rows={2} defaultValue={echoed?.notes ?? defaults.notes} className="min-h-16" placeholder="Route days, starting point…" />
          </Field>
        </CardContent>
        <CardFooter>
          <Link href={cancelHref} className={buttonVariants({ variant: "ghost" })}>
            Cancel
          </Link>
          <SubmitButton pending={pending} pendingText="Saving…">
            {submitLabel.startsWith("Create") ? <Plus /> : <Save />} {submitLabel}
          </SubmitButton>
        </CardFooter>
      </Card>
    </form>
  );
}
