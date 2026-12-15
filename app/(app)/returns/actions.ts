"use server";

import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam } from "@/lib/data/delivery";
import { getDb, schema, type Transaction } from "@/lib/db";
import type { DiscrepancyResolution } from "@/lib/db/schema";
import { DISCREPANCY_RESOLUTIONS } from "@/lib/vehicle-stock-labels";
import { formatMoney, todayIso } from "@/lib/format";
import { nextDocumentNumber, postMovement, StockError } from "@/lib/inventory";
import { notify } from "@/lib/notifications";
import { formatQty, parseQuantity, roundQty } from "@/lib/products";
import type { FormState } from "@/lib/validation";
import { postVehicleMovement } from "@/lib/vehicle-stock";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const round2 = (n: number) => Math.round(n * 100) / 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ReturnError extends Error {}

function refresh(id?: string, vehicleId?: string) {
  invalidate("deliveries", "stock", "orders", "money", "notifications");
  revalidatePath("/returns", "layout");
  revalidatePath("/transfers", "layout");
  revalidatePath("/inventory", "layout");
  revalidatePath("/vehicles", "layout");
  revalidatePath("/deliveries", "layout");
  revalidatePath("/orders", "layout");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/returns/${id}`);
  if (vehicleId) revalidatePath(`/vehicles/${vehicleId}`);
}

function fail(error: unknown): FormState {
  if (error instanceof ReturnError || error instanceof StockError) return { status: "error", message: error.message };
  throw error;
}

/** Team leaders return their own team's vehicle; Inventory can start a return for any vehicle. */
async function canReturnFor(user: CurrentUser, teamId: string, tx?: Transaction) {
  if (can(user.role, "returns.manage")) return true;
  if (!can(user.role, "transfers.request")) return false;
  return (await getMyTeam(user, tx))?.teamId === teamId;
}

async function outForDelivery(tx: Transaction, vehicleId: string) {
  const [{ n }] = await tx
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(schema.deliveries)
    .where(and(eq(schema.deliveries.vehicleId, vehicleId), eq(schema.deliveries.status, "out_for_delivery")));
  return n;
}

/* ---------------- Declare (team) ---------------- */

export type DeclaredLine = { productId: string; good: string; damaged: string };

/** The team says what it brings back. Everything on the vehicle is returned. */
export async function declareReturn(vehicleId: string, lines: DeclaredLine[], notesInput: string): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!UUID_RE.test(vehicleId)) return { status: "error", message: "Vehicle not found." };
  const notes = String(notesInput ?? "").trim().slice(0, 1000) || null;
  const db = await getDb();
  let id = "";
  try {
    id = await db.transaction(async (tx) => {
      const [team] = await tx.select().from(schema.teams).where(eq(schema.teams.vehicleId, vehicleId));
      if (!team) throw new ReturnError("This vehicle isn't with a team.");
      if (!(await canReturnFor(user, team.id, tx))) throw new ReturnError("You can only return your own team's vehicle.");
      const out = await outForDelivery(tx, vehicleId);
      if (out > 0) throw new ReturnError(`${out} deliver${out === 1 ? "y is" : "ies are"} still out. Record every delivery first.`);
      const [open] = await tx
        .select({ number: schema.vehicleReturns.number })
        .from(schema.vehicleReturns)
        .where(and(eq(schema.vehicleReturns.vehicleId, vehicleId), eq(schema.vehicleReturns.status, "pending")));
      if (open) throw new ReturnError(`A return is already waiting to be checked (${open.number}).`);

      const stock = await tx
        .select({ productId: schema.vehicleStock.productId, onHand: schema.vehicleStock.onHand, name: schema.products.name, unit: schema.products.unit })
        .from(schema.vehicleStock)
        .innerJoin(schema.products, eq(schema.products.id, schema.vehicleStock.productId))
        .where(and(eq(schema.vehicleStock.vehicleId, vehicleId), gt(schema.vehicleStock.onHand, 0)));
      if (!stock.length) throw new ReturnError("There is nothing on this vehicle to return.");

      const given = new Map((Array.isArray(lines) ? lines : []).map((l) => [String(l.productId), l]));
      const errors: string[] = [];
      const items = stock.map((s) => {
        const line = given.get(s.productId);
        const good = parseQuantity(String(line?.good ?? "").trim() || "0", s.unit);
        const damaged = parseQuantity(String(line?.damaged ?? "").trim() || "0", s.unit);
        if (Number.isNaN(good) || Number.isNaN(damaged)) errors.push(`${s.name}: enter the quantities brought back.`);
        return { productId: s.productId, expectedQuantity: s.onHand, declaredQuantity: Number.isNaN(good) ? 0 : good, declaredDamaged: Number.isNaN(damaged) ? 0 : damaged };
      });
      if (errors.length) throw new ReturnError(errors.join(" "));

      const number = await nextDocumentNumber(tx, "return");
      const [created] = await tx
        .insert(schema.vehicleReturns)
        .values({ number, vehicleId, teamId: team.id, returnDate: todayIso(), notes, declaredById: user.id, declaredByName: user.fullName })
        .returning({ id: schema.vehicleReturns.id });
      await tx.insert(schema.vehicleReturnItems).values(items.map((i) => ({ ...i, returnId: created.id })));
      await audit(
        {
          actor: actorOf(user),
          action: "return.declare",
          entityType: "return",
          entityId: created.id,
          summary: `${team.name} declared its end-of-day return ${number} (${items.length} product${items.length === 1 ? "" : "s"})`,
          metadata: { vehicleId, items },
        },
        tx,
      );
      await notify(tx, {
        type: "return.declared",
        title: `${team.name} returned its vehicle stock — count and check`,
        body: `${number}: ${items.length} product${items.length === 1 ? "" : "s"} declared`,
        href: `/returns/${created.id}`,
        to: { permission: "returns.manage" },
        actor: user,
      });
      return created.id;
    });
  } catch (error) {
    return fail(error);
  }
  refresh(id, vehicleId);
  redirect(`/returns/${id}?declared=1`);
}

/* ---------------- Check & post (Inventory) ---------------- */

export type CountedLine = { itemId: string; good: string; damaged: string };

/**
 * Inventory counts what came back and posts the return: the vehicle is emptied, sellable goods
 * go back to the warehouse, damaged goods to damaged stock, and every difference between what
 * the system expected (loaded − delivered − sold) and what was counted becomes a discrepancy.
 * Orders whose goods were still on the vehicle (not delivered) get their stock reserved again.
 */
export async function postReturn(id: string, counted: CountedLine[], responsibleId: string, noteInput: string): Promise<FormState> {
  const auth = await authorizeAction("returns.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const note = String(noteInput ?? "").trim().slice(0, 1000) || null;
  const db = await getDb();
  let vehicleId = "";
  let message = "";
  try {
    await db.transaction(async (tx) => {
      const [ret] = await tx.select().from(schema.vehicleReturns).where(eq(schema.vehicleReturns.id, id)).for("update");
      if (!ret) throw new ReturnError("This return no longer exists.");
      if (ret.status !== "pending") throw new ReturnError("This return was already checked. Reload the page.");
      vehicleId = ret.vehicleId;
      const [vehicle] = await tx.select().from(schema.vehicles).where(eq(schema.vehicles.id, ret.vehicleId)).for("update");
      const out = await outForDelivery(tx, ret.vehicleId);
      if (out > 0) throw new ReturnError(`${out} deliver${out === 1 ? "y is" : "ies are"} still out on ${vehicle.registrationNo}. They must be recorded first.`);

      let responsible: string | null = null;
      if (responsibleId) {
        if (!UUID_RE.test(responsibleId)) throw new ReturnError("Choose who is responsible for differences.");
        responsible = responsibleId;
      }

      const items = await tx
        .select({ item: schema.vehicleReturnItems, name: schema.products.name, unit: schema.products.unit })
        .from(schema.vehicleReturnItems)
        .innerJoin(schema.products, eq(schema.products.id, schema.vehicleReturnItems.productId))
        .where(eq(schema.vehicleReturnItems.returnId, id));
      const stock = await tx
        .select()
        .from(schema.vehicleStock)
        .where(and(eq(schema.vehicleStock.vehicleId, ret.vehicleId), gt(schema.vehicleStock.onHand, 0)))
        .orderBy(asc(schema.vehicleStock.productId))
        .for("update");
      const stockBy = new Map(stock.map((s) => [s.productId, s]));
      const extra = stock.filter((s) => !items.some((i) => i.item.productId === s.productId));
      if (extra.length) throw new ReturnError("Stock was added to the vehicle after this return was declared. Cancel it and declare again.");

      const given = new Map((Array.isArray(counted) ? counted : []).map((c) => [String(c.itemId), c]));
      const errors: string[] = [];
      const lines = items.map(({ item, name, unit }) => {
        const c = given.get(item.id);
        const good = parseQuantity(String(c?.good ?? "").trim(), unit);
        const damaged = parseQuantity(String(c?.damaged ?? "").trim() || "0", unit);
        if (Number.isNaN(good) || Number.isNaN(damaged)) errors.push(`${name}: enter the counted quantity (0 if none).`);
        const expected = stockBy.get(item.productId)?.onHand ?? 0;
        return { item, name, unit, expected, good: Number.isNaN(good) ? 0 : good, damaged: Number.isNaN(damaged) ? 0 : damaged };
      });
      if (errors.length) throw new ReturnError(errors.join(" "));
      const differences = lines.filter((l) => roundQty(l.good + l.damaged - l.expected) !== 0);
      if (differences.length && !responsible) throw new ReturnError("The count doesn't match — choose who is responsible for the difference.");

      // Orders whose goods were still on the vehicle (failed, or loaded but not sent out).
      const onBoard = await tx
        .select({ delivery: schema.deliveries })
        .from(schema.deliveries)
        .where(and(eq(schema.deliveries.vehicleId, ret.vehicleId), eq(schema.deliveries.onVehicle, true)))
        .orderBy(asc(schema.deliveries.id))
        .for("update");
      const onBoardItems = onBoard.length
        ? await tx.select().from(schema.deliveryItems).where(inArray(schema.deliveryItems.deliveryId, onBoard.map((d) => d.delivery.id)))
        : [];

      const ref = { type: "return", id, number: ret.number };
      const sorted = [...lines].sort((a, b) => a.item.productId.localeCompare(b.item.productId));
      let shortValue = 0;
      let overValue = 0;
      for (const l of sorted) {
        const s = stockBy.get(l.item.productId);
        const diff = roundQty(l.good + l.damaged - l.expected);
        // Release what was held for orders on the vehicle; it is re-reserved in the warehouse below.
        if (s && s.reserved > 0) await postVehicleMovement(tx, { vehicleId: ret.vehicleId, productId: l.item.productId, type: "return", quantity: 0, reservedChange: -s.reserved, actor: user });
        if (diff !== 0) await postVehicleMovement(tx, { vehicleId: ret.vehicleId, productId: l.item.productId, type: "discrepancy", quantity: diff, reference: ref, actor: user });
        if (l.good > 0) await postVehicleMovement(tx, { vehicleId: ret.vehicleId, productId: l.item.productId, type: "return", quantity: -l.good, reference: ref, actor: user });
        if (l.damaged > 0) await postVehicleMovement(tx, { vehicleId: ret.vehicleId, productId: l.item.productId, type: "damaged_return", quantity: -l.damaged, reference: ref, note: "Damaged on the vehicle", actor: user });
        if (l.good > 0) await postMovement(tx, { productId: l.item.productId, type: "transfer_in", quantity: l.good, reference: ref, note: `Returned from ${vehicle.registrationNo}`, actor: user });
        if (l.damaged > 0) {
          await postMovement(tx, { productId: l.item.productId, type: "transfer_in", quantity: 0, damagedQuantity: l.damaged, reference: ref, note: `Damaged, returned from ${vehicle.registrationNo}`, actor: user });
        }
        await tx
          .update(schema.vehicleReturnItems)
          .set({ expectedQuantity: l.expected, countedQuantity: l.good, countedDamaged: l.damaged })
          .where(eq(schema.vehicleReturnItems.id, l.item.id));
        if (diff !== 0) {
          const [cost] = await tx
            .select({ avgCost: schema.warehouseStock.avgCost, costPrice: schema.products.costPrice })
            .from(schema.products)
            .leftJoin(schema.warehouseStock, eq(schema.warehouseStock.productId, schema.products.id))
            .where(eq(schema.products.id, l.item.productId));
          const unitCost = cost.avgCost && cost.avgCost > 0 ? cost.avgCost : cost.costPrice;
          await tx.insert(schema.stockDiscrepancies).values({
            number: await nextDocumentNumber(tx, "discrepancy"),
            returnId: id,
            vehicleId: ret.vehicleId,
            teamId: ret.teamId,
            productId: l.item.productId,
            quantity: diff,
            unitCost,
            value: round2(diff * unitCost),
            reason: `Expected ${formatQty(l.expected, l.unit)}, counted ${formatQty(roundQty(l.good + l.damaged), l.unit)}${l.damaged ? ` (${formatQty(l.damaged)} damaged)` : ""}`,
            responsibleEmployeeId: responsible,
          });
          if (diff < 0) shortValue += round2(-diff * unitCost);
          else overValue += round2(diff * unitCost);
        }
      }

      // Goods for undelivered orders are back in the warehouse: reserve them for their orders again.
      const shortNotes: string[] = [];
      for (const { delivery } of onBoard) {
        const its = onBoardItems.filter((i) => i.deliveryId === delivery.id);
        const short = await reserveWhatIsAvailable(tx, its.map((i) => ({ productId: i.productId, quantity: i.quantity })));
        const [order] = await tx.select().from(schema.orders).where(eq(schema.orders.id, delivery.orderId));
        await tx.update(schema.deliveries).set({ onVehicle: false, updatedAt: new Date() }).where(eq(schema.deliveries.id, delivery.id));
        await tx.insert(schema.orderStatusHistory).values({
          orderId: order.id,
          fromStatus: order.status,
          toStatus: order.status,
          note: short.length
            ? `Goods back in the warehouse (${ret.number}) — could only reserve part: ${short.join(", ")} missing`
            : `Goods back in the warehouse (${ret.number}) — stock reserved for this order again`,
          byId: user.id,
          byName: user.fullName,
        });
        if (short.length) shortNotes.push(`${order.number}: ${short.join(", ")}`);
      }

      await tx
        .update(schema.vehicleReturns)
        .set({ status: "posted", checkedById: user.id, checkedByName: user.fullName, checkedAt: new Date(), checkNote: note })
        .where(eq(schema.vehicleReturns.id, id));
      await audit(
        {
          actor: actorOf(user),
          action: "return.post",
          entityType: "return",
          entityId: id,
          summary: `Checked return ${ret.number} from ${vehicle.registrationNo}: ${lines.length} product${lines.length === 1 ? "" : "s"}, ${differences.length} discrepanc${differences.length === 1 ? "y" : "ies"}`,
          metadata: {
            lines: lines.map((l) => ({ productId: l.item.productId, expected: l.expected, good: l.good, damaged: l.damaged })),
            ordersReReserved: onBoard.map((d) => d.delivery.orderId),
            shortReservations: shortNotes,
          },
        },
        tx,
      );
      if (differences.length) {
        await notify(tx, {
          type: "discrepancy.recorded",
          title: `${differences.length} stock discrepanc${differences.length === 1 ? "y" : "ies"} on ${vehicle.registrationNo}`,
          body: `Return ${ret.number}: ${[shortValue ? `${formatMoney(round2(shortValue))} missing` : "", overValue ? `${formatMoney(round2(overValue))} extra` : ""].filter(Boolean).join(", ") || "count differs"} — needs a decision`,
          href: "/returns/discrepancies",
          to: { permission: "reports.financial", teamId: ret.teamId },
          actor: user,
        });
      }
      message = `${ret.number} checked — ${vehicle.registrationNo} is empty.${differences.length ? ` ${differences.length} discrepanc${differences.length === 1 ? "y" : "ies"} recorded.` : " Everything matched."}`;
    });
  } catch (error) {
    return fail(error);
  }
  refresh(id, vehicleId);
  return { status: "success", message };
}

/** Reserves warehouse stock for an order as far as it's available; returns what fell short. */
async function reserveWhatIsAvailable(tx: Transaction, lines: { productId: string; quantity: number }[]) {
  const short: string[] = [];
  for (const l of [...lines].sort((a, b) => a.productId.localeCompare(b.productId))) {
    await tx.insert(schema.warehouseStock).values({ productId: l.productId }).onConflictDoNothing();
    const [row] = await tx
      .select({ onHand: schema.warehouseStock.onHand, reserved: schema.warehouseStock.reserved, name: schema.products.name, unit: schema.products.unit })
      .from(schema.warehouseStock)
      .innerJoin(schema.products, eq(schema.products.id, schema.warehouseStock.productId))
      .where(eq(schema.warehouseStock.productId, l.productId))
      .for("update", { of: schema.warehouseStock });
    const take = Math.min(l.quantity, Math.max(0, roundQty(row.onHand - row.reserved)));
    await tx.update(schema.warehouseStock).set({ reserved: roundQty(row.reserved + take) }).where(eq(schema.warehouseStock.productId, l.productId));
    if (take < l.quantity) short.push(`${row.name} ${formatQty(roundQty(l.quantity - take), row.unit)}`);
  }
  return short;
}

export async function cancelReturn(id: string): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const db = await getDb();
  const result = await db.transaction(async (tx): Promise<FormState> => {
    const [ret] = await tx.select().from(schema.vehicleReturns).where(eq(schema.vehicleReturns.id, id)).for("update");
    if (!ret) return { status: "error", message: "This return no longer exists." };
    if (ret.status !== "pending") return { status: "error", message: "This return was already checked." };
    if (!(await canReturnFor(user, ret.teamId, tx))) return { status: "error", message: "You can only cancel your own team's return." };
    await tx.update(schema.vehicleReturns).set({ status: "cancelled", checkedById: user.id, checkedByName: user.fullName, checkedAt: new Date() }).where(eq(schema.vehicleReturns.id, id));
    await audit({ actor: actorOf(user), action: "return.cancel", entityType: "return", entityId: id, summary: `Cancelled return ${ret.number}` }, tx);
    return { status: "success", message: `${ret.number} cancelled. The stock is still on the vehicle.` };
  });
  if (result.status === "success") refresh(id);
  return result;
}

/* ---------------- Discrepancies ---------------- */

export async function resolveDiscrepancy(id: string, resolution: string, noteInput: string, responsibleId: string): Promise<FormState> {
  const auth = await authorizeAction("returns.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!(resolution in DISCREPANCY_RESOLUTIONS)) return { status: "error", message: "Choose how it was resolved." };
  const note = String(noteInput ?? "").trim().slice(0, 500) || null;
  const db = await getDb();
  let message = "";
  try {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ discrepancy: schema.stockDiscrepancies, name: schema.products.name, unit: schema.products.unit })
        .from(schema.stockDiscrepancies)
        .innerJoin(schema.products, eq(schema.products.id, schema.stockDiscrepancies.productId))
        .where(eq(schema.stockDiscrepancies.id, id))
        .for("update", { of: schema.stockDiscrepancies });
      if (!row) throw new ReturnError("This discrepancy no longer exists.");
      const dsc = row.discrepancy;
      if (dsc.resolvedAt) throw new ReturnError("Already resolved.");
      const shortage = dsc.quantity < 0;
      const r = resolution as DiscrepancyResolution;
      if (r === "accepted" && shortage) throw new ReturnError("Missing stock can't be “accepted” — write it off, charge someone, or record it as found.");
      if (r !== "accepted" && !shortage) throw new ReturnError("A surplus can only be accepted into stock.");
      const responsible = UUID_RE.test(responsibleId) ? responsibleId : dsc.responsibleEmployeeId;
      if (r === "charge_employee" && !responsible) throw new ReturnError("Choose the employee to charge.");
      if (r === "write_off" && !note) throw new ReturnError("Give a reason for writing it off.");

      if (r === "found_later") {
        await postMovement(tx, {
          productId: dsc.productId,
          type: "transfer_in",
          quantity: -dsc.quantity,
          reference: { type: "discrepancy", id, number: dsc.number },
          note: `Found later${note ? `: ${note}` : ""}`,
          actor: user,
        });
      }
      await tx
        .update(schema.stockDiscrepancies)
        .set({ resolution: r, resolutionNote: note, responsibleEmployeeId: responsible, resolvedById: user.id, resolvedByName: user.fullName, resolvedAt: new Date() })
        .where(eq(schema.stockDiscrepancies.id, id));
      await audit(
        {
          actor: actorOf(user),
          action: "discrepancy.resolve",
          entityType: "discrepancy",
          entityId: id,
          summary: `${dsc.number} (${row.name} ${dsc.quantity > 0 ? "+" : "−"}${formatQty(Math.abs(dsc.quantity), row.unit)}, ${formatMoney(Math.abs(dsc.value))}): ${DISCREPANCY_RESOLUTIONS[r].label}`,
          metadata: { resolution: r, note, responsibleEmployeeId: responsible },
        },
        tx,
      );
      message = `${dsc.number}: ${DISCREPANCY_RESOLUTIONS[r].label.toLowerCase()}.${r === "found_later" ? " The stock is back in the warehouse." : ""}`;
    });
  } catch (error) {
    return fail(error);
  }
  refresh();
  invalidate("deliveries", "stock", "orders", "money", "notifications");
  revalidatePath("/returns/discrepancies");
  return { status: "success", message };
}
