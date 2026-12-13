"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { getPosSettings, setSetting } from "@/lib/settings";
import type { FormState } from "@/lib/validation";

export async function saveDiscountLimit(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("users.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const text = String(formData.get("limit") ?? "").trim();
  const value = Number(text);
  if (text === "" || !Number.isFinite(value) || value < 0 || value > 100 || Math.round(value * 100) !== value * 100) {
    return { status: "error", fieldErrors: { limit: ["Enter a percentage from 0 to 100 (up to 2 decimals)"] }, values: { limit: text } };
  }
  const before = await getPosSettings();
  const db = await getDb();
  await db.transaction(async (tx) => {
    await setSetting(tx, "pos.repDiscountLimitPercent", value, auth.user);
    await audit(
      {
        actor: { id: auth.user.id, fullName: auth.user.fullName, role: auth.user.role },
        action: "settings.update",
        entityType: "setting",
        entityId: "pos.repDiscountLimitPercent",
        summary: `Sales rep discount limit changed from ${before.repDiscountLimitPercent}% to ${value}%`,
        metadata: { changes: { repDiscountLimitPercent: { from: before.repDiscountLimitPercent, to: value } } },
      },
      tx,
    );
  });
  revalidatePath("/pos");
  revalidatePath("/sales/settings");
  return { status: "success", message: `Saved — sales reps can now give up to ${value}% off without a team leader.` };
}
