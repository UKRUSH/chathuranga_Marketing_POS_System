"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit, diff } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { deleteUserSessions } from "@/lib/auth/session";
import { countActiveAdmins } from "@/lib/data/employees";
import { getDb, nextEmployeeCode, schema } from "@/lib/db";
import { employeeSchema, formValues, validationError, type FormState } from "@/lib/validation";

function parseEmployee(formData: FormData) {
  return employeeSchema.safeParse({
    fullName: formData.get("fullName") ?? "",
    nic: formData.get("nic") ?? "",
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
    address: formData.get("address") ?? "",
    designation: formData.get("designation") ?? "",
    joinedOn: formData.get("joinedOn") ?? "",
    notes: formData.get("notes") ?? "",
  });
}

async function nicTaken(nic: string | null, exceptId?: string): Promise<boolean> {
  if (!nic) return false;
  const db = await getDb();
  const [row] = await db
    .select({ id: schema.employees.id })
    .from(schema.employees)
    .where(
      and(
        sql`lower(${schema.employees.nic}) = lower(${nic})`,
        exceptId ? ne(schema.employees.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return !!row;
}

export async function createEmployee(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("employees.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const parsed = parseEmployee(formData);
  if (!parsed.success) return validationError(parsed.error, values);
  if (await nicTaken(parsed.data.nic)) {
    return { status: "error", fieldErrors: { nic: ["Another employee already has this NIC"] }, values };
  }

  const { user } = auth;
  const db = await getDb();
  const id = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(schema.employees)
      .values({ ...parsed.data, code: await nextEmployeeCode(tx), createdById: user.id })
      .returning({ id: schema.employees.id, code: schema.employees.code });
    await audit(
      {
        actor: { id: user.id, fullName: user.fullName, role: user.role },
        action: "employee.create",
        entityType: "employee",
        entityId: created.id,
        summary: `Added employee ${parsed.data.fullName} (${created.code})`,
        metadata: { designation: parsed.data.designation, phone: parsed.data.phone },
      },
      tx,
    );
    return created.id;
  });

  invalidate("people", "fleet");
  revalidatePath("/employees");
  redirect(`/employees/${id}?created=1`);
}

export async function updateEmployee(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("employees.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const parsed = parseEmployee(formData);
  if (!parsed.success) return validationError(parsed.error, values);
  if (await nicTaken(parsed.data.nic, id)) {
    return { status: "error", fieldErrors: { nic: ["Another employee already has this NIC"] }, values };
  }

  const { user } = auth;
  const db = await getDb();
  const [before] = await db.select().from(schema.employees).where(eq(schema.employees.id, id));
  if (!before) return { status: "error", message: "This employee no longer exists." };

  const changes = diff(before, parsed.data);
  if (Object.keys(changes).length > 0) {
    await db.transaction(async (tx) => {
      await tx
        .update(schema.employees)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(schema.employees.id, id));
      await audit(
        {
          actor: { id: user.id, fullName: user.fullName, role: user.role },
          action: "employee.update",
          entityType: "employee",
          entityId: id,
          summary: `Updated ${parsed.data.fullName} (${before.code}): ${Object.keys(changes).join(", ")}`,
          metadata: { changes },
        },
        tx,
      );
    });
  }

  invalidate("people", "fleet");
  revalidatePath("/employees");
  revalidatePath(`/employees/${id}`);
  redirect(`/employees/${id}?updated=1`);
}

/**
 * Activate / deactivate an employee. Employees are never deleted (their history must stay).
 * Deactivating also blocks their login and signs them out everywhere.
 */
export async function setEmployeeStatus(id: string, status: "active" | "inactive"): Promise<FormState> {
  const auth = await authorizeAction("employees.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const { user } = auth;

  const db = await getDb();
  const [row] = await db
    .select({ employee: schema.employees, userId: schema.users.id, role: schema.users.role, isActive: schema.users.isActive })
    .from(schema.employees)
    .leftJoin(schema.users, eq(schema.users.employeeId, schema.employees.id))
    .where(eq(schema.employees.id, id));
  if (!row) return { status: "error", message: "This employee no longer exists." };
  if (row.employee.status === status) return { status: "success", message: "No change needed." };

  if (status === "inactive") {
    if (row.userId === user.id) return { status: "error", message: "You can't deactivate yourself." };
    if (row.role === "admin" && row.isActive && (await countActiveAdmins(row.userId ?? undefined)) === 0) {
      return { status: "error", message: "This is the last active administrator. Make someone else an admin first." };
    }
  }

  await db.transaction(async (tx) => {
    await tx.update(schema.employees).set({ status, updatedAt: new Date() }).where(eq(schema.employees.id, id));
    await audit(
      {
        actor: { id: user.id, fullName: user.fullName, role: user.role },
        action: "employee.status",
        entityType: "employee",
        entityId: id,
        summary: `${status === "active" ? "Reactivated" : "Deactivated"} employee ${row.employee.fullName} (${row.employee.code})`,
        metadata: { changes: { status: { from: row.employee.status, to: status } } },
      },
      tx,
    );
  });
  if (status === "inactive" && row.userId) await deleteUserSessions(row.userId);

  invalidate("people", "fleet");
  revalidatePath("/employees");
  revalidatePath(`/employees/${id}`);
  return {
    status: "success",
    message:
      status === "active"
        ? `${row.employee.fullName} is active again.`
        : `${row.employee.fullName} was deactivated${row.userId ? " and signed out of all devices" : ""}.`,
  };
}
