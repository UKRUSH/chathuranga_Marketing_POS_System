"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { getDb, schema } from "@/lib/db";
import { areaSchema, formValues, validationError, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function refresh() {
  invalidate("customers");
  revalidatePath("/customers", "layout");
  revalidatePath("/orders", "layout");
}

async function nameTaken(name: string, selfId?: string) {
  const db = await getDb();
  const [row] = await db
    .select({ id: schema.areas.id })
    .from(schema.areas)
    .where(and(sql`lower(${schema.areas.name}) = lower(${name})`, selfId ? ne(schema.areas.id, selfId) : undefined));
  return !!row;
}

export async function saveArea(id: string | null, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);
  const parsed = areaSchema.safeParse({ name: values.name ?? "", description: values.description ?? "" });
  if (!parsed.success) return validationError(parsed.error, values);
  if (await nameTaken(parsed.data.name, id ?? undefined)) {
    return { status: "error", fieldErrors: { name: ["An area with this name already exists"] }, values };
  }

  const db = await getDb();
  await db.transaction(async (tx) => {
    let areaId = id;
    if (id) {
      await tx.update(schema.areas).set({ ...parsed.data, updatedAt: new Date() }).where(eq(schema.areas.id, id));
    } else {
      const [created] = await tx.insert(schema.areas).values(parsed.data).returning({ id: schema.areas.id });
      areaId = created.id;
    }
    await audit(
      {
        actor: actorOf(auth.user),
        action: id ? "area.update" : "area.create",
        entityType: "area",
        entityId: areaId!,
        summary: `${id ? "Updated" : "Created"} area "${parsed.data.name}"`,
      },
      tx,
    );
  });
  refresh();
  return { status: "success", message: id ? "Area saved." : `Area "${parsed.data.name}" created.` };
}

export async function setAreaActive(id: string, active: boolean): Promise<FormState> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const db = await getDb();
  const [area] = await db.select().from(schema.areas).where(eq(schema.areas.id, id));
  if (!area) return { status: "error", message: "This area no longer exists." };
  await db.transaction(async (tx) => {
    await tx.update(schema.areas).set({ isActive: active, updatedAt: new Date() }).where(eq(schema.areas.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "area.status",
        entityType: "area",
        entityId: id,
        summary: `${active ? "Activated" : "Deactivated"} area "${area.name}"`,
      },
      tx,
    );
  });
  refresh();
  return { status: "success", message: active ? `"${area.name}" is active again.` : `"${area.name}" is hidden from new customers and orders.` };
}
