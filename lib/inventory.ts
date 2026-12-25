import "server-only";
import { eq, sql } from "drizzle-orm";
import { schema, type Database, type Transaction } from "@/lib/db";
import type { StockMovementType } from "@/lib/db/schema";
import { notify } from "@/lib/notifications";
import { formatQty, roundQty } from "@/lib/products";
import { MAX_UNIT_SERIAL } from "@/lib/unit-barcodes";

/**
 * The only way stock changes. Each call:
 *   1. locks the product's warehouse_stock row (SELECT … FOR UPDATE), creating it if needed,
 *   2. checks the result can't go negative (and won't eat stock reserved for orders),
 *   3. updates the balance (and the weighted average cost for receipts),
 *   4. appends a row to the stock_movements ledger with the running balance.
 * Always call it inside a transaction together with the document that caused it.
 */

export class StockError extends Error {}

export type MovementInput = {
  productId: string;
  type: StockMovementType;
  /** Signed change to sellable on-hand stock. */
  quantity: number;
  /** Signed change to the damaged bucket. */
  damagedQuantity?: number;
  /** Cost per unit for receipts (updates the average cost). */
  unitCost?: number;
  reference?: { type: string; id: string; number: string };
  note?: string | null;
  actor: { id: string; fullName: string };
  /** Deliveries consume stock that was reserved for them; everything else must leave reservations intact. */
  consumesReservation?: boolean;
};

export async function postMovement(tx: Transaction | Database, input: MovementInput) {
  const quantity = roundQty(input.quantity);
  const damagedChange = roundQty(input.damagedQuantity ?? 0);

  await tx.insert(schema.warehouseStock).values({ productId: input.productId }).onConflictDoNothing();
  const [current] = await tx
    .select({
      onHand: schema.warehouseStock.onHand,
      reserved: schema.warehouseStock.reserved,
      damaged: schema.warehouseStock.damaged,
      avgCost: schema.warehouseStock.avgCost,
      productName: schema.products.name,
      unit: schema.products.unit,
      costPrice: schema.products.costPrice,
      reorderLevel: schema.products.reorderLevel,
      isActive: schema.products.isActive,
    })
    .from(schema.warehouseStock)
    .innerJoin(schema.products, eq(schema.products.id, schema.warehouseStock.productId))
    .where(eq(schema.warehouseStock.productId, input.productId))
    .for("update", { of: schema.warehouseStock });

  const onHand = roundQty(current.onHand + quantity);
  const damaged = roundQty(current.damaged + damagedChange);

  if (onHand < 0) {
    throw new StockError(
      `Not enough stock of "${current.productName}": ${formatQty(current.onHand, current.unit)} on hand, ${formatQty(-quantity, current.unit)} needed.`,
    );
  }
  if (damaged < 0) {
    throw new StockError(
      `Only ${formatQty(current.damaged, current.unit)} of "${current.productName}" is in damaged stock.`,
    );
  }
  if (quantity < 0 && !input.consumesReservation && onHand < current.reserved) {
    throw new StockError(
      `"${current.productName}": ${formatQty(current.reserved, current.unit)} is reserved for confirmed orders, so only ${formatQty(
        roundQty(current.onHand - current.reserved),
        current.unit,
      )} can be taken out.`,
    );
  }

  // Stock that arrived without a purchase cost (opening stock, found items) is valued at the
  // product's cost price, so stock value and later averages aren't distorted by zeros.
  const knownCost = current.avgCost > 0 ? current.avgCost : current.costPrice;
  let avgCost = current.avgCost;
  if (input.type === "receipt" && quantity > 0 && input.unitCost != null) {
    avgCost =
      current.onHand <= 0
        ? input.unitCost
        : (current.onHand * knownCost + quantity * input.unitCost) / (current.onHand + quantity);
    avgCost = Math.round(avgCost * 10000) / 10000;
  } else if (quantity > 0 && current.avgCost === 0) {
    avgCost = current.costPrice;
  }

  await tx
    .update(schema.warehouseStock)
    .set({ onHand, damaged, avgCost, lastMovementAt: sql`now()` })
    .where(eq(schema.warehouseStock.productId, input.productId));

  await tx.insert(schema.stockMovements).values({
    productId: input.productId,
    type: input.type,
    quantity,
    damagedQuantity: damagedChange,
    balanceAfter: onHand,
    damagedAfter: damaged,
    unitCost: input.unitCost ?? null,
    referenceType: input.reference?.type ?? null,
    referenceId: input.reference?.id ?? null,
    referenceNumber: input.reference?.number ?? null,
    note: input.note ?? null,
    createdById: input.actor.id,
    createdByName: input.actor.fullName,
  });

  // Deliveries take out stock that was reserved for them, so what's available doesn't change.
  if (!input.consumesReservation) {
    await alertIfLow(tx, { ...current, productId: input.productId }, current.onHand - current.reserved, onHand - current.reserved);
  }

  return { onHand, damaged, reserved: current.reserved };
}

