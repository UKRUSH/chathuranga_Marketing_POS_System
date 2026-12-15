"use server";

import { and, count, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit, diff } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { getDb, schema } from "@/lib/db";
import { categorySchema, formValues, validationError, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function refresh() {
  invalidate("catalog");
  revalidatePath("/categories");
  revalidatePath("/products");
}

/** Checks name uniqueness and the one-level nesting rule. Returns field errors or null. */
async function checkCategory(
  data: { name: string; parentId: string | null },
  selfId?: string,
): Promise<Record<string, string[]> | null> {
  const db = await getDb();
  const c = schema.categories;

  const [clash] = await db
    .select({ id: c.id })
    .from(c)
    .where(and(sql`lower(${c.name}) = lower(${data.name})`, selfId ? ne(c.id, selfId) : undefined));
  if (clash) return { name: ["A category with this name already exists"] };

  if (data.parentId) {
    if (data.parentId === selfId) return { parentId: ["A category can't be inside itself"] };
    const [parent] = await db.select().from(c).where(eq(c.id, data.parentId));
    if (!parent) return { parentId: ["That parent category no longer exists"] };
    if (parent.parentId) return { parentId: ["Choose a top-level category (only one level of sub-categories)"] };
    if (!parent.isActive) return { parentId: ["That parent category is inactive"] };
    if (selfId) {
      const [{ n }] = await db.select({ n: count() }).from(c).where(eq(c.parentId, selfId));
      if (n > 0) return { parentId: ["This category has its own sub-categories, so it must stay top-level"] };
    }
  }
  return null;
}

export async function createCategory(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const parsed = categorySchema.safeParse({
    name: formData.get("name") ?? "",
    parentId: formData.get("parentId") ?? "",
    description: formData.get("description") ?? "",
  });
  if (!parsed.success) return validationError(parsed.error, values);
  const problems = await checkCategory(parsed.data);
  if (problems) return { status: "error", fieldErrors: problems, values };

  const db = await getDb();
  await db.transaction(async (tx) => {
    const [created] = await tx.insert(schema.categories).values(parsed.data).returning({ id: schema.categories.id });
    await audit(
      {
        actor: actorOf(auth.user),
        action: "category.create",
        entityType: "category",
        entityId: created.id,
        summary: `Created category "${parsed.data.name}"`,
      },
      tx,
    );
  });

  refresh();
  return { status: "success", message: `Category "${parsed.data.name}" created.` };
}

export async function updateCategory(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const parsed = categorySchema.safeParse({
    name: formData.get("name") ?? "",
    parentId: formData.get("parentId") ?? "",
    description: formData.get("description") ?? "",
  });
  if (!parsed.success) return validationError(parsed.error, values);
  const problems = await checkCategory(parsed.data, id);
  if (problems) return { status: "error", fieldErrors: problems, values };

  const db = await getDb();
  const [before] = await db.select().from(schema.categories).where(eq(schema.categories.id, id));
  if (!before) return { status: "error", message: "This category no longer exists." };

  const changes = diff(before, parsed.data);
  if (Object.keys(changes).length > 0) {
    await db.transaction(async (tx) => {
      await tx
        .update(schema.categories)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(schema.categories.id, id));
      await audit(
        {
          actor: actorOf(auth.user),
          action: "category.update",
          entityType: "category",
          entityId: id,
          summary: `Updated category "${parsed.data.name}"`,
          metadata: { changes },
        },
        tx,
      );
    });
  }

  refresh();
  return { status: "success", message: "Category saved." };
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
