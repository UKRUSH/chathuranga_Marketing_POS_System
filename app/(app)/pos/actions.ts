"use server";

import { randomBytes } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { verifySupervisor } from "@/lib/auth/supervisor";
import { getMyTeam } from "@/lib/data/delivery";
import { getDb, schema, type Transaction } from "@/lib/db";
import { formatMoney, todayIso } from "@/lib/format";
import { postMovement, StockError } from "@/lib/inventory";
import { assertCreditLimit, createPayment, PaymentError, salePayments } from "@/lib/payments";
import { formatPhone } from "@/lib/phone";
import { lineFloor, round2, saleTotals } from "@/lib/pos-pricing";
import { formatQty, parseMoney, parseQuantity, roundQty } from "@/lib/products";
import { getPosSettings } from "@/lib/settings";
import type { FormState } from "@/lib/validation";
import { postVehicleMovement } from "@/lib/vehicle-stock";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class SaleError extends Error {}

function refresh(vehicleId: string | null, saleId?: string) {
  invalidate("money", "stock", "customers", "notifications");
  revalidatePath("/pos", "layout");
  revalidatePath("/sales", "layout");
  revalidatePath("/customers", "layout");
  revalidatePath("/dashboard");
  if (vehicleId) {
    revalidatePath("/vehicles", "layout");
    revalidatePath("/teams", "layout");
    revalidatePath(`/vehicles/${vehicleId}/stock`);
  } else {
    revalidatePath("/counter-sale");
    revalidatePath("/inventory", "layout");
  }
  if (saleId) revalidatePath(`/sales/${saleId}`);
}

/** The vehicle a user may sell from: their team's, or (Admin, not in a team) any team's. */
async function sellingVehicle(user: CurrentUser, vehicleId: string) {
  const db = await getDb();
  const [row] = await db
    .select({ teamId: schema.teams.id, teamName: schema.teams.name, teamActive: schema.teams.isActive, registrationNo: schema.vehicles.registrationNo })
    .from(schema.teams)
    .innerJoin(schema.vehicles, eq(schema.vehicles.id, schema.teams.vehicleId))
    .where(eq(schema.vehicles.id, vehicleId));
  if (!row?.teamActive) return null;
  const mine = await getMyTeam(user);
  if (mine) return mine.teamId === row.teamId ? row : null;
  return can(user.role, "delivery.manage") ? row : null;
}

/* ------------------------------------------------------------------ */
/* Sell                                                                */
/* ------------------------------------------------------------------ */

export type SaleInput = {
  /** Null = office counter sale from warehouse stock (needs "counter.sell"). */
  vehicleId: string | null;
  customerId: string | null;
  walkInName: string;
  lines: { productId: string; quantity: string; unitPrice: string; discount: string }[];
  saleDiscount: string;
  /** How the paid part is paid. "credit" = nothing now, all on the customer's account. */
  paymentMethod: "cash" | "card" | "credit";
  /** Cash: what the customer handed over (blank = exact). */
  cashReceived: string;
  /** Card: amount charged (blank = the total). */
  cardAmount?: string;
  cardReference?: string;
  /** The customer agreed to put the unpaid rest on their account. */
  restOnAccount?: boolean;
  notes: string;
  approval?: { username: string; password: string } | null;
};

/**
 * Completes a sale in one transaction: prices and discounts are checked again here, every product
 * row is locked, nothing held for orders can be sold, and the stock leaves the vehicle — or, for
 * an office counter sale (no vehicle), the warehouse. A discount over the seller's limit needs a
 * team leader (counter sales: an admin). Returns `data.code = "approval"` when that approval is missing.
 */
