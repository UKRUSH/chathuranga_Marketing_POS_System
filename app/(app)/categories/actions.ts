"use server";

import { and, count, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit, diff } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { getDb, schema, type Transaction } from "@/lib/db";
import { categorySchema, formValues, validationError, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function refresh() {
  invalidate("catalog");
  revalidatePath("/categories");
  revalidatePath("/products");
}

type Resolved =
  | { ok: false; fieldErrors: Record<string, string[]> }
  /** `newParent` is set when the typed main category doesn't exist yet and must be created. */
  | { ok: true; parentId: string | null; newParent: string | null };

/**
 * Checks name uniqueness and the one-level nesting rule, and turns the typed
 * parent name into an existing main category id (or a main category to create).
 */
async function resolveCategory(data: { name: string; parent: string }, selfId?: string): Promise<Resolved> {
  const db = await getDb();
  const c = schema.categories;

  const [clash] = await db
    .select({ id: c.id })
    .from(c)
    .where(and(sql`lower(${c.name}) = lower(${data.name})`, selfId ? ne(c.id, selfId) : undefined));
  if (clash) return { ok: false, fieldErrors: { name: ["A category with this name already exists"] } };

  if (!data.parent) return { ok: true, parentId: null, newParent: null };
  if (data.parent.toLowerCase() === data.name.toLowerCase())
    return { ok: false, fieldErrors: { parent: ["A category can't be inside itself"] } };

  if (selfId) {
    const [{ n }] = await db.select({ n: count() }).from(c).where(eq(c.parentId, selfId));
    if (n > 0) return { ok: false, fieldErrors: { parent: ["This category has its own sub-categories, so it must stay top-level"] } };
  }

  const [parent] = await db.select().from(c).where(sql`lower(${c.name}) = lower(${data.parent})`);
  if (!parent) return { ok: true, parentId: null, newParent: data.parent };
  if (parent.id === selfId) return { ok: false, fieldErrors: { parent: ["A category can't be inside itself"] } };
  if (parent.parentId)
    return { ok: false, fieldErrors: { parent: [`"${parent.name}" is a sub-category. Choose a main category (only one level of sub-categories)`] } };
  if (!parent.isActive) return { ok: false, fieldErrors: { parent: [`"${parent.name}" is inactive. Activate it first or choose another`] } };
  return { ok: true, parentId: parent.id, newParent: null };
}

function parseForm(formData: FormData) {
  return categorySchema.safeParse({
    name: formData.get("name") ?? "",
    parent: formData.get("parent") ?? "",
    description: formData.get("description") ?? "",
  });
}


/** Creates the typed main category inside the transaction and returns its id. */
async function createParent(tx: Transaction, name: string, user: CurrentUser) {
  const [created] = await tx.insert(schema.categories).values({ name }).returning({ id: schema.categories.id });
  await audit(
    {
      actor: actorOf(user),
      action: "category.create",
      entityType: "category",
      entityId: created.id,
      summary: `Created category "${name}"`,
    },
    tx,
  );
  return created.id;
}

export async function createCategory(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const parsed = parseForm(formData);
  if (!parsed.success) return validationError(parsed.error, values);
  const resolved = await resolveCategory(parsed.data);
  if (!resolved.ok) return { status: "error", fieldErrors: resolved.fieldErrors, values };
  const { name, description } = parsed.data;

  const db = await getDb();
  await db.transaction(async (tx) => {
    const parentId = resolved.newParent ? await createParent(tx, resolved.newParent, auth.user) : resolved.parentId;
    const [created] = await tx
      .insert(schema.categories)
      .values({ name, description, parentId })
      .returning({ id: schema.categories.id });
    await audit(
      {
        actor: actorOf(auth.user),
        action: "category.create",
        entityType: "category",
        entityId: created.id,
        summary: `Created category "${name}"`,
      },
      tx,
    );
  });

  refresh();
  return {
    status: "success",
    message: resolved.newParent
      ? `Created "${resolved.newParent}" with "${name}" inside it.`
      : `Category "${name}" created.`,
  };
}

export async function updateCategory(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const parsed = parseForm(formData);
  if (!parsed.success) return validationError(parsed.error, values);

  const db = await getDb();
  const [before] = await db.select().from(schema.categories).where(eq(schema.categories.id, id));
  if (!before) return { status: "error", message: "This category no longer exists." };

  const resolved = await resolveCategory(parsed.data, id);
  if (!resolved.ok) return { status: "error", fieldErrors: resolved.fieldErrors, values };
  const { name, description } = parsed.data;

  // A new main category always means a change; otherwise skip the write when nothing differs.
  const changed = !!resolved.newParent || Object.keys(diff(before, { name, description, parentId: resolved.parentId })).length > 0;
  if (changed) {
    await db.transaction(async (tx) => {
      const parentId = resolved.newParent ? await createParent(tx, resolved.newParent, auth.user) : resolved.parentId;
      const next = { name, description, parentId };
      await tx
        .update(schema.categories)
        .set({ ...next, updatedAt: new Date() })
        .where(eq(schema.categories.id, id));
      await audit(
        {
          actor: actorOf(auth.user),
          action: "category.update",
          entityType: "category",
          entityId: id,
          summary: `Updated category "${name}"`,
          metadata: { changes: diff(before, next) },
        },
        tx,
      );
    });
  }

  refresh();
  return {
    status: "success",
    message: resolved.newParent ? `Category saved inside new main category "${resolved.newParent}".` : "Category saved.",
  };
}

export async function setCategoryActive(id: string, active: boolean): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };

  const db = await getDb();
  const c = schema.categories;
  const [category] = await db.select().from(c).where(eq(c.id, id));
  if (!category) return { status: "error", message: "This category no longer exists." };
  if (category.isActive === active) return { status: "success", message: "No change needed." };

  if (!active) {
    const [{ n }] = await db
      .select({ n: count() })
      .from(c)
      .where(and(eq(c.parentId, id), eq(c.isActive, true)));
    if (n > 0) return { status: "error", message: "Deactivate its sub-categories first." };
  } else if (category.parentId) {
    const [parent] = await db.select({ isActive: c.isActive }).from(c).where(eq(c.id, category.parentId));
    if (parent && !parent.isActive) return { status: "error", message: "Activate the parent category first." };
  }

  await db.transaction(async (tx) => {
    await tx.update(c).set({ isActive: active, updatedAt: new Date() }).where(eq(c.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "category.status",
        entityType: "category",
        entityId: id,
        summary: `${active ? "Activated" : "Deactivated"} category "${category.name}"`,
        metadata: { changes: { isActive: { from: !active, to: active } } },
      },
      tx,
    );
  });

  refresh();
  return {
    status: "success",
    message: active
      ? `"${category.name}" is active again.`
      : `"${category.name}" is hidden from new products. Existing products keep it.`,
  };
}
