"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit, diff } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { customerPick, searchCustomersQuick, type CustomerPick } from "@/lib/data/customers";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { lockRoute, nextStop, renumberStops } from "@/lib/routes";
import { areaSchema, customerSchema, formValues, validationError, type CustomerInput, type FormState } from "@/lib/validation";

const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function readCustomer(input: Record<string, unknown>) {
  const text = (k: string) => String(input[k] ?? "");
  return customerSchema.safeParse({
    name: text("name"),
    businessName: text("businessName"),
    phone: text("phone"),
    phone2: text("phone2"),
    nic: text("nic"),
    address: text("address"),
    areaId: text("areaId"),
    type: text("type") || "retail",
    creditLimit: text("creditLimit"),
    notes: text("notes"),
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The route chosen on the form — only for people who may manage routes, and only when the form
 * had the field (`undefined` = leave the customer's route alone).
 */
function readRoute(user: CurrentUser, values: Record<string, string>): { routeId?: string | null; error?: string } {
  if (!("routeId" in values) || !can(user.role, "routes.manage")) return {};
  const v = values.routeId.trim();
  if (!v) return { routeId: null };
  return UUID_RE.test(v) ? { routeId: v } : { error: "Choose a valid route" };
}

async function checkCustomer(data: CustomerInput, selfId?: string): Promise<Record<string, string[]> | null> {
  const db = await getDb();
  const [clash] = await db
    .select({ name: schema.customers.name, code: schema.customers.code })
    .from(schema.customers)
    .where(and(eq(schema.customers.phone, data.phone!), selfId ? ne(schema.customers.id, selfId) : undefined));
  if (clash) return { phone: [`Already used by ${clash.name} (${clash.code})`] };
  if (data.nic) {
    const [nicClash] = await db
      .select({ name: schema.customers.name, code: schema.customers.code })
      .from(schema.customers)
      .where(and(eq(schema.customers.nic, data.nic), selfId ? ne(schema.customers.id, selfId) : undefined));
    if (nicClash) return { nic: [`Already used by ${nicClash.name} (${nicClash.code})`] };
  }
  if (data.areaId) {
    const [area] = await db.select({ isActive: schema.areas.isActive }).from(schema.areas).where(eq(schema.areas.id, data.areaId));
    if (!area) return { areaId: ["Choose a valid area"] };
  }
  return null;
}

async function checkRoute(routeId: string | null | undefined): Promise<Record<string, string[]> | null> {
  if (!routeId) return null;
  const db = await getDb();
  const [row] = await db.select({ id: schema.routes.id }).from(schema.routes).where(eq(schema.routes.id, routeId));
  return row ? null : { routeId: ["This route no longer exists"] };
}

async function nextCustomerCode(tx: Database | Transaction) {
  const result = await tx.execute<{ n: string }>(sql.raw(`select nextval('customer_code_seq')::text as n`));
  return `CUS-${result.rows[0].n.padStart(5, "0")}`;
}

/**
 * The area typed on the form: an existing area (any capitalisation) or a new one, created here.
 * `{}` when the form had no area field; `areaId: null` when it was left blank.
 */
async function resolveArea(user: CurrentUser, values: Record<string, string>): Promise<{ areaId?: string | null; error?: string }> {
  if (!("areaName" in values)) return {};
  const name = values.areaName.trim().replace(/\s+/g, " ");
  if (!name) return { areaId: null };
  const parsed = areaSchema.safeParse({ name, description: "" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ id: schema.areas.id, isActive: schema.areas.isActive })
      .from(schema.areas)
      .where(sql`lower(${schema.areas.name}) = lower(${parsed.data.name})`);
    if (found) return found.isActive ? { areaId: found.id } : { error: "This area is switched off. Turn it on under Customers → Areas first." };
    const [created] = await tx.insert(schema.areas).values({ name: parsed.data.name }).returning({ id: schema.areas.id });
    await audit(
      { actor: actorOf(user), action: "area.create", entityType: "area", entityId: created.id, summary: `Created area "${parsed.data.name}" (from the customer form)` },
      tx,
    );
    return { areaId: created.id };
  });
}

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,19}$/;

/** The customer ID typed on the new-customer form ("" = assign automatically). */
async function checkCode(raw: string | undefined): Promise<{ code: string | null; error?: string }> {
  const code = (raw ?? "").trim();
  if (!code) return { code: null };
  if (!CODE_RE.test(code)) return { code: null, error: "Up to 20 letters, numbers, spaces or - . _ /" };
  const db = await getDb();
  const [clash] = await db
    .select({ name: schema.customers.name })
    .from(schema.customers)
    .where(sql`lower(${schema.customers.code}) = lower(${code})`);
  return clash ? { code: null, error: `Already used by ${clash.name}` } : { code };
}

async function insertCustomer(user: CurrentUser, data: CustomerInput, routeId?: string | null, chosenCode?: string | null) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    let code: string;
    if (chosenCode) {
      code = chosenCode;
      // A typed CUS-00068 moves the counter on, so the next automatic number can't repeat it.
      const n = Number(/^CUS-(\d{1,9})$/i.exec(chosenCode)?.[1] ?? 0);
      if (n > 0) await tx.execute(sql`select setval('customer_code_seq', greatest(${n}, (select last_value from customer_code_seq)), true)`);
    } else {
      code = await nextCustomerCode(tx);
    }
    const route = routeId ? await lockRoute(tx, routeId) : null;
    const [created] = await tx
      .insert(schema.customers)
      .values({
        ...data,
        phone: data.phone!,
        creditLimit: data.creditLimit ?? 0,
        code,
        createdById: user.id,
        ...(route ? { routeId: route.id, routeStop: await nextStop(tx, route.id) } : {}),
      })
      .returning({ id: schema.customers.id });
    await audit(
      {
        actor: actorOf(user),
        action: "customer.create",
        entityType: "customer",
        entityId: created.id,
        summary: `Added customer ${data.businessName ? `${data.businessName} (${data.name})` : data.name} — ${formatPhone(data.phone!)} (${code})${route ? ` on route "${route.name}"` : ""}`,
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
  const route = readRoute(auth.user, values);
  const idCheck = await checkCode(values.code);
  const problems =
    (await checkCustomer(parsed.data)) ?? (route.error ? { routeId: [route.error] } : null) ?? (await checkRoute(route.routeId)) ?? (idCheck.error ? { code: [idCheck.error] } : null);
  if (problems) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: problems, values };

  const area = await resolveArea(auth.user, values);
  if (area.error) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: { areaName: [area.error] }, values };

  const id = await insertCustomer(auth.user, { ...parsed.data, areaId: area.areaId ?? parsed.data.areaId }, route.routeId, idCheck.code);
  invalidate("customers");
  revalidatePath("/customers");
  if (route.routeId) revalidatePath("/routes", "layout");
  // Started from a route's page: go back there.
  if (route.routeId && values.returnTo === `/routes/${route.routeId}`) redirect(`/routes/${route.routeId}?added=1`);
  redirect(`/customers/${id}?created=1`);
}