export async function completeSale(input: SaleInput): Promise<FormState> {
  const counter = input.vehicleId == null;
  const auth = await authorizeAction(counter ? "counter.sell" : "pos.use");
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  let vehicle: Awaited<ReturnType<typeof sellingVehicle>> = null;
  if (input.vehicleId != null) {
    if (!UUID_RE.test(String(input.vehicleId))) return { status: "error", message: "Choose the vehicle you're selling from." };
    vehicle = await sellingVehicle(user, input.vehicleId);
    if (!vehicle) return { status: "error", message: "You can only sell from your own team's vehicle." };
  }
  const vehicleId = vehicle ? input.vehicleId : null;
  const approverName = counter ? "an admin" : "your team leader";

  const raw = Array.isArray(input.lines) ? input.lines : [];
  if (!raw.length) return { status: "error", message: "The cart is empty." };
  if (raw.length > 100) return { status: "error", message: "At most 100 products per sale." };

  const db = await getDb();
  const ids = raw.map((l) => String(l.productId)).filter((id) => UUID_RE.test(id));
  const products = ids.length
    ? await db
        .select({
          id: schema.products.id,
          name: schema.products.name,
          sku: schema.products.sku,
          unit: schema.products.unit,
          sellingPrice: schema.products.sellingPrice,
          minSellingPrice: schema.products.minSellingPrice,
          costPrice: schema.products.costPrice,
          isActive: schema.products.isActive,
          avgCost: schema.warehouseStock.avgCost,
        })
        .from(schema.products)
        .leftJoin(schema.warehouseStock, eq(schema.warehouseStock.productId, schema.products.id))
        .where(inArray(schema.products.id, ids))
    : [];
  const byId = new Map(products.map((p) => [p.id, p]));

  // ---- prices & discounts ----
  const errors: string[] = [];
  const seen = new Set<string>();
  const lines: {
    productId: string;
    productName: string;
    sku: string;
    unit: string;
    quantity: number;
    unitPrice: number;
    discount: number;
    lineTotal: number;
    unitCost: number;
    sellingPrice: number;
    minSellingPrice: number | null;
  }[] = [];
  for (const [i, l] of raw.entries()) {
    const p = byId.get(String(l.productId));
    if (!p) {
      errors.push(`Line ${i + 1}: product not found.`);
      continue;
    }
    const label = `"${p.name}"`;
    if (!p.isActive) {
      errors.push(`${label} is no longer sold.`);
      continue;
    }
    if (seen.has(p.id)) {
      errors.push(`${label} is in the cart twice.`);
      continue;
    }
    seen.add(p.id);
    const quantity = parseQuantity(String(l.quantity ?? ""), p.unit);
    const unitPrice = parseMoney(String(l.unitPrice ?? ""));
    const discountText = String(l.discount ?? "").trim();
    const discount = discountText === "" ? 0 : parseMoney(discountText);
    if (Number.isNaN(quantity) || quantity <= 0) {
      errors.push(`${label}: enter a quantity.`);
      continue;
    }
    if (Number.isNaN(unitPrice) || unitPrice <= 0) {
      errors.push(`${label}: enter a valid price.`);
      continue;
    }
    const gross = round2(quantity * unitPrice);
    if (Number.isNaN(discount) || discount < 0 || discount > gross) {
      errors.push(`${label}: the discount can't be more than ${formatMoney(gross)}.`);
      continue;
    }
    const lineTotal = round2(gross - discount);
    const floor = lineFloor({ quantity, sellingPrice: p.sellingPrice, minSellingPrice: p.minSellingPrice });
    if (lineTotal < floor) {
      errors.push(
        p.minSellingPrice == null
          ? `${label} can't be discounted (no lowest price set).`
          : `${label}: below the lowest allowed price of ${formatMoney(p.minSellingPrice)} each.`,
      );
      continue;
    }
    lines.push({
      productId: p.id,
      productName: p.name,
      sku: p.sku,
      unit: p.unit,
      quantity,
      unitPrice,
      discount: round2(discount),
      lineTotal,
      unitCost: p.avgCost && p.avgCost > 0 ? p.avgCost : p.costPrice,
      sellingPrice: p.sellingPrice,
      minSellingPrice: p.minSellingPrice,
    });
  }
  if (errors.length) return { status: "error", message: errors.join(" ") };

  const saleDiscountText = String(input.saleDiscount ?? "").trim();
  const saleDiscount = saleDiscountText === "" ? 0 : parseMoney(saleDiscountText);
  if (Number.isNaN(saleDiscount) || saleDiscount < 0) return { status: "error", message: "Enter a valid sale discount." };
  const totals = saleTotals(lines, round2(saleDiscount));
  if (totals.total < totals.floorTotal) {
    return { status: "error", message: `Too much discount: this sale can't go below ${formatMoney(totals.floorTotal)} (lowest allowed prices).` };
  }

  // ---- customer & payment ----
  let customer: { id: string; name: string; phone: string } | null = null;
  if (input.customerId) {
    if (!UUID_RE.test(input.customerId)) return { status: "error", message: "Choose a valid customer." };
    const [c] = await db
      .select({ id: schema.customers.id, name: schema.customers.name, businessName: schema.customers.businessName, phone: schema.customers.phone, isActive: schema.customers.isActive })
      .from(schema.customers)
      .where(eq(schema.customers.id, input.customerId));
    if (!c) return { status: "error", message: "That customer no longer exists." };
    if (!c.isActive) return { status: "error", message: `${c.businessName ?? c.name} is deactivated.` };
    customer = { id: c.id, name: c.businessName ?? c.name, phone: c.phone };
  }
  const method = input.paymentMethod === "credit" ? "credit" : input.paymentMethod === "card" ? "card" : "cash";
  if (method === "credit" && !customer) return { status: "error", message: "Sales on account need a registered customer." };
  let cashReceived: number | null = null;
  let changeGiven: number | null = null;
  let paidNow = 0;
  if (method === "cash") {
    const text = String(input.cashReceived ?? "").trim();
    cashReceived = text === "" ? totals.total : parseMoney(text);
    if (Number.isNaN(cashReceived) || cashReceived < 0) return { status: "error", message: "Enter the cash received." };
    paidNow = round2(Math.min(cashReceived, totals.total));
    changeGiven = round2(Math.max(0, cashReceived - totals.total));
  } else if (method === "card") {
    const text = String(input.cardAmount ?? "").trim();
    paidNow = text === "" ? totals.total : parseMoney(text);
    if (Number.isNaN(paidNow) || paidNow <= 0) return { status: "error", message: "Enter the amount charged to the card." };
    if (paidNow > totals.total + 0.005) return { status: "error", message: `The card can't be charged more than ${formatMoney(totals.total)}.` };
  }
  const onAccount = round2(totals.total - paidNow);
  if (onAccount > 0.005) {
    if (!customer) return { status: "error", message: `${formatMoney(onAccount)} short — a walk-in customer must pay the full amount.` };
    if (method !== "credit" && !input.restOnAccount) {
      return { status: "error", message: `${formatMoney(onAccount)} is unpaid. Tick "put the rest on the account" or collect the full amount.` };
    }
  }

  // ---- discount authorisation ----
  const settings = await getPosSettings();
  let approver: { id: string; fullName: string } | null = null;
  const overLimit = totals.discountPercent > settings.repDiscountLimitPercent;
  if (overLimit) {
    if (can(user.role, "discounts.authorize")) approver = { id: user.id, fullName: user.fullName };
    else {
      if (!input.approval?.username) {
        return {
          status: "error",
          message: `A ${totals.discountPercent}% discount is over your ${settings.repDiscountLimitPercent}% limit — ${approverName} must approve it.`,
          data: { code: "approval" },
        };
      }
      const check = await verifySupervisor(input.approval, vehicle?.teamId ?? null, `a ${totals.discountPercent}% discount`);
      if (!check.ok) return { status: "error", message: check.error, data: { code: "approval" } };
      approver = check.user;
    }
  }

  const notes = String(input.notes ?? "").trim().slice(0, 500) || null;
  const walkIn = String(input.walkInName ?? "").trim().slice(0, 80);
  let saleId = "";
  try {
    saleId = await db.transaction(async (tx) => {
      if (vehicleId) {
        const [pendingReturn] = await tx
          .select({ number: schema.vehicleReturns.number })
          .from(schema.vehicleReturns)
          .where(and(eq(schema.vehicleReturns.vehicleId, vehicleId), eq(schema.vehicleReturns.status, "pending")));
        if (pendingReturn) throw new SaleError(`The end-of-day return ${pendingReturn.number} is being checked — no more sales from this vehicle today.`);
      }

      // Lock every product row first and check free stock, so a refused sale doesn't use up an invoice number.
      const sorted = [...lines].sort((a, b) => a.productId.localeCompare(b.productId));
      const productIds = sorted.map((l) => l.productId);
      const stock = vehicleId
        ? await tx
            .select({ productId: schema.vehicleStock.productId, onHand: schema.vehicleStock.onHand, reserved: schema.vehicleStock.reserved })
            .from(schema.vehicleStock)
            .where(and(eq(schema.vehicleStock.vehicleId, vehicleId), inArray(schema.vehicleStock.productId, productIds)))
            .orderBy(asc(schema.vehicleStock.productId))
            .for("update")
        : await tx
            .select({ productId: schema.warehouseStock.productId, onHand: schema.warehouseStock.onHand, reserved: schema.warehouseStock.reserved })
            .from(schema.warehouseStock)
            .where(inArray(schema.warehouseStock.productId, productIds))
            .orderBy(asc(schema.warehouseStock.productId))
            .for("update");
      const place = vehicle ? `on ${vehicle.registrationNo}` : "in the warehouse";
      const free = new Map(stock.map((r) => [r.productId, roundQty(r.onHand - r.reserved)]));
      const short = sorted
        .filter((l) => (free.get(l.productId) ?? 0) < l.quantity)
        .map((l) => `"${l.productName}" — only ${formatQty(Math.max(0, free.get(l.productId) ?? 0), l.unit)} free ${place}`);
      if (short.length) throw new StockError(`Not enough stock: ${short.join("; ")}.`);

      const number = await nextInvoiceNumber(tx);
      const costTotal = round2(lines.reduce((s, l) => s + l.quantity * l.unitCost, 0));
      const [sale] = await tx
        .insert(schema.sales)
        .values({
          number,
          vehicleId,
          teamId: vehicle?.teamId ?? null,
          sellerId: user.id,
          sellerName: user.fullName,
          customerId: customer?.id ?? null,
          customerName: customer?.name ?? (walkIn || "Walk-in customer"),
          customerPhone: customer?.phone ?? null,
          paymentMethod: onAccount > 0.005 ? "credit" : method,
          paidAtSale: paidNow,
          subtotal: totals.subtotal,
          lineDiscountTotal: totals.lineDiscountTotal,
          saleDiscount: round2(saleDiscount),
          total: totals.total,
          discountPercent: totals.discountPercent,
          costTotal,
          cashReceived,
          changeGiven,
          notes,
          publicToken: randomBytes(18).toString("base64url"),
        })
        .returning({ id: schema.sales.id });
      await tx.insert(schema.saleItems).values(
        lines.map((l) => ({
          saleId: sale.id,
          productId: l.productId,
          productName: l.productName,
          sku: l.sku,
          unit: l.unit,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discount: l.discount,
          lineTotal: l.lineTotal,
          unitCost: l.unitCost,
        })),
      );
      for (const l of sorted) {
        const movement = {
          productId: l.productId,
          type: "sale" as const,
          quantity: -l.quantity,
          reference: { type: "sale", id: sale.id, number },
          note: customer?.name ?? (walkIn || null),
          actor: user,
        };
        if (vehicleId) await postVehicleMovement(tx, { ...movement, vehicleId });
        else await postMovement(tx, movement);
      }
      if (customer && onAccount > 0.005) await assertCreditLimit(tx, customer.id, onAccount);
      if (paidNow > 0) {
        await createPayment(tx, {
          customerId: customer?.id ?? null,
          method: method === "card" ? "card" : "cash",
          amount: paidNow,
          // Counter takings are received at the office, so there's no cash hand-over.
          source: counter ? "office" : "pos",
          collector: user,
          teamId: vehicle?.teamId ?? null,
          vehicleId,
          referenceNo: method === "card" ? String(input.cardReference ?? "").trim().slice(0, 60) || null : null,
          allocations: [{ saleId: sale.id, amount: paidNow }],
        });
      }
      if (approver) {
        await tx.insert(schema.discountApprovals).values({
          saleId: sale.id,
          sellerId: user.id,
          approvedById: approver.id,
          approvedByName: approver.fullName,
          discountAmount: totals.discountAmount,
          discountPercent: totals.discountPercent,
          limitPercent: settings.repDiscountLimitPercent,
        });
      }
      await audit(
        {
          actor: actorOf(user),
          action: "sale.create",
          entityType: "sale",
          entityId: sale.id,
          summary: `Sold ${number} to ${customer?.name ?? (walkIn || "a walk-in customer")} for ${formatMoney(totals.total)} (${
            onAccount > 0.005 ? `${paidNow > 0 ? `${formatMoney(paidNow)} ${method} + ` : ""}${formatMoney(onAccount)} on account` : method
          }) ${vehicle ? `from ${vehicle.registrationNo}` : "at the office counter"}${
            approver ? ` — ${totals.discountPercent}% discount approved by ${approver.fullName}` : ""
          }`,
          metadata: { counter, total: totals.total, discountPercent: totals.discountPercent, lines: lines.length, approvedBy: approver?.id ?? null, customerPhone: customer ? formatPhone(customer.phone) : null },
        },
        tx,
      );
      return sale.id;
    });
  } catch (error) {
    if (error instanceof SaleError || error instanceof StockError || error instanceof PaymentError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(vehicleId, saleId);
  return { status: "success", message: "Sale complete.", data: { saleId } };
}

async function nextInvoiceNumber(tx: Transaction) {
  const result = await tx.execute<{ n: string }>(sql.raw(`select nextval('invoice_seq')::text as n`));
  return `INV-${todayIso().slice(0, 4)}-${result.rows[0].n.padStart(6, "0")}`;
}

/* ------------------------------------------------------------------ */
/* Void                                                                */
/* ------------------------------------------------------------------ */

/**
 * Voids a sale made today and puts its goods back on the vehicle. Needs a reason and the team
 * leader's approval (a team leader or admin voiding approves it themselves). Not possible once
 * the vehicle's end-of-day return has been counted.
 */
export async function voidSale(id: string, reasonInput: string, approval?: { username: string; password: string } | null): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  const user = auth.user;
  if (!can(user.role, "pos.use") && !can(user.role, "discounts.authorize") && !can(user.role, "counter.sell")) {
    return { status: "error", message: "You don't have permission to do this." };
  }
  const reason = String(reasonInput ?? "").trim();
  if (reason.length < 3) return { status: "error", message: "Give a reason for voiding." };
  if (!UUID_RE.test(id)) return { status: "error", message: "Sale not found." };
  const db = await getDb();
  const [sale] = await db.select().from(schema.sales).where(eq(schema.sales.id, id));
  if (!sale) return { status: "error", message: "Sale not found." };

  // Who may ask: the seller, the team (leader) or an admin. Counter sales: the seller or an admin.
  const counter = sale.vehicleId == null;
  const admin = can(user.role, "users.manage");
  const mine = await getMyTeam(user);
  const ownTeam = sale.teamId != null && mine?.teamId === sale.teamId;
  const allowed = counter
    ? admin || (can(user.role, "counter.sell") && sale.sellerId === user.id)
    : (can(user.role, "pos.use") || can(user.role, "discounts.authorize")) && (sale.sellerId === user.id || ownTeam || admin);
  if (!allowed) return { status: "error", message: counter ? "You can only void your own counter sales." : "You can only void your own team's sales." };

  let approver: { id: string; fullName: string };
  if (can(user.role, "discounts.authorize") && (admin || (ownTeam && mine?.role === "leader"))) {
    approver = { id: user.id, fullName: user.fullName };
  } else {
    if (!approval?.username) {
      return { status: "error", message: `${counter ? "An admin" : "Your team leader"} must approve voiding this sale.`, data: { code: "approval" } };
    }
    const check = await verifySupervisor(approval, sale.teamId, `voiding ${sale.number}`);
    if (!check.ok) return { status: "error", message: check.error, data: { code: "approval" } };
    approver = check.user;
  }

  try {
    await db.transaction(async (tx) => {
      const [locked] = await tx.select().from(schema.sales).where(eq(schema.sales.id, id)).for("update");
      if (locked.status !== "completed") throw new SaleError("This sale is already voided.");
      const saleDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(locked.createdAt);
      if (saleDay !== todayIso()) throw new SaleError("Only today's sales can be voided. Older sales are handled as customer returns (Part 8).");
      const [returnAfter] = !locked.vehicleId ? [] : await tx
        .select({ number: schema.vehicleReturns.number, status: schema.vehicleReturns.status })
        .from(schema.vehicleReturns)
        .where(
          and(
            eq(schema.vehicleReturns.vehicleId, locked.vehicleId),
            sql`(${schema.vehicleReturns.status} = 'pending' or (${schema.vehicleReturns.status} = 'posted' and ${schema.vehicleReturns.checkedAt} > ${locked.createdAt}))`,
          ),
        );
      if (returnAfter) {
        throw new SaleError(
          returnAfter.status === "pending"
            ? `The vehicle's return ${returnAfter.number} is being checked — cancel it first, then void.`
            : `The vehicle's stock was already returned (${returnAfter.number}). Handle this as a customer return (Part 8).`,
        );
      }
      // The till payment is handed back with the void; anything paid later must be refunded instead.
      for (const { payment } of await salePayments(tx, id)) {
        // A counter sale's till payment was written in the sale's own transaction (same now()).
        const tillPayment = locked.vehicleId ? payment.source === "pos" : payment.source === "office" && payment.createdAt.getTime() === locked.createdAt.getTime();
        if (!tillPayment) throw new SaleError(`Payment ${payment.number} was recorded against this invoice later — refund it instead of voiding.`);
        if (payment.handoverId) throw new SaleError(`Its cash is already in hand-over — refund the customer instead of voiding.`);
        await tx.update(schema.payments).set({ status: "voided", verificationNote: `Sale ${locked.number} voided` }).where(eq(schema.payments.id, payment.id));
      }
      const items = await tx.select().from(schema.saleItems).where(eq(schema.saleItems.saleId, id));
      for (const item of [...items].sort((a, b) => a.productId.localeCompare(b.productId))) {
        const movement = {
          productId: item.productId,
          type: "sale_void" as const,
          quantity: item.quantity,
          reference: { type: "sale", id, number: locked.number },
          note: `Voided: ${reason.slice(0, 200)}`,
          actor: user,
        };
        if (locked.vehicleId) await postVehicleMovement(tx, { ...movement, vehicleId: locked.vehicleId });
        else await postMovement(tx, movement);
      }
      const now = new Date();
      await tx
        .update(schema.sales)
        .set({ status: "voided", voidedAt: now, voidedById: user.id, voidedByName: user.fullName, voidReason: reason.slice(0, 500), voidApprovedById: approver.id, voidApprovedByName: approver.fullName })
        .where(eq(schema.sales.id, id));
      await audit(
        {
          actor: actorOf(user),
          action: "sale.void",
          entityType: "sale",
          entityId: id,
          summary: `Voided ${locked.number} (${formatMoney(locked.total)}) — ${reason.slice(0, 200)}; approved by ${approver.fullName}`,
          metadata: { reason, approvedBy: approver.id },
        },
        tx,
      );
    });
  } catch (error) {
    if (error instanceof SaleError || error instanceof StockError) return { status: "error", message: error.message };
    throw error;
  }
  refresh(sale.vehicleId, id);
  invalidate("money", "stock", "customers", "notifications");
  revalidatePath("/payments", "layout");
  return { status: "success", message: `${sale.number} voided — the goods are back ${sale.vehicleId ? "on the vehicle" : "in the warehouse"}.` };
}
