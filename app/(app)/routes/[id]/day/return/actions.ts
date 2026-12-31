"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { invalidate } from "@/lib/cache";
import { routeDay, routeDayReturns } from "@/lib/data/route-day";
import { getDb } from "@/lib/db";
import { todayIso } from "@/lib/format";
import { StockError } from "@/lib/inventory";
import { checkSample, saveProductCounts } from "@/lib/unload-check";

type Result = { ok: true; message: string } | { ok: false; error: string };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function load(routeId: string, date: string) {
  if (!DATE_RE.test(date) || date > todayIso()) throw new StockError("Only a day that has started can be checked.");
  const day = await routeDay(routeId, date);
  if (!day) throw new StockError("Route day not found.");
  return { day, back: routeDayReturns(day) };
}

const done = (routeId: string, date: string) => revalidatePath(`/routes/${routeId}/day/return?date=${date}`, "page");

/** Store counts the delivery products that came back from the trip. */
export async function saveUnloadProducts(routeId: string, date: string, counts: { productId: string; unit: string; counted: number }[]): Promise<Result> {
  const auth = await authorizeAction("returns.manage");
  if (!auth.ok) return { ok: false, error: auth.error };
  try {
    const { day, back } = await load(routeId, date);
    const db = await getDb();
    const saved = await db.transaction(async (tx) => {
      const rows = await saveProductCounts(tx, day, back, Array.isArray(counts) ? counts.slice(0, 500) : [], auth.user);
      const short = rows.filter((r) => r.missing > 0);
      await audit({
        actor: auth.user, action: "route.unload_products", entityType: "route", entityId: routeId,
        summary: `Unload check ${day.route.code} ${date}: ${rows.length} products counted${short.length ? `, ${short.length} short` : ""}`,
        metadata: { date, rows },
      }, tx);
      return { rows, short };
    });
    done(routeId, date);
    return { ok: true, message: saved.short.length ? `Checked. ${saved.short.length} product${saved.short.length === 1 ? " is" : "s are"} missing.` : "Checked. Everything came back." };
  } catch (error) {
    if (error instanceof StockError) return { ok: false, error: error.message };
    throw error;
  }
}

/** A sample that came back (returned to inventory) or was not found (missing). */
export async function checkUnloadSample(routeId: string, date: string, sampleId: string, result: "returned" | "missing"): Promise<Result> {
  const auth = await authorizeAction();
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!can(auth.user.role, "returns.manage") && !can(auth.user.role, "samples.manage")) return { ok: false, error: "You don't have access to check samples." };
  if (result !== "returned" && result !== "missing") return { ok: false, error: "Choose returned or missing." };
  try {
    const { day, back } = await load(routeId, date);
    const db = await getDb();
    const saved = await db.transaction(async (tx) => {
      const row = await checkSample(tx, day, back, sampleId, result, auth.user);
      await audit({
        actor: auth.user, action: result === "returned" ? "sample.returned" : "sample.missing", entityType: "sample", entityId: sampleId,
        summary: `SMP-${row.number} ${result === "returned" ? "returned to inventory" : "missing"} at the unload of ${day.route.code} ${date}`,
        metadata: { routeId, date, customerId: row.customerId },
      }, tx);
      return row;
    });
    if (result === "returned") {
      invalidate("stock", "catalog", "orders", "notifications");
      revalidatePath("/inventory", "layout");
    }
    revalidatePath("/samples");
    revalidatePath("/customers", "layout");
    done(routeId, date);
    return { ok: true, message: result === "returned" ? `SMP-${saved.number} returned to inventory.` : `SMP-${saved.number} marked missing.` };
  } catch (error) {
    if (error instanceof StockError) return { ok: false, error: error.message };
    throw error;
  }
}