/** Notifies Inventory when a product's available stock drops to its alert level or runs out. */
async function alertIfLow(
  tx: Transaction | Database,
  p: { productId: string; productName: string; unit: string; reorderLevel: number; isActive: boolean },
  before: number,
  after: number,
) {
  if (!p.isActive || !(p.reorderLevel > 0)) return;
  const level = (available: number) => (available <= 0 ? 2 : available <= p.reorderLevel ? 1 : 0);
  if (level(roundQty(after)) <= level(roundQty(before))) return;
  const out = level(roundQty(after)) === 2;
  await notify(tx, {
    type: out ? "stock.out" : "stock.low",
    title: out ? `${p.productName} is out of stock` : `${p.productName} is running low`,
    body: `${formatQty(Math.max(0, roundQty(after)), p.unit)} available · alert level ${formatQty(p.reorderLevel, p.unit)}`,
    href: `/inventory/${p.productId}`,
    to: { permission: "inventory.manage" },
  });
}

/** GRN-00001, ADJ-00001, DMG-00001, DLV-00001, LOAD-00001, RET-00001, DSC-00001 from their sequences. */
export async function nextDocumentNumber(
  tx: Transaction | Database,
  kind: "grn" | "adjustment" | "damage" | "delivery" | "loading" | "return" | "discrepancy" | "payment" | "refund" | "handover" | "installment",
): Promise<string> {
  const seq = {
    grn: "grn_seq",
    adjustment: "adjustment_seq",
    damage: "damage_seq",
    delivery: "delivery_seq",
    loading: "loading_seq",
    return: "vehicle_return_seq",
    discrepancy: "discrepancy_seq",
    payment: "payment_seq",
    refund: "refund_seq",
    handover: "handover_seq",
    installment: "installment_plan_seq",
  }[kind];
  const prefix = { grn: "GRN", adjustment: "ADJ", damage: "DMG", delivery: "DLV", loading: "LOAD", return: "RET", discrepancy: "DSC", payment: "PAY", refund: "RFD", handover: "HND", installment: "INS" }[kind];
  // `seq` comes from the fixed map above, so inlining it is safe.
  const result = await tx.execute<{ n: string }>(sql.raw(`select nextval('${seq}')::text as n`));
  return `${prefix}-${result.rows[0].n.padStart(5, "0")}`;
}

/**
 * Reserves (positive delta) or releases (negative delta) warehouse stock for orders.
 * Reservations don't change on-hand, so they are not ledger rows; the order's status history
 * records them. Lines are locked in a fixed order (by product id) so two orders confirming at
 * the same time can't deadlock.
 */
