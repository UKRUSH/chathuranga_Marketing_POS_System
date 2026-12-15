"use server";

import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { vehicleHasStock } from "@/lib/data/vehicle-stock";
import { getDb, schema } from "@/lib/db";
import type { TeamMemberRole } from "@/lib/db/schema";
import { TEAM_ROLES } from "@/lib/delivery-labels";
import { formValues, teamSchema, validationError, type FormState, type TeamInput } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function refresh(id?: string) {
  invalidate("fleet", "deliveries");
  revalidatePath("/teams", "layout");
  revalidatePath("/vehicles", "layout");
  revalidatePath("/deliveries", "layout");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/teams/${id}`);
}

function readTeam(formData: FormData) {
  const values = formValues(formData, ["members", "areaIds"]);
  let members: unknown = [];
  try {
    members = JSON.parse(String(formData.get("members") ?? "[]"));
  } catch {
    members = [];
  }
  const parsed = teamSchema.safeParse({
    name: values.name ?? "",
    leaderId: values.leaderId ?? "",
    vehicleId: values.vehicleId ?? "",
    notes: values.notes ?? "",
    members,
    areaIds: formData.getAll("areaIds").map(String),
  });
  return { values, parsed };
}

type Problems = { fieldErrors?: Record<string, string[]>; message?: string };

/** Checks everything that needs the database: names, people, vehicle and areas. */
async function checkTeam(data: TeamInput, selfId: string | null): Promise<Problems | null> {
  const db = await getDb();
  const fieldErrors: Record<string, string[]> = {};
  const messages: string[] = [];

  const [clash] = await db
    .select({ id: schema.teams.id })
    .from(schema.teams)
    .where(and(sql`lower(${schema.teams.name}) = lower(${data.name})`, selfId ? ne(schema.teams.id, selfId) : undefined));
  if (clash) fieldErrors.name = ["Another team has this name"];

  const memberIds = data.members.map((m) => m.employeeId);
  if (memberIds.includes(data.leaderId)) fieldErrors.leaderId = ["The leader is already in the member list — remove them there"];
  if (new Set(memberIds).size !== memberIds.length) messages.push("Someone is listed twice in the members.");

  const everyone = [data.leaderId, ...memberIds];
  const people = await db
    .select({ id: schema.employees.id, fullName: schema.employees.fullName, status: schema.employees.status, teamId: schema.teamMembers.teamId, teamName: schema.teams.name })
    .from(schema.employees)
    .leftJoin(schema.teamMembers, eq(schema.teamMembers.employeeId, schema.employees.id))
    .leftJoin(schema.teams, eq(schema.teams.id, schema.teamMembers.teamId))
    .where(inArray(schema.employees.id, everyone));
  const byId = new Map(people.map((p) => [p.id, p]));
  for (const id of everyone) {
    const person = byId.get(id);
    const isLeader = id === data.leaderId;
    if (!person) {
      (isLeader ? (fieldErrors.leaderId ??= []) : messages).push("An employee could not be found. Reload and try again.");
      continue;
    }
    if (person.teamId && person.teamId !== selfId) {
      const msg = `${person.fullName} is already in ${person.teamName}. Remove them from that team first.`;
      if (isLeader) (fieldErrors.leaderId ??= []).push(msg);
      else messages.push(msg);
    } else if (person.status !== "active" && !(person.teamId && person.teamId === selfId)) {
      const msg = `${person.fullName} is an inactive employee.`;
      if (isLeader) (fieldErrors.leaderId ??= []).push(msg);
      else messages.push(msg);
    }
  }

  if (data.vehicleId) {
    const [vehicle] = await db
      .select({ isActive: schema.vehicles.isActive, registrationNo: schema.vehicles.registrationNo, teamId: schema.teams.id, teamName: schema.teams.name })
      .from(schema.vehicles)
      .leftJoin(schema.teams, eq(schema.teams.vehicleId, schema.vehicles.id))
      .where(eq(schema.vehicles.id, data.vehicleId));
    if (!vehicle) fieldErrors.vehicleId = ["Choose a valid vehicle"];
    else if (vehicle.teamId && vehicle.teamId !== selfId) fieldErrors.vehicleId = [`${vehicle.registrationNo} already belongs to ${vehicle.teamName}`];
    else if (!vehicle.isActive && vehicle.teamId !== selfId) fieldErrors.vehicleId = [`${vehicle.registrationNo} is deactivated`];
  }

  if (data.areaIds.length) {
    const found = await db.select({ id: schema.areas.id }).from(schema.areas).where(inArray(schema.areas.id, data.areaIds));
    if (found.length !== new Set(data.areaIds).size) fieldErrors.areaIds = ["One of the areas no longer exists. Reload and try again."];
  }

  if (!Object.keys(fieldErrors).length && !messages.length) return null;
  return { fieldErrors, message: messages.length ? messages.join(" ") : "Please fix the highlighted fields." };
}

function isUniqueViolation(error: unknown) {
  const code = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
  return code === "23505";
}

class TeamError extends Error {}

export async function saveTeam(teamId: string | null, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const { values, parsed } = readTeam(formData);
  // Members and areas are echoed back as JSON so the form can restore them.
  const echo = { ...values, members: String(formData.get("members") ?? "[]"), areaIds: JSON.stringify(formData.getAll("areaIds").map(String)) };
  if (!parsed.success) return validationError(parsed.error, echo);
  const data = parsed.data;
  const problems = await checkTeam(data, teamId);
  if (problems) return { status: "error", message: problems.message, fieldErrors: problems.fieldErrors, values: echo };

  const db = await getDb();
  const desired = new Map<string, TeamMemberRole>([[data.leaderId, "leader"], ...data.members.map((m) => [m.employeeId, m.role] as [string, TeamMemberRole])]);
  let id: string;
  try {
    id = await db.transaction(async (tx) => {
      let before: typeof schema.teams.$inferSelect | undefined;
      if (teamId) {
        [before] = await tx.select().from(schema.teams).where(eq(schema.teams.id, teamId)).for("update");
        if (!before) throw new TeamError("This team no longer exists.");
        if (!before.isActive) throw new TeamError("Reactivate the team before editing it.");
      }

      // Changing vehicles mid-run would split one trip across two vehicles.
      if (before && before.vehicleId !== data.vehicleId) {
        const [{ out }] = await tx
          .select({ out: sql<number>`count(*)`.mapWith(Number) })
          .from(schema.deliveries)
          .where(and(eq(schema.deliveries.teamId, before.id), eq(schema.deliveries.status, "out_for_delivery")));
        if (out > 0) throw new TeamError("The team is out on a run. Change its vehicle after the trip has ended.");
        if (before.vehicleId && (await vehicleHasStock(before.vehicleId, tx))) {
          throw new TeamError("The team's current vehicle still has stock on board. Check its end-of-day return before changing vehicles.");
        }
      }

      const header = { name: data.name, vehicleId: data.vehicleId, notes: data.notes };
      let teamRowId: string;
      if (before) {
        await tx.update(schema.teams).set({ ...header, updatedAt: new Date() }).where(eq(schema.teams.id, before.id));
        teamRowId = before.id;
      } else {
        const [created] = await tx.insert(schema.teams).values(header).returning({ id: schema.teams.id });
        teamRowId = created.id;
      }

      // Members: keep join dates of people who stay, change roles in place, add/remove the rest.
      const current = await tx.select().from(schema.teamMembers).where(eq(schema.teamMembers.teamId, teamRowId));
      const removed = current.filter((m) => !desired.has(m.employeeId));
      const changed = current.filter((m) => desired.has(m.employeeId) && desired.get(m.employeeId) !== m.role);
      const added = [...desired.entries()].filter(([empId]) => !current.some((m) => m.employeeId === empId));
      if (removed.length) await tx.delete(schema.teamMembers).where(inArray(schema.teamMembers.id, removed.map((m) => m.id)));
      // Demote first so the one-leader-per-team index never sees two leaders.
      const promotes = (m: { employeeId: string }) => (desired.get(m.employeeId) === "leader" ? 1 : 0);
      for (const m of [...changed].sort((x, y) => promotes(x) - promotes(y))) {
        await tx.update(schema.teamMembers).set({ role: desired.get(m.employeeId)! }).where(eq(schema.teamMembers.id, m.id));
      }
      if (added.length) await tx.insert(schema.teamMembers).values(added.map(([employeeId, role]) => ({ teamId: teamRowId, employeeId, role })));

      const oldAreas = await tx.select({ areaId: schema.teamAreas.areaId }).from(schema.teamAreas).where(eq(schema.teamAreas.teamId, teamRowId));
      await tx.delete(schema.teamAreas).where(eq(schema.teamAreas.teamId, teamRowId));
      const areaIds = [...new Set(data.areaIds)];
      if (areaIds.length) await tx.insert(schema.teamAreas).values(areaIds.map((areaId) => ({ teamId: teamRowId, areaId })));

      // Deliveries not yet on the road follow the team to its new vehicle.
      if (before && before.vehicleId !== data.vehicleId) {
        await tx
          .update(schema.deliveries)
          .set({ vehicleId: data.vehicleId, updatedAt: new Date() })
          .where(and(eq(schema.deliveries.teamId, teamRowId), eq(schema.deliveries.status, "assigned")));
      }

      const names = new Map(
        (
          await tx
            .select({ id: schema.employees.id, fullName: schema.employees.fullName })
            .from(schema.employees)
            .where(inArray(schema.employees.id, [...new Set([...desired.keys(), ...current.map((m) => m.employeeId)])]))
        ).map((x) => [x.id, x.fullName]),
      );
      const parts: string[] = [];
      if (added.length) parts.push(`added ${added.map(([eid, role]) => `${names.get(eid)} (${TEAM_ROLES[role]})`).join(", ")}`);
      if (removed.length) parts.push(`removed ${removed.map((m) => names.get(m.employeeId)).join(", ")}`);
      if (changed.length) parts.push(`roles changed for ${changed.map((m) => names.get(m.employeeId)).join(", ")}`);
      if (before && before.vehicleId !== data.vehicleId) parts.push("vehicle changed");
      if (before && before.name !== data.name) parts.push(`renamed from "${before.name}"`);
      const areasChanged = oldAreas.length !== areaIds.length || oldAreas.some((x) => !areaIds.includes(x.areaId));
      if (before && areasChanged) parts.push("areas changed");

      await audit(
        {
          actor: actorOf(auth.user),
          action: before ? "team.update" : "team.create",
          entityType: "team",
          entityId: teamRowId,
          summary: before
            ? `Updated team ${data.name}${parts.length ? `: ${parts.join("; ")}` : ""}`
            : `Created team ${data.name} led by ${names.get(data.leaderId)} with ${data.members.length} member${data.members.length === 1 ? "" : "s"}`,
          metadata: {
            leaderId: data.leaderId,
            members: [...desired.entries()].map(([employeeId, role]) => ({ employeeId, role })),
            vehicleId: data.vehicleId,
            areaIds,
            ...(before ? { previousVehicleId: before.vehicleId } : {}),
          },
        },
        tx,
      );
      return teamRowId;
    });
  } catch (error) {
    if (error instanceof TeamError) return { status: "error", message: error.message, values: echo };
    if (isUniqueViolation(error)) {
      return { status: "error", message: "Someone else just changed a team, vehicle or member you chose. Reload and try again.", values: echo };
    }
    throw error;
  }
  refresh(id);
  redirect(`/teams/${id}?${teamId ? "updated" : "created"}=1`);
}

/**
 * Deactivating a team frees its people and vehicle for other teams. Its delivery history stays.
 * Not allowed while it still has deliveries to finish.
 */
export async function setTeamActive(id: string, active: boolean): Promise<FormState> {
  const auth = await authorizeAction("delivery.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const db = await getDb();
  const result = await db.transaction(async (tx): Promise<FormState> => {
    const [team] = await tx.select().from(schema.teams).where(eq(schema.teams.id, id)).for("update");
    if (!team) return { status: "error", message: "This team no longer exists." };
    if (team.isActive === active) return { status: "success", message: "No change needed." };
    if (!active) {
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)`.mapWith(Number) })
        .from(schema.deliveries)
        .where(and(eq(schema.deliveries.teamId, id), inArray(schema.deliveries.status, ["assigned", "out_for_delivery"])));
      if (n > 0) return { status: "error", message: `${team.name} still has ${n} open deliver${n === 1 ? "y" : "ies"}. Move or finish them first.` };
      if (team.vehicleId && (await vehicleHasStock(team.vehicleId, tx))) {
        return { status: "error", message: `${team.name}'s vehicle still has stock on board. Check its end-of-day return first.` };
      }
      const released = await tx.delete(schema.teamMembers).where(eq(schema.teamMembers.teamId, id)).returning({ employeeId: schema.teamMembers.employeeId, role: schema.teamMembers.role });
      await tx.update(schema.teams).set({ isActive: false, vehicleId: null, updatedAt: new Date() }).where(eq(schema.teams.id, id));
      await audit(
        {
          actor: actorOf(auth.user),
          action: "team.status",
          entityType: "team",
          entityId: id,
          summary: `Deactivated team ${team.name} — ${released.length} member${released.length === 1 ? "" : "s"}${team.vehicleId ? " and its vehicle" : ""} released`,
          metadata: { releasedMembers: released, releasedVehicleId: team.vehicleId },
        },
        tx,
      );
      return { status: "success", message: `${team.name} deactivated. Its people and vehicle can join other teams.` };
    }
    await tx.update(schema.teams).set({ isActive: true, updatedAt: new Date() }).where(eq(schema.teams.id, id));
    await audit({ actor: actorOf(auth.user), action: "team.status", entityType: "team", entityId: id, summary: `Reactivated team ${team.name}` }, tx);
    return { status: "success", message: `${team.name} is active again. Edit it to add a leader and members.` };
  });
  if (result.status === "success") refresh(id);
  return result;
}