export async function updateCustomer(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);
  const parsed = readCustomer(values);
  if (!parsed.success) return validationError(parsed.error, values);
  const route = readRoute(auth.user, values);
  const problems = (await checkCustomer(parsed.data, id)) ?? (route.error ? { routeId: [route.error] } : null) ?? (await checkRoute(route.routeId));
  if (problems) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: problems, values };

  const area = await resolveArea(auth.user, values);
  if (area.error) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: { areaName: [area.error] }, values };
  const db = await getDb();
  const [before] = await db.select().from(schema.customers).where(eq(schema.customers.id, id));
  if (!before) return { status: "error", message: "This customer no longer exists." };
  // The form has no customer type, credit limit or notes: an edit keeps what the customer already has.
  const data = { ...parsed.data, areaId: area.areaId === undefined ? parsed.data.areaId : area.areaId, type: before.type, creditLimit: before.creditLimit, notes: before.notes, phone: parsed.data.phone! };
  const routeChanged = route.routeId !== undefined && route.routeId !== before.routeId;
  const changes = diff(before, routeChanged ? { ...data, routeId: route.routeId } : data);
  if (Object.keys(changes).length) {
    await db.transaction(async (tx) => {
      let placement = {};
      if (routeChanged) {
        // Lock both routes in a fixed order, join the new one as its last stop, close the old gap.
        for (const r of [before.routeId, route.routeId].filter((x): x is string => !!x).sort()) await lockRoute(tx, r);
        placement = route.routeId ? { routeId: route.routeId, routeStop: await nextStop(tx, route.routeId) } : { routeId: null, routeStop: null };
      }
      await tx.update(schema.customers).set({ ...data, ...placement, updatedAt: new Date() }).where(eq(schema.customers.id, id));
      if (routeChanged && before.routeId) await renumberStops(tx, before.routeId);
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
  if (routeChanged) revalidatePath("/routes", "layout");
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