export async function changeReservations(
  tx: Transaction | Database,
  lines: { productId: string; quantity: number }[],
  direction: "reserve" | "release",
) {
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.productId, roundQty((merged.get(l.productId) ?? 0) + l.quantity));
  const productIds = [...merged.keys()].sort();
  const shortages: string[] = [];

  for (const productId of productIds) {
    const quantity = merged.get(productId)!;
    await tx.insert(schema.warehouseStock).values({ productId }).onConflictDoNothing();
    const [current] = await tx
      .select({
        onHand: schema.warehouseStock.onHand,
        reserved: schema.warehouseStock.reserved,
        productName: schema.products.name,
        unit: schema.products.unit,
        reorderLevel: schema.products.reorderLevel,
        isActive: schema.products.isActive,
      })
      .from(schema.warehouseStock)
      .innerJoin(schema.products, eq(schema.products.id, schema.warehouseStock.productId))
      .where(eq(schema.warehouseStock.productId, productId))
      .for("update", { of: schema.warehouseStock });

    let reserved: number;
    if (direction === "reserve") {
      const available = roundQty(current.onHand - current.reserved);
      if (quantity > available) {
        shortages.push(`"${current.productName}" — need ${formatQty(quantity, current.unit)}, only ${formatQty(Math.max(available, 0), current.unit)} available`);
        continue;
      }
      reserved = roundQty(current.reserved + quantity);
    } else {
      // Never below zero, even if data were inconsistent.
      reserved = Math.max(0, roundQty(current.reserved - quantity));
    }
    await tx.update(schema.warehouseStock).set({ reserved }).where(eq(schema.warehouseStock.productId, productId));
    if (direction === "reserve") await alertIfLow(tx, { ...current, productId }, current.onHand - current.reserved, current.onHand - reserved);
  }

  if (shortages.length) throw new StockError(`Not enough stock: ${shortages.join("; ")}.`);
}

/* ---------------- Unit barcodes ---------------- */

/**
 * Serialises unit-barcode allocation so two intakes can never be handed the same serials.
 * SHARE ROW EXCLUSIVE blocks other allocators (and inserts) until commit but lets reads through.
 * Take it before locking any warehouse_stock row: one lock order everywhere means no deadlocks.
 */
export async function lockUnitBarcodes(tx: Transaction) {
  await tx.execute(sql`lock table ${schema.unitBarcodeBatches} in share row exclusive mode`);
}

export type UnitBarcodeBatch = typeof schema.unitBarcodeBatches.$inferSelect;

/**
 * Reserves the next `quantity` serials for a product and records the block.
 * The caller must hold `lockUnitBarcodes` in the same transaction.
 */
export async function allocateUnitBarcodes(
  tx: Transaction,
  input: {
    productId: string;
    quantity: number;
    source: "receipt" | "existing_stock";
    receipt?: { id: string; number: string; itemId: string };
    note?: string | null;
    actor: { id: string; fullName: string };
  },
): Promise<UnitBarcodeBatch> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new StockError("Unit barcodes are made for whole units only.");
  }
  const b = schema.unitBarcodeBatches;
  const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${b.lastSerial}), 0)`.mapWith(Number) }).from(b);
  const firstSerial = last + 1;
  const lastSerial = last + input.quantity;
  if (lastSerial > MAX_UNIT_SERIAL) throw new StockError("No unit barcode numbers are left. Contact the system administrator.");

  const [batch] = await tx
    .insert(b)
    .values({
      productId: input.productId,
      firstSerial,
      lastSerial,
      quantity: input.quantity,
      source: input.source,
      receiptId: input.receipt?.id ?? null,
      receiptItemId: input.receipt?.itemId ?? null,
      referenceNumber: input.receipt?.number ?? null,
      note: input.note ?? null,
      createdById: input.actor.id,
      createdByName: input.actor.fullName,
    })
    .returning();
  return batch;
}

/**
 * How many units of stock on hand can still be given unit barcodes: stock that came in without
 * them (receipts posted before unit barcodes existed, positive adjustments) minus what was already
 * labelled that way, and never more than is on hand. Units that already have a code can't get a
 * second one, so the number of codes never runs ahead of the stock that really arrived.
 */
export async function labellableUnits(tx: Transaction | Database, productId: string): Promise<number> {
  const m = schema.stockMovements;
  const b = schema.unitBarcodeBatches;
  const result = await tx.execute<{ intake: string; labelled: string; on_hand: string }>(sql`
    select
      (select coalesce(sum(${m.quantity}), 0) from ${m}
        where ${m.productId} = ${productId} and ${m.type} in ('receipt', 'adjustment') and ${m.quantity} > 0)::text as intake,
      (select coalesce(sum(${b.quantity}), 0) from ${b} where ${b.productId} = ${productId})::text as labelled,
      (select coalesce(max(${schema.warehouseStock.onHand}), 0) from ${schema.warehouseStock}
        where ${schema.warehouseStock.productId} = ${productId})::text as on_hand`);
  const row = result.rows[0];
  return Math.max(0, Math.floor(Math.min(Number(row.on_hand), Number(row.intake) - Number(row.labelled))));
}
