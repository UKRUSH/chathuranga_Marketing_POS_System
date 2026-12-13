import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { schema, type Database, type Transaction } from "@/lib/db";
import type { VehicleMovementType } from "@/lib/db/schema";
import { StockError } from "@/lib/inventory";
import { formatQty, roundQty } from "@/lib/products";

/**
 * The only way vehicle stock changes (mirrors `postMovement` for the warehouse). Each call:
 *   1. locks the (vehicle, product) row, creating it if needed,
 *   2. checks nothing goes negative and free stock never eats what is loaded for orders,
 *   3. updates the balance and the order reservation on the vehicle,
 *   4. appends a ledger row when the on-hand quantity changes.
 * Always call it inside the transaction of the document that caused it.
 */
export type VehicleMovementInput = {
  vehicleId: string;
  productId: string;
  type: VehicleMovementType;
  /** Signed change to on-hand stock on the vehicle. */
  quantity: number;
  /** Signed change to the part held for orders. */
  reservedChange?: number;
  reference?: { type: string; id: string; number: string };
  note?: string | null;
  actor: { id: string; fullName: string };
};

export async function postVehicleMovement(tx: Transaction | Database, input: VehicleMovementInput) {
  const quantity = roundQty(input.quantity);
  const reservedChange = roundQty(input.reservedChange ?? 0);
  const { vehicleStock: vs } = schema;

  await tx.insert(vs).values({ vehicleId: input.vehicleId, productId: input.productId }).onConflictDoNothing();
  const [current] = await tx
    .select({ onHand: vs.onHand, reserved: vs.reserved, productName: schema.products.name, unit: schema.products.unit, registrationNo: schema.vehicles.registrationNo })
    .from(vs)
    .innerJoin(schema.products, eq(schema.products.id, vs.productId))
    .innerJoin(schema.vehicles, eq(schema.vehicles.id, vs.vehicleId))
    .where(and(eq(vs.vehicleId, input.vehicleId), eq(vs.productId, input.productId)))
    .for("update", { of: vs });

  const onHand = roundQty(current.onHand + quantity);
  const reserved = Math.max(0, roundQty(current.reserved + reservedChange));
  if (onHand < 0) {
    throw new StockError(
      `${current.registrationNo} only has ${formatQty(current.onHand, current.unit)} of "${current.productName}" on board, ${formatQty(-quantity, current.unit)} needed.`,
    );
  }
  if (reserved > onHand) {
    throw new StockError(
      `"${current.productName}": ${formatQty(current.reserved, current.unit)} on ${current.registrationNo} is loaded for orders, so only ${formatQty(
        roundQty(Math.max(0, current.onHand - current.reserved)),
        current.unit,
      )} is free.`,
    );
  }

  await tx
    .update(vs)
    .set({ onHand, reserved, lastMovementAt: sql`now()` })
    .where(and(eq(vs.vehicleId, input.vehicleId), eq(vs.productId, input.productId)));

  if (quantity !== 0) {
    await tx.insert(schema.vehicleStockMovements).values({
      vehicleId: input.vehicleId,
      productId: input.productId,
      type: input.type,
      quantity,
      balanceAfter: onHand,
      referenceType: input.reference?.type ?? null,
      referenceId: input.reference?.id ?? null,
      referenceNumber: input.reference?.number ?? null,
      note: input.note ?? null,
      createdById: input.actor.id,
      createdByName: input.actor.fullName,
    });
  }
  return { onHand, reserved };
}
