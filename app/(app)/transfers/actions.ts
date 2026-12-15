"use server";

import { and, asc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam } from "@/lib/data/delivery";
import { pickerProductByCode, searchPickerProducts, type PickerProduct } from "@/lib/data/inventory";
import { loadableDeliveriesWhere } from "@/lib/data/vehicle-stock";
import { getDb, schema } from "@/lib/db";
import { formatDate, todayIso } from "@/lib/format";
import { changeReservations, nextDocumentNumber, postMovement, StockError } from "@/lib/inventory";
import { notify } from "@/lib/notifications";
import { parseLines, readLines } from "@/lib/inventory-lines";
import { formatQty, parseQuantity, roundQty } from "@/lib/products";
import type { FormState } from "@/lib/validation";
import { postVehicleMovement } from "@/lib/vehicle-stock";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class LoadingError extends Error {}

function refresh(id?: string, vehicleId?: string) {
  invalidate("deliveries", "stock", "orders", "notifications");
  revalidatePath("/transfers", "layout");
  revalidatePath("/deliveries", "layout");
  revalidatePath("/inventory", "layout");
  revalidatePath("/vehicles", "layout");
  revalidatePath("/orders", "layout");
  revalidatePath("/dashboard");
  if (id) revalidatePath(`/transfers/${id}`);
  if (vehicleId) revalidatePath(`/vehicles/${vehicleId}`);
}

async function canRequestFor(user: CurrentUser, teamId: string) {
  if (!can(user.role, "transfers.request")) return false;
  if (can(user.role, "transfers.approve")) return true;
  return (await getMyTeam(user))?.teamId === teamId;
}

/* ---------------- Product picker (team leaders don't have inventory.view) ---------------- */

export async function searchLoadProducts(q: string): Promise<PickerProduct[]> {
  const auth = await authorizeAction("transfers.request");
  if (!auth.ok || q.trim().length < 2) return [];
  return searchPickerProducts(q.slice(0, 80));
}

export async function findLoadProduct(code: string): Promise<PickerProduct | null> {
  const auth = await authorizeAction("transfers.request");
  if (!auth.ok || !code.trim()) return null;
  return pickerProductByCode(code.slice(0, 80));
}

/* ---------------- Request ---------------- */

