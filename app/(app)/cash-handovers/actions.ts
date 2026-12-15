"use server";

import { and, asc, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam } from "@/lib/data/delivery";
import { getDb, schema } from "@/lib/db";
import { formatMoney } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { nextDocumentNumber } from "@/lib/inventory";
import { parseMoney } from "@/lib/products";
import type { FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const round2 = (n: number) => Math.round(n * 100) / 100;

function refresh(id?: string) {
  invalidate("money", "notifications");
  revalidatePath("/cash-handovers", "layout");
  revalidatePath("/payments", "layout");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/cash-handovers/${id}`);
}

/**
 * A collector hands all the field cash they hold to the office. Every cash payment not yet
 * handed over is included; the collector says how much they are handing over.
 */
export async function createHandover(declaredInput: string, noteInput: string): Promise<FormState> {
  const auth = await authorizeAction("payments.collect");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const declared = parseMoney(String(declaredInput ?? "").trim());
  if (Number.isNaN(declared) || declared < 0) return { status: "error", message: "Enter the cash you are handing over." };
  const note = String(noteInput ?? "").trim().slice(0, 500) || null;
  const db = await getDb();
  const mine = await getMyTeam(user);
  let id = "";
  const result = await db.transaction(async (tx): Promise<FormState | null> => {
    const held = await tx
      .select({ id: schema.payments.id, amount: schema.payments.amount })
      .from(schema.payments)
      .where(
        and(
          eq(schema.payments.collectedById, user.id),
          eq(schema.payments.method, "cash"),
          eq(schema.payments.status, "confirmed"),
          eq(schema.payments.needsHandover, true),
          isNull(schema.payments.handoverId),
        ),
      )
      .orderBy(asc(schema.payments.id))
      .for("update");
    if (!held.length) return { status: "error", message: "You have no field cash to hand over." };
    const expected = round2(held.reduce((s, p) => s + p.amount, 0));
    const number = await nextDocumentNumber(tx, "handover");
    const [created] = await tx
      .insert(schema.cashHandovers)
      .values({ number, collectorId: user.id, collectorName: user.fullName, teamId: mine?.teamId ?? null, expectedAmount: expected, declaredAmount: round2(declared), note })
      .returning({ id: schema.cashHandovers.id });
    for (const p of held) await tx.update(schema.payments).set({ handoverId: created.id }).where(eq(schema.payments.id, p.id));
    await audit(
      {
        actor: actorOf(user),
        action: "handover.create",
        entityType: "handover",
        entityId: created.id,
        summary: `${user.fullName} handed over ${formatMoney(declared)} cash (${number}; ${held.length} payment${held.length === 1 ? "" : "s"} worth ${formatMoney(expected)})`,
        metadata: { expected, declared, payments: held.length },
      },
      tx,
    );
    await notify(tx, {
      type: "handover.submitted",
      title: `${user.fullName} handed over ${formatMoney(declared)} cash`,
      body: `${number} · ${held.length} payment${held.length === 1 ? "" : "s"} worth ${formatMoney(expected)} — count and confirm`,
      href: `/cash-handovers/${created.id}`,
      to: { permission: "payments.manage" },
      actor: user,
    });
    id = created.id;
    return null;
  });
  if (result) return result;
  refresh(id);
  redirect(`/cash-handovers/${id}?created=1`);
}

/** The office counts the cash and confirms. The difference (counted − expected) is recorded. */
export async function confirmHandover(id: string, countedInput: string, noteInput: string): Promise<FormState> {
  const auth = await authorizeAction("payments.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const counted = parseMoney(String(countedInput ?? "").trim());
  if (Number.isNaN(counted) || counted < 0) return { status: "error", message: "Enter the cash you counted." };
  const note = String(noteInput ?? "").trim().slice(0, 500) || null;
  const db = await getDb();
  const result = await db.transaction(async (tx): Promise<FormState> => {
    const [handover] = await tx.select().from(schema.cashHandovers).where(eq(schema.cashHandovers.id, id)).for("update");
    if (!handover) return { status: "error", message: "This hand-over no longer exists." };
    if (handover.status !== "pending") return { status: "error", message: "This hand-over was already dealt with." };
    if (handover.collectorId === auth.user.id) return { status: "error", message: "Someone else must count and confirm your own hand-over." };
    const difference = round2(counted - handover.expectedAmount);
    if (difference !== 0 && !note) return { status: "error", message: `The cash is ${difference < 0 ? "short" : "over"} by ${formatMoney(Math.abs(difference))} — add a note explaining it.` };
    await tx
      .update(schema.cashHandovers)
      .set({ status: "confirmed", countedAmount: round2(counted), difference, confirmNote: note, confirmedById: auth.user.id, confirmedByName: auth.user.fullName, confirmedAt: new Date() })
      .where(eq(schema.cashHandovers.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "handover.confirm",
        entityType: "handover",
        entityId: id,
        summary: `Received ${handover.number} from ${handover.collectorName}: counted ${formatMoney(counted)}, expected ${formatMoney(handover.expectedAmount)}${difference ? ` — ${difference < 0 ? "short" : "over"} ${formatMoney(Math.abs(difference))}` : ""}`,
        metadata: { counted, expected: handover.expectedAmount, difference, note },
      },
      tx,
    );
    await notify(tx, {
      type: "handover.confirmed",
      title: `${handover.number} received — ${difference === 0 ? "the cash matches" : `${difference < 0 ? "short" : "over"} by ${formatMoney(Math.abs(difference))}`}`,
      body: `Counted ${formatMoney(counted)} of ${formatMoney(handover.expectedAmount)}${note ? ` · ${note}` : ""}`,
      href: `/cash-handovers/${id}`,
      to: { userIds: [handover.collectorId] },
      actor: auth.user,
    });
    return {
      status: "success",
      message: difference === 0 ? `${handover.number} received — the cash matches.` : `${handover.number} received — ${difference < 0 ? "short" : "over"} by ${formatMoney(Math.abs(difference))}.`,
    };
  });
  if (result.status === "success") refresh(id);
  return result;
}

/** Withdraws a hand-over before the office confirms it; the cash goes back to "in hand". */
export async function cancelHandover(id: string): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const db = await getDb();
  const result = await db.transaction(async (tx): Promise<FormState> => {
    const [handover] = await tx.select().from(schema.cashHandovers).where(eq(schema.cashHandovers.id, id)).for("update");
    if (!handover) return { status: "error", message: "This hand-over no longer exists." };
    if (handover.collectorId !== auth.user.id && !can(auth.user.role, "payments.manage")) return { status: "error", message: "You can only cancel your own hand-over." };
    if (handover.status !== "pending") return { status: "error", message: "Only hand-overs waiting for the office can be cancelled." };
    await tx.update(schema.payments).set({ handoverId: null }).where(eq(schema.payments.handoverId, id));
    await tx.update(schema.cashHandovers).set({ status: "cancelled" }).where(eq(schema.cashHandovers.id, id));
    await audit({ actor: actorOf(auth.user), action: "handover.cancel", entityType: "handover", entityId: id, summary: `Cancelled hand-over ${handover.number}` }, tx);
    return { status: "success", message: `${handover.number} cancelled — the cash is back in hand.` };
  });
  if (result.status === "success") refresh(id);
  return result;
}
