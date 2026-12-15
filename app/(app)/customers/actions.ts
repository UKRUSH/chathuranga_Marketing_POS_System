"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit, diff } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { customerPick, searchCustomersQuick, type CustomerPick } from "@/lib/data/customers";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { customerSchema, formValues, validationError, type CustomerInput, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function readCustomer(input: Record<string, unknown>) {
  const text = (k: string) => String(input[k] ?? "");
  return customerSchema.safeParse({
    name: text("name"),
    businessName: text("businessName"),
    phone: text("phone"),
    phone2: text("phone2"),
    address: text("address"),
    areaId: text("areaId"),
    type: text("type") || "retail",
    creditLimit: text("creditLimit"),
    notes: text("notes"),
  });
}

async function checkCustomer(data: CustomerInput, selfId?: string): Promise<Record<string, string[]> | null> {
  const db = await getDb();
  const [clash] = await db
    .select({ name: schema.customers.name, code: schema.customers.code })
    .from(schema.customers)
    .where(and(eq(schema.customers.phone, data.phone!), selfId ? ne(schema.customers.id, selfId) : undefined));
  if (clash) return { phone: [`Already used by ${clash.name} (${clash.code})`] };
  if (data.areaId) {
    const [area] = await db.select({ isActive: schema.areas.isActive }).from(schema.areas).where(eq(schema.areas.id, data.areaId));
    if (!area) return { areaId: ["Choose a valid area"] };
  }
  return null;
}

async function nextCustomerCode(tx: Database | Transaction) {
  const result = await tx.execute<{ n: string }>(sql.raw(`select nextval('customer_code_seq')::text as n`));
  return `CUS-${result.rows[0].n.padStart(5, "0")}`;
}

async function insertCustomer(user: CurrentUser, data: CustomerInput) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const code = await nextCustomerCode(tx);
    const [created] = await tx
      .insert(schema.customers)
      .values({ ...data, phone: data.phone!, creditLimit: data.creditLimit ?? 0, code, createdById: user.id })
      .returning({ id: schema.customers.id });
    await audit(
      {
        actor: actorOf(user),
        action: "customer.create",
        entityType: "customer",
        entityId: created.id,
        summary: `Added customer ${data.businessName ? `${data.businessName} (${data.name})` : data.name} — ${formatPhone(data.phone!)} (${code})`,
      },
      tx,
    );
    return created.id;
  });
}

export async function createCustomer(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);
  const parsed = readCustomer(values);
  if (!parsed.success) return validationError(parsed.error, values);
  const problems = await checkCustomer(parsed.data);
  if (problems) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: problems, values };

  const id = await insertCustomer(auth.user, parsed.data);
  invalidate("customers");
  revalidatePath("/customers");
  redirect(`/customers/${id}?created=1`);
}

export async function updateCustomer(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);
  const parsed = readCustomer(values);
  if (!parsed.success) return validationError(parsed.error, values);
  const problems = await checkCustomer(parsed.data, id);
  if (problems) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: problems, values };

  const db = await getDb();
  const [before] = await db.select().from(schema.customers).where(eq(schema.customers.id, id));
  if (!before) return { status: "error", message: "This customer no longer exists." };
  const data = { ...parsed.data, phone: parsed.data.phone!, creditLimit: parsed.data.creditLimit ?? 0 };
  const changes = diff(before, data);
  if (Object.keys(changes).length) {
    await db.transaction(async (tx) => {
      await tx.update(schema.customers).set({ ...data, updatedAt: new Date() }).where(eq(schema.customers.id, id));
      await audit(
        {
          actor: actorOf(auth.user),
          action: "customer.update",
          entityType: "customer",
          entityId: id,
          summary: `Updated customer ${data.name} (${before.code}): ${Object.keys(changes).join(", ")}`,
          metadata: { changes },
        },
        tx,
      );
    });
  }
  invalidate("customers");
  revalidatePath("/customers");
  revalidatePath(`/customers/${id}`);
  redirect(`/customers/${id}?updated=1`);
}

export async function setCustomerActive(id: string, active: boolean): Promise<FormState> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const db = await getDb();
  const [customer] = await db.select().from(schema.customers).where(eq(schema.customers.id, id));
  if (!customer) return { status: "error", message: "This customer no longer exists." };
  if (customer.isActive === active) return { status: "success", message: "No change needed." };

  await db.transaction(async (tx) => {
    await tx.update(schema.customers).set({ isActive: active, updatedAt: new Date() }).where(eq(schema.customers.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "customer.status",
        entityType: "customer",
        entityId: id,
        summary: `${active ? "Reactivated" : "Deactivated"} customer ${customer.name} (${customer.code})`,
        metadata: { changes: { isActive: { from: !active, to: active } } },
      },
      tx,
    );
  });
  invalidate("customers");
  revalidatePath("/customers");
  revalidatePath(`/customers/${id}`);
  return {
    status: "success",
    message: active ? `${customer.name} is active again.` : `${customer.name} can't receive new orders. Their history is kept.`,
  };
}

/** Customer lookup for the order screen (by phone, name, shop or code). */
export async function searchCustomers(q: string): Promise<CustomerPick[]> {
  const auth = await authorizeAction("customers.view");
  if (!auth.ok || q.trim().length < 2) return [];
  return searchCustomersQuick(q.slice(0, 60));
}

/** Creates a customer from inside the order screen without leaving it. */
export async function quickCreateCustomer(
  input: Record<string, string>,
): Promise<{ ok: true; customer: CustomerPick } | { ok: false; message?: string; fieldErrors?: Record<string, string[] | undefined> }> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { ok: false, message: auth.error };
  const parsed = readCustomer({ ...input, type: input.type || "retail", creditLimit: input.creditLimit ?? "" });
  if (!parsed.success) {
    return { ok: false, fieldErrors: validationError(parsed.error).fieldErrors };
  }
  const problems = await checkCustomer(parsed.data);
  if (problems) return { ok: false, fieldErrors: problems };
  const id = await insertCustomer(auth.user, parsed.data);
  invalidate("customers");
  revalidatePath("/customers");
  const customer = await customerPick(id);
  return customer ? { ok: true, customer } : { ok: false, message: "Saved, but couldn't load the customer. Search for them." };
}