/** A team leader asks for today's stock: the assigned orders' goods plus extra stock to sell. */
export async function requestLoading(teamId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("transfers.request");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!UUID_RE.test(teamId) || !(await canRequestFor(user, teamId))) return { status: "error", message: "You can only request stock for your own team." };

  const loadDate = String(formData.get("loadDate") ?? "");
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 1000) || null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(loadDate)) return { status: "error", fieldErrors: { loadDate: ["Choose the day"] } };
  if (loadDate < todayIso()) return { status: "error", fieldErrors: { loadDate: ["The day can't be in the past"] } };

  const raw = readLines(formData);
  if (raw === null) return { status: "error", message: "The product lines could not be read. Reload and try again." };
  let extras: { productId: string; quantity: number }[] = [];
  if (raw.length) {
    const parsed = await parseLines(raw, { mode: "in", maxLines: 150 });
    if (!parsed.ok) return { status: "error", message: parsed.errors.join(" ") };
    extras = parsed.lines.map((l) => ({ productId: l.productId, quantity: l.quantity }));
  }

  const db = await getDb();
  let id = "";
  try {
    id = await db.transaction(async (tx) => {
      const [team] = await tx
        .select({ team: schema.teams, vehicle: schema.vehicles })
        .from(schema.teams)
        .leftJoin(schema.vehicles, eq(schema.vehicles.id, schema.teams.vehicleId))
        .where(eq(schema.teams.id, teamId))
        .for("update", { of: schema.teams });
      if (!team?.team.isActive) throw new LoadingError("This team is not active.");
      if (!team.vehicle) throw new LoadingError(`${team.team.name} has no vehicle. Ask the office to give it one.`);

      const deliveries = await tx.select({ id: schema.deliveries.id }).from(schema.deliveries).where(loadableDeliveriesWhere(teamId, loadDate));
      const orderLines = deliveries.length
        ? await tx
            .select({ productId: schema.deliveryItems.productId, quantity: schema.deliveryItems.quantity })
            .from(schema.deliveryItems)
            .where(inArray(schema.deliveryItems.deliveryId, deliveries.map((d) => d.id)))
        : [];
      const items = new Map<string, { orderQuantity: number; requestedExtra: number }>();
      for (const l of orderLines) {
        const row = items.get(l.productId) ?? { orderQuantity: 0, requestedExtra: 0 };
        row.orderQuantity = roundQty(row.orderQuantity + l.quantity);
        items.set(l.productId, row);
      }
      for (const x of extras) {
        const row = items.get(x.productId) ?? { orderQuantity: 0, requestedExtra: 0 };
        row.requestedExtra = x.quantity;
        items.set(x.productId, row);
      }
      if (!items.size) throw new LoadingError("Nothing to load: no assigned orders are waiting and no extra stock was added.");

      const number = await nextDocumentNumber(tx, "loading");
      const [created] = await tx
        .insert(schema.stockTransfers)
        .values({ number, vehicleId: team.vehicle.id, teamId, loadDate, notes, requestedById: user.id, requestedByName: user.fullName })
        .returning({ id: schema.stockTransfers.id });
      await tx.insert(schema.stockTransferItems).values([...items.entries()].map(([productId, q]) => ({ transferId: created.id, productId, ...q })));
      if (deliveries.length) await tx.insert(schema.stockTransferDeliveries).values(deliveries.map((d) => ({ transferId: created.id, deliveryId: d.id })));
      await audit(
        {
          actor: actorOf(user),
          action: "transfer.request",
          entityType: "transfer",
          entityId: created.id,
          summary: `${team.team.name} asked to load ${team.vehicle.registrationNo} for ${formatDate(loadDate)} (${number}): ${deliveries.length} order${deliveries.length === 1 ? "" : "s"}, ${extras.length} extra product${extras.length === 1 ? "" : "s"}`,
          metadata: { teamId, vehicleId: team.vehicle.id, deliveries: deliveries.length, extras },
        },
        tx,
      );
      await notify(tx, {
        type: "loading.requested",
        title: `${team.team.name} asks to load ${team.vehicle.registrationNo}`,
        body: `${number} for ${formatDate(loadDate)} · ${deliveries.length} order${deliveries.length === 1 ? "" : "s"}${extras.length ? `, ${extras.length} extra product${extras.length === 1 ? "" : "s"}` : ""} — waiting for approval`,
        href: `/transfers/${created.id}`,
        to: { permission: "transfers.approve" },
        actor: user,
      });
      return created.id;
    });
  } catch (error) {
    if (error instanceof LoadingError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(id);
  redirect(`/transfers/${id}?requested=1`);
}

/* ---------------- Decision (Inventory) ---------------- */

/**
 * Approves a loading and moves the stock in one transaction: the orders' reserved warehouse
 * stock and the approved extra stock leave the warehouse and arrive on the vehicle, where the
 * orders' part stays reserved for them.
 */
export async function approveLoading(id: string, extras: { productId: string; quantity: string }[], note: string): Promise<FormState> {
  const auth = await authorizeAction("transfers.approve");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  const db = await getDb();
  let vehicleId = "";
  let message = "";
  try {
    await db.transaction(async (tx) => {
      const [transfer] = await tx.select().from(schema.stockTransfers).where(eq(schema.stockTransfers.id, id)).for("update");
      if (!transfer) throw new LoadingError("This loading no longer exists.");
      if (transfer.status !== "pending") throw new LoadingError("This loading was already decided. Reload the page.");
      vehicleId = transfer.vehicleId;
      const [team] = await tx.select().from(schema.teams).where(eq(schema.teams.id, transfer.teamId));
      const [vehicle] = await tx.select().from(schema.vehicles).where(eq(schema.vehicles.id, transfer.vehicleId)).for("update");
      if (team.vehicleId !== vehicle.id) throw new LoadingError(`${team.name} no longer uses ${vehicle.registrationNo}. Reject this request and ask for a new one.`);
      if (!vehicle.isActive || vehicle.status === "maintenance") throw new LoadingError(`${vehicle.registrationNo} is ${vehicle.isActive ? "in maintenance" : "deactivated"}.`);
      const [pendingReturn] = await tx
        .select({ number: schema.vehicleReturns.number })
        .from(schema.vehicleReturns)
        .where(and(eq(schema.vehicleReturns.vehicleId, vehicle.id), eq(schema.vehicleReturns.status, "pending")));
      if (pendingReturn) throw new LoadingError(`${vehicle.registrationNo} has a return waiting to be checked (${pendingReturn.number}). Check it first.`);

      // Only deliveries still waiting for this team are loaded (the office may have moved some).
      const linked = await tx
        .select({ delivery: schema.deliveries })
        .from(schema.stockTransferDeliveries)
        .innerJoin(schema.deliveries, eq(schema.deliveries.id, schema.stockTransferDeliveries.deliveryId))
        .where(eq(schema.stockTransferDeliveries.transferId, id))
        .orderBy(asc(schema.deliveries.id))
        .for("update", { of: schema.deliveries });
      const valid = linked.map((l) => l.delivery).filter((d) => d.status === "assigned" && !d.onVehicle && d.teamId === transfer.teamId);
      const dropped = linked.length - valid.length;
      const orderLines = valid.length
        ? await tx.select().from(schema.deliveryItems).where(inArray(schema.deliveryItems.deliveryId, valid.map((d) => d.id)))
        : [];
      const orderQty = new Map<string, number>();
      for (const l of orderLines) orderQty.set(l.productId, roundQty((orderQty.get(l.productId) ?? 0) + l.quantity));

      const items = await tx
        .select({ item: schema.stockTransferItems, name: schema.products.name, unit: schema.products.unit })
        .from(schema.stockTransferItems)
        .innerJoin(schema.products, eq(schema.products.id, schema.stockTransferItems.productId))
        .where(eq(schema.stockTransferItems.transferId, id));
      const given = new Map(extras.map((x) => [String(x.productId), String(x.quantity ?? "")]));
      const errors: string[] = [];
      const plan = items.map(({ item, name, unit }) => {
        const text = given.get(item.productId);
        const extra = text === undefined ? item.requestedExtra : text.trim() === "" ? 0 : parseQuantity(text, unit);
        if (Number.isNaN(extra) || extra < 0) errors.push(`${name}: enter the extra quantity to load (0 for none).`);
        return { item, name, unit, orders: orderQty.get(item.productId) ?? 0, extra: Number.isNaN(extra) ? 0 : extra };
      });
      if (errors.length) throw new LoadingError(errors.join(" "));
      const total = plan.reduce((s, x) => s + x.orders + x.extra, 0);
      if (total <= 0) throw new LoadingError("Nothing left to load — reject the request instead.");

      const ref = { type: "transfer", id, number: transfer.number };
      // Warehouse side: release the orders' reservations, then take everything out.
      await changeReservations(
        tx,
        plan.filter((x) => x.orders > 0).map((x) => ({ productId: x.item.productId, quantity: x.orders })),
        "release",
      );
      for (const x of [...plan].sort((a, b) => a.item.productId.localeCompare(b.item.productId))) {
        const quantity = roundQty(x.orders + x.extra);
        await tx
          .update(schema.stockTransferItems)
          .set({ orderQuantity: x.orders, approvedExtra: x.extra })
          .where(eq(schema.stockTransferItems.id, x.item.id));
        if (quantity <= 0) continue;
        await postMovement(tx, { productId: x.item.productId, type: "transfer_out", quantity: -quantity, reference: ref, note: `Loaded on ${vehicle.registrationNo}`, actor: user });
        await postVehicleMovement(tx, {
          vehicleId: vehicle.id,
          productId: x.item.productId,
          type: "load",
          quantity,
          reservedChange: x.orders,
          reference: ref,
          note: x.orders > 0 ? `${formatQty(x.orders)} for orders` : null,
          actor: user,
        });
      }

      if (valid.length) {
        await tx
          .update(schema.deliveries)
          .set({ onVehicle: true, loadingId: id, vehicleId: vehicle.id, updatedAt: new Date() })
          .where(inArray(schema.deliveries.id, valid.map((d) => d.id)));
        for (const d of valid) {
          const [order] = await tx.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, d.orderId));
          await tx.insert(schema.orderStatusHistory).values({
            orderId: d.orderId,
            fromStatus: order.status,
            toStatus: order.status,
            note: `Loaded on ${vehicle.registrationNo} (${transfer.number})`,
            byId: user.id,
            byName: user.fullName,
          });
        }
      }

      const decisionNote = note.trim().slice(0, 500) || (dropped ? `${dropped} order${dropped === 1 ? " was" : "s were"} no longer with the team and not loaded.` : null);
      await tx
        .update(schema.stockTransfers)
        .set({ status: "posted", decidedById: user.id, decidedByName: user.fullName, decidedAt: new Date(), decisionNote })
        .where(eq(schema.stockTransfers.id, id));
      const changed = plan.filter((x) => x.extra !== x.item.requestedExtra);
      await audit(
        {
          actor: actorOf(user),
          action: "transfer.approve",
          entityType: "transfer",
          entityId: id,
          summary: `Approved loading ${transfer.number}: ${formatQty(total)} units onto ${vehicle.registrationNo} for ${team.name}${changed.length ? ` (${changed.length} quantit${changed.length === 1 ? "y" : "ies"} changed)` : ""}`,
          metadata: {
            lines: plan.map((x) => ({ productId: x.item.productId, orders: x.orders, requestedExtra: x.item.requestedExtra, approvedExtra: x.extra })),
            deliveries: valid.map((d) => d.id),
            dropped,
          },
        },
        tx,
      );
      await notify(tx, {
        type: "loading.approved",
        title: `Loading ${transfer.number} approved`,
        body: `${formatQty(total)} units loaded onto ${vehicle.registrationNo}${changed.length ? ` — ${changed.length} quantit${changed.length === 1 ? "y was" : "ies were"} changed` : ""}${decisionNote ? `. ${decisionNote}` : ""}`,
        href: `/transfers/${id}`,
        to: { teamId: transfer.teamId },
        actor: user,
      });
      message = `${transfer.number} loaded onto ${vehicle.registrationNo}.${dropped ? ` ${dropped} order${dropped === 1 ? " was" : "s were"} no longer with the team and left out.` : ""}`;
    });
  } catch (error) {
    if (error instanceof LoadingError || error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(id, vehicleId);
  return { status: "success", message };
}

export async function rejectLoading(id: string, note: string): Promise<FormState> {
  const auth = await authorizeAction("transfers.approve");
  if (!auth.ok) return { status: "error", message: auth.error };
  const reason = note.trim();
  if (reason.length < 3) return { status: "error", message: "Say why the request is rejected." };
  return closeLoading(id, auth.user, "rejected", reason.slice(0, 500));
}

export async function cancelLoading(id: string): Promise<FormState> {
  const auth = await authorizeAction("transfers.request");
  if (!auth.ok) return { status: "error", message: auth.error };
  return closeLoading(id, auth.user, "cancelled", null);
}

async function closeLoading(id: string, user: CurrentUser, status: "rejected" | "cancelled", note: string | null): Promise<FormState> {
  const db = await getDb();
  const result = await db.transaction(async (tx): Promise<FormState> => {
    const [transfer] = await tx.select().from(schema.stockTransfers).where(eq(schema.stockTransfers.id, id)).for("update");
    if (!transfer) return { status: "error", message: "This loading no longer exists." };
    if (transfer.status !== "pending") return { status: "error", message: "This loading was already decided." };
    if (status === "cancelled" && !(await canRequestForTx(user, transfer.teamId, tx))) return { status: "error", message: "You can only cancel your own team's requests." };
    await tx
      .update(schema.stockTransfers)
      .set({ status, decidedById: user.id, decidedByName: user.fullName, decidedAt: new Date(), decisionNote: note })
      .where(eq(schema.stockTransfers.id, id));
    await audit(
      {
        actor: actorOf(user),
        action: status === "rejected" ? "transfer.reject" : "transfer.cancel",
        entityType: "transfer",
        entityId: id,
        summary: `${status === "rejected" ? "Rejected" : "Cancelled"} loading request ${transfer.number}${note ? `: ${note}` : ""}`,
      },
      tx,
    );
    if (status === "rejected") {
      await notify(tx, {
        type: "loading.rejected",
        title: `Loading request ${transfer.number} rejected`,
        body: note,
        href: `/transfers/${id}`,
        to: { teamId: transfer.teamId },
        actor: user,
      });
    }
    return { status: "success", message: `${transfer.number} ${status}.` };
  });
  if (result.status === "success") refresh(id);
  return result;
}

async function canRequestForTx(user: CurrentUser, teamId: string, tx: Parameters<typeof getMyTeam>[1]) {
  if (can(user.role, "transfers.approve")) return true;
  return (await getMyTeam(user, tx))?.teamId === teamId;
}
