"use server";

import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { EMPLOYEE_IMPORT_COLUMNS, MAX_IMPORT_ROWS, normaliseDate, type EmployeeImportRow } from "@/lib/csv";
import { getDb, nextEmployeeCode, schema } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { fixSpreadsheetPhone, type ImportCommit, type ImportPreview, type ImportPreviewRow } from "@/lib/import-types";
import { employeeSchema, type EmployeeInput } from "@/lib/validation";

type Checked = { rows: ImportPreviewRow[]; valid: EmployeeInput[] };

async function check(input: EmployeeImportRow[]): Promise<Checked> {
  const db = await getDb();
  const rows = input.slice(0, MAX_IMPORT_ROWS);
  const existing = await db.select({ nic: schema.employees.nic, name: schema.employees.fullName, code: schema.employees.code }).from(schema.employees);
  const takenNic = new Map(existing.filter((e) => e.nic).map((e) => [e.nic!.toUpperCase(), e]));
  const seenNic = new Map<string, number>();
  const out: ImportPreviewRow[] = [];
  const valid: EmployeeInput[] = [];

  rows.forEach((raw, i) => {
    const line = i + 2;
    const errors: string[] = [];
    const parsed = employeeSchema.safeParse({
      fullName: raw.fullName ?? "",
      nic: raw.nic ?? "",
      phone: fixSpreadsheetPhone(raw.phone),
      email: raw.email ?? "",
      address: raw.address ?? "",
      designation: raw.designation ?? "",
      joinedOn: normaliseDate(raw.joinedOn ?? ""),
      notes: raw.notes ?? "",
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        const column = EMPLOYEE_IMPORT_COLUMNS.find((c) => c.key === field)?.header ?? field;
        errors.push(column ? `${column}: ${issue.message}` : issue.message);
      }
    }
    const nic = parsed.success ? parsed.data.nic : null;
    if (nic) {
      const clash = takenNic.get(nic);
      if (clash) errors.push(`NIC already belongs to ${clash.name} (${clash.code})`);
      else if (seenNic.has(nic)) errors.push(`NIC repeats line ${seenNic.get(nic)}`);
      else seenNic.set(nic, line);
    }
    if (parsed.success && parsed.data.joinedOn && Number.isNaN(Date.parse(parsed.data.joinedOn))) errors.push("joined_on: not a real date");
    out.push({
      line,
      cells: [
        (raw.fullName ?? "").trim(),
        (raw.designation ?? "").trim(),
        parsed.success ? parsed.data.phone : (raw.phone ?? ""),
        [nic, parsed.success && parsed.data.joinedOn ? `joined ${formatDate(parsed.data.joinedOn)}` : ""].filter(Boolean).join(" · ") || "—",
      ],
      errors,
    });
    if (!errors.length && parsed.success) valid.push(parsed.data);
  });
  return { rows: out, valid };
}

export async function previewEmployeeImport(rows: EmployeeImportRow[]): Promise<ImportPreview> {
  const auth = await authorizeAction("employees.manage");
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "The file has no employee rows." };
  const c = await check(rows);
  return { ok: true, rows: c.rows, validCount: c.valid.length, truncated: rows.length > MAX_IMPORT_ROWS, notes: ["Logins are not created by the import — give each person access from their employee page."] };
}

export async function commitEmployeeImport(rows: EmployeeImportRow[]): Promise<ImportCommit> {
  const auth = await authorizeAction("employees.manage");
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "The file has no employee rows." };
  const c = await check(rows);
  if (!c.valid.length) return { ok: false, error: "No rows are valid. Fix the file and try again." };
  const user = auth.user;
  const db = await getDb();
  try {
    await db.transaction(async (tx) => {
      for (const data of c.valid) await tx.insert(schema.employees).values({ ...data, code: await nextEmployeeCode(tx), createdById: user.id });
      await audit(
        {
          actor: { id: user.id, fullName: user.fullName, role: user.role },
          action: "employee.import",
          entityType: "employee",
          summary: `Imported ${c.valid.length} employee${c.valid.length === 1 ? "" : "s"} from a spreadsheet`,
          metadata: { imported: c.valid.length, skipped: c.rows.length - c.valid.length },
        },
        tx,
      );
    });
  } catch (error) {
    console.error("[employee import] failed", error);
    return { ok: false, error: "The import failed and nothing was saved. Someone may have added one of these NICs meanwhile — check again." };
  }
  invalidate("people");
  revalidatePath("/employees");
  const skipped = c.rows.length - c.valid.length;
  return { ok: true, imported: c.valid.length, skipped, message: `Imported ${c.valid.length} employee${c.valid.length === 1 ? "" : "s"}${skipped ? `. ${skipped} row${skipped === 1 ? " was" : "s were"} skipped.` : "."}` };
}
