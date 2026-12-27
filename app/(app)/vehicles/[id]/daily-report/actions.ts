"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { invalidate } from "@/lib/cache";
import { canRecordTripExpenses } from "@/lib/data/trips";
import { getDb, schema } from "@/lib/db";
import { formatDate, formatMoney, todayIso } from "@/lib/format";
import { tripExpenseSchema, validationError, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LABEL = { food: "Food", fuel: "Fuel", other: "Other" } as const;

function refresh(vehicleId: string) {
  invalidate("money", "fleet");
  revalidatePath(`/vehicles/${vehicleId}`, "layout");
  revalidatePath("/routes", "layout");
  revalidatePath("/deliveries/today");
}

/** Adds a food, fuel or other expense to a vehicle's trip (day). */
export async function addTripExpense(vehicleId: string, date: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(vehicleId) || !DATE_RE.test(date)) return { status: "error", message: "This trip could not be found." };
  const values = { category: String(formData.get("category") ?? ""), description: String(formData.get("description") ?? ""), amount: String(formData.get("amount") ?? "") };
  const parsed = tripExpenseSchema.safeParse(values);
  if (!parsed.success) return validationError(parsed.error, values);
  const today = todayIso();
  if (!(await canRecordTripExpenses(auth.user, vehicleId, date, today))) {
    return { status: "error", message: "Only this vehicle's crew leader (today or yesterday) or the office can add expenses for this trip." };
  }
  const db = await getDb();
  const [vehicle] = await db.select({ registrationNo: schema.vehicles.registrationNo }).from(schema.vehicles).where(eq(schema.vehicles.id, vehicleId));
  if (!vehicle) return { status: "error", message: "This vehicle no longer exists." };
  const data = { ...parsed.data, amount: parsed.data.amount! };
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.tripExpenses)
      .values({ vehicleId, expenseDate: date, category: data.category, description: data.description, amount: data.amount, createdById: auth.user.id, createdByName: auth.user.fullName })
      .returning({ id: schema.tripExpenses.id });
    await audit(
      {
        actor: actorOf(auth.user),
        action: "trip.expense",
        entityType: "vehicle",
        entityId: vehicleId,
        summary: `${LABEL[data.category]} expense ${formatMoney(data.amount)} on ${vehicle.registrationNo}'s trip of ${formatDate(date)}${data.description ? ` — ${data.description}` : ""}`,
        metadata: { expenseId: row.id, date, category: data.category, amount: data.amount },
      },
      tx,
    );
  });
  refresh(vehicleId);
  return { status: "success", message: `${LABEL[data.category]} ${formatMoney(data.amount)} added.` };
}

/** Removes an expense: whoever added it (while they may still add), or the office. */
export async function deleteTripExpense(expenseId: string): Promise<FormState> {
  const auth = await authorizeAction();
  if (!auth.ok) return { status: "error", message: auth.error };
  if (!UUID_RE.test(expenseId)) return { status: "error", message: "This expense no longer exists." };
  const db = await getDb();
  const [exp] = await db.select().from(schema.tripExpenses).where(eq(schema.tripExpenses.id, expenseId));
  if (!exp) return { status: "error", message: "This expense no longer exists." };
  const office = can(auth.user.role, "delivery.manage");
  const own = exp.createdById === auth.user.id && (await canRecordTripExpenses(auth.user, exp.vehicleId, exp.expenseDate, todayIso()));
  if (!office && !own) return { status: "error", message: "You can't remove this expense." };
  await db.transaction(async (tx) => {
    await tx.delete(schema.tripExpenses).where(and(eq(schema.tripExpenses.id, expenseId)));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "trip.expense_delete",
        entityType: "vehicle",
        entityId: exp.vehicleId,
        summary: `Removed ${LABEL[exp.category]} expense ${formatMoney(exp.amount)} from the trip of ${formatDate(exp.expenseDate)}`,
        metadata: { expense: exp },
      },
      tx,
    );
  });
  refresh(exp.vehicleId);
  return { status: "success", message: "Expense removed." };
}
