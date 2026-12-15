"use server";

import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { CUSTOMER_IMPORT_COLUMNS, MAX_IMPORT_ROWS, type CustomerImportRow } from "@/lib/csv";
import { getDb, schema } from "@/lib/db";
import { formatMoney } from "@/lib/format";
import { fixSpreadsheetPhone, type ImportCommit, type ImportPreview, type ImportPreviewRow } from "@/lib/import-types";
import { formatPhone } from "@/lib/phone";
import { customerSchema, type CustomerInput } from "@/lib/validation";

const PLACEHOLDER_AREA = "00000000-0000-4000-8000-000000000000";

type Checked = { rows: ImportPreviewRow[]; valid: { data: CustomerInput; area: string }[]; newAreas: string[] };

async function check(input: CustomerImportRow[]): Promise<Checked> {
  const db = await getDb();
  const rows = input.slice(0, MAX_IMPORT_ROWS);
  const [areas, phones] = await Promise.all([
    db.select({ name: schema.areas.name, isActive: schema.areas.isActive }).from(schema.areas),
    db.select({ phone: schema.customers.phone, name: schema.customers.name, code: schema.customers.code }).from(schema.customers),
  ]);
  const areaByName = new Map(areas.map((a) => [a.name.toLowerCase(), a]));
  const taken = new Map(phones.map((p) => [p.phone, p]));
  const seen = new Map<string, number>();
  const newAreas = new Map<string, string>();
  const out: ImportPreviewRow[] = [];
  const valid: Checked["valid"] = [];

  rows.forEach((raw, i) => {
    const line = i + 2;
    const errors: string[] = [];
    const areaName = (raw.area ?? "").trim();
    const typeText = (raw.type ?? "").trim().toLowerCase();
    const type = typeText === "" || typeText === "retail" ? "retail" : typeText === "wholesale" ? "wholesale" : null;
    if (!type) errors.push('type: use "retail" or "wholesale"');
    if (areaName) {
      const existing = areaByName.get(areaName.toLowerCase());
      if (existing && !existing.isActive) errors.push(`Area "${existing.name}" is inactive`);
      if (!existing) {
        if (areaName.length < 2 || areaName.length > 80) errors.push("area: 2–80 characters");
        else if (!newAreas.has(areaName.toLowerCase())) newAreas.set(areaName.toLowerCase(), areaName);
      }
    }
    const parsed = customerSchema.safeParse({
      name: raw.name ?? "",
      businessName: raw.businessName ?? "",
      phone: fixSpreadsheetPhone(raw.phone),
      phone2: fixSpreadsheetPhone(raw.phone2),
      address: raw.address ?? "",
      areaId: areaName ? PLACEHOLDER_AREA : "",
      type: type ?? "retail",
      creditLimit: raw.creditLimit ?? "",
      notes: raw.notes ?? "",
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        const column = CUSTOMER_IMPORT_COLUMNS.find((c) => c.key === field)?.header ?? field;
        errors.push(column ? `${column}: ${issue.message}` : issue.message);
      }
    }
    const phone = parsed.success ? parsed.data.phone : null;
    if (phone) {
      const clash = taken.get(phone);
      if (clash) errors.push(`Phone already used by ${clash.name} (${clash.code})`);
      else if (seen.has(phone)) errors.push(`Phone repeats line ${seen.get(phone)}`);
      else seen.set(phone, line);
    }
    out.push({
      line,
      cells: [
        (raw.businessName ?? "").trim() ? `${raw.businessName?.trim()} (${(raw.name ?? "").trim()})` : (raw.name ?? "").trim(),
        phone ? formatPhone(phone) : (raw.phone ?? ""),
        areaName ? `${areaName}${areaByName.has(areaName.toLowerCase()) ? "" : " (new)"}` : "—",
        parsed.success ? `${parsed.data.type === "wholesale" ? "Wholesale" : "Retail"} · ${parsed.data.creditLimit ? formatMoney(parsed.data.creditLimit) : "cash only"}` : "",
      ],
      errors,
    });
    if (!errors.length && parsed.success) valid.push({ data: parsed.data, area: areaName });
  });
  const needed = new Set(valid.map((v) => v.area.toLowerCase()).filter(Boolean));
  return { rows: out, valid, newAreas: [...newAreas.entries()].filter(([k]) => needed.has(k)).map(([, v]) => v) };
}

export async function previewCustomerImport(rows: CustomerImportRow[]): Promise<ImportPreview> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "The file has no customer rows." };
  const c = await check(rows);
  return {
    ok: true,
    rows: c.rows,
    validCount: c.valid.length,
    truncated: rows.length > MAX_IMPORT_ROWS,
    notes: c.newAreas.length ? [`New areas will be created: ${c.newAreas.join(", ")}`] : [],
  };
}

/** Checks again on the server and imports every valid row in one transaction. */
export async function commitCustomerImport(rows: CustomerImportRow[]): Promise<ImportCommit> {
  const auth = await authorizeAction("customers.manage");
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "The file has no customer rows." };
  const c = await check(rows);
  if (!c.valid.length) return { ok: false, error: "No rows are valid. Fix the file and try again." };
  const user = auth.user;
  const db = await getDb();
  try {
    await db.transaction(async (tx) => {
      const areaIds = new Map((await tx.select({ id: schema.areas.id, name: schema.areas.name }).from(schema.areas)).map((a) => [a.name.toLowerCase(), a.id]));
      for (const name of c.newAreas) {
        const [created] = await tx.insert(schema.areas).values({ name }).returning({ id: schema.areas.id });
        areaIds.set(name.toLowerCase(), created.id);
      }
      for (const { data, area } of c.valid) {
        const n = await tx.execute<{ n: string }>(sql.raw(`select nextval('customer_code_seq')::text as n`));
        await tx.insert(schema.customers).values({
          ...data,
          phone: data.phone!,
          creditLimit: data.creditLimit ?? 0,
          areaId: area ? areaIds.get(area.toLowerCase())! : null,
          code: `CUS-${n.rows[0].n.padStart(5, "0")}`,
          createdById: user.id,
        });
      }
      await audit(
        {
          actor: { id: user.id, fullName: user.fullName, role: user.role },
          action: "customer.import",
          entityType: "customer",
          summary: `Imported ${c.valid.length} customer${c.valid.length === 1 ? "" : "s"} from a spreadsheet${c.newAreas.length ? ` and created ${c.newAreas.length} area${c.newAreas.length === 1 ? "" : "s"}` : ""}`,
          metadata: { imported: c.valid.length, skipped: c.rows.length - c.valid.length, newAreas: c.newAreas },
        },
        tx,
      );
    });
  } catch (error) {
    console.error("[customer import] failed", error);
    return { ok: false, error: "The import failed and nothing was saved. Someone may have added one of these phone numbers meanwhile — check again." };
  }
  invalidate("customers");
  revalidatePath("/customers", "layout");
  const skipped = c.rows.length - c.valid.length;
  return {
    ok: true,
    imported: c.valid.length,
    skipped,
    message: `Imported ${c.valid.length} customer${c.valid.length === 1 ? "" : "s"}${c.newAreas.length ? `, created ${c.newAreas.length} area${c.newAreas.length === 1 ? "" : "s"}` : ""}${skipped ? `. ${skipped} row${skipped === 1 ? " was" : "s were"} skipped.` : "."}`,
  };
}
