"use server";

import { inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { audit } from "@/lib/audit";
import { authorizeAction } from "@/lib/auth/dal";
import { MAX_IMPORT_ROWS, PRODUCT_IMPORT_COLUMNS, type ProductImportRow } from "@/lib/csv";
import { getDb, schema, type Transaction } from "@/lib/db";
import { skuFromSequence, UNIT_VALUES } from "@/lib/products";
import { productSchema } from "@/lib/validation";

export type CheckedRow = {
  line: number; // spreadsheet line number (header = 1)
  name: string;
  category: string;
  sku: string | null;
  barcode: string | null;
  sellingPrice: number | null;
  costPrice: number | null;
  errors: string[];
  newCategory: boolean;
};

type Validated = {
  checked: CheckedRow[];
  newCategories: string[];
  valid: {
    row: CheckedRow;
    data: {
      name: string;
      sku: string | null;
      barcode: string | null;
      unit: string;
      packSize: number;
      costPrice: number;
      sellingPrice: number;
      minSellingPrice: number | null;
      taxable: boolean;
      reorderLevel: number;
      description: string | null;
    };
  }[];
};

const YES = new Set(["yes", "y", "true", "1", "vat"]);
const NO = new Set(["", "no", "n", "false", "0"]);

async function validateRows(input: ProductImportRow[]): Promise<Validated> {
  const db = await getDb();
  const rows = input.slice(0, MAX_IMPORT_ROWS);

  const fileSkus = [...new Set(rows.map((r) => (r.sku ?? "").trim().toUpperCase()).filter(Boolean))];
  const fileBarcodes = [...new Set(rows.map((r) => (r.barcode ?? "").trim()).filter(Boolean))];

  const [categories, existingSkus, existingBarcodes] = await Promise.all([
    db.select({ id: schema.categories.id, name: schema.categories.name, isActive: schema.categories.isActive }).from(schema.categories),
    fileSkus.length
      ? db
          .select({ sku: sql<string>`upper(${schema.products.sku})` })
          .from(schema.products)
          .where(inArray(sql`upper(${schema.products.sku})`, fileSkus))
      : Promise.resolve([]),
    fileBarcodes.length
      ? db
          .select({ barcode: schema.products.barcode })
          .from(schema.products)
          .where(inArray(schema.products.barcode, fileBarcodes))
      : Promise.resolve([]),
  ]);

  const categoryByName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));
  const takenSkus = new Set(existingSkus.map((r) => r.sku));
  const takenBarcodes = new Set(existingBarcodes.map((r) => r.barcode));
  const seenSkus = new Map<string, number>();
  const seenBarcodes = new Map<string, number>();
  const newCategories = new Map<string, string>();

  const checked: CheckedRow[] = [];
  const valid: Validated["valid"] = [];

  rows.forEach((raw, index) => {
    const line = index + 2;
    const errors: string[] = [];
    const categoryName = (raw.category ?? "").trim();
    const vatText = (raw.vat ?? "").trim().toLowerCase();
    const unit = (raw.unit ?? "").trim().toLowerCase() || "pcs";

    if (!YES.has(vatText) && !NO.has(vatText)) errors.push("VAT must be yes or no");
    if (!(UNIT_VALUES as readonly string[]).includes(unit)) errors.push(`Unknown unit "${raw.unit}" (use ${UNIT_VALUES.join(", ")})`);

    // Category: existing (must be active) or new top-level category created on import.
    let newCategory = false;
    if (!categoryName) errors.push("Category is required");
    else {
      const existing = categoryByName.get(categoryName.toLowerCase());
      if (existing && !existing.isActive) errors.push(`Category "${existing.name}" is inactive`);
      if (!existing) {
        newCategory = true;
        if (categoryName.length > 80) errors.push("Category name is too long");
        else newCategories.set(categoryName.toLowerCase(), newCategories.get(categoryName.toLowerCase()) ?? categoryName);
      }
    }

    const parsed = productSchema.safeParse({
      name: raw.name ?? "",
      sku: raw.sku ?? "",
      barcode: raw.barcode ?? "",
      // Category is checked above by name; any valid uuid satisfies the shared schema here.
      categoryId: "00000000-0000-4000-8000-000000000000",
      unit: (UNIT_VALUES as readonly string[]).includes(unit) ? unit : "pcs",
      packSize: raw.packSize ?? "",
      costPrice: raw.costPrice ?? "",
      sellingPrice: raw.sellingPrice ?? "",
      minSellingPrice: raw.minSellingPrice ?? "",
      taxable: YES.has(vatText),
      reorderLevel: raw.reorderLevel ?? "",
      description: raw.description ?? "",
      priceReason: "",
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        // Report against the spreadsheet column the user typed, e.g. "selling_price".
        const column = PRODUCT_IMPORT_COLUMNS.find((c) => c.key === field)?.header ?? field;
        errors.push(column ? `${column}: ${issue.message}` : issue.message);
      }
    }

    const sku = parsed.success ? parsed.data.sku : null;
    const barcode = parsed.success ? parsed.data.barcode : null;
    if (sku) {
      if (takenSkus.has(sku)) errors.push(`SKU ${sku} already exists`);
      else if (seenSkus.has(sku)) errors.push(`SKU ${sku} repeats line ${seenSkus.get(sku)}`);
      else seenSkus.set(sku, line);
    }
    if (barcode) {
      if (takenBarcodes.has(barcode)) errors.push(`Barcode ${barcode} already exists`);
      else if (seenBarcodes.has(barcode)) errors.push(`Barcode ${barcode} repeats line ${seenBarcodes.get(barcode)}`);
      else seenBarcodes.set(barcode, line);
    }

    const row: CheckedRow = {
      line,
      name: (raw.name ?? "").trim(),
      category: categoryName,
      sku,
      barcode,
      sellingPrice: parsed.success ? parsed.data.sellingPrice : null,
      costPrice: parsed.success ? parsed.data.costPrice : null,
      errors,
      newCategory,
    };
    checked.push(row);

    if (errors.length === 0 && parsed.success) {
      const d = parsed.data;
      valid.push({
        row,
        data: {
          name: d.name,
          sku: d.sku,
          barcode: d.barcode,
          unit: d.unit,
          packSize: d.packSize,
          costPrice: d.costPrice ?? 0,
          sellingPrice: d.sellingPrice!,
          minSellingPrice: d.minSellingPrice,
          taxable: d.taxable,
          reorderLevel: d.reorderLevel,
          description: d.description,
        },
      });
    }
  });

  // Only offer to create categories that at least one valid row needs.
  const needed = new Set(valid.filter((v) => v.row.newCategory).map((v) => v.row.category.toLowerCase()));
  return { checked, newCategories: [...newCategories.entries()].filter(([k]) => needed.has(k)).map(([, v]) => v), valid };
}

export async function previewImport(rows: ProductImportRow[]): Promise<
  | { ok: true; rows: CheckedRow[]; newCategories: string[]; validCount: number; truncated: boolean }
  | { ok: false; error: string }
> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: "The file has no product rows." };

  const { checked, newCategories, valid } = await validateRows(rows);
  return { ok: true, rows: checked, newCategories, validCount: valid.length, truncated: rows.length > MAX_IMPORT_ROWS };
}

async function nextSku(tx: Transaction, taken: Set<string>): Promise<string> {
  for (;;) {
    const result = await tx.execute<{ n: string }>(sql.raw(`select nextval('product_sku_seq')::text as n`));
    const sku = skuFromSequence(Number(result.rows[0].n));
    if (taken.has(sku)) continue;
    const [exists] = await tx.select({ id: schema.products.id }).from(schema.products).where(sql`upper(${schema.products.sku}) = ${sku}`);
    if (!exists) return sku;
  }
}

/** Re-validates on the server (never trusts the preview) and imports every valid row in one transaction. */
export async function commitImport(
  rows: ProductImportRow[],
): Promise<{ ok: true; imported: number; skipped: number; categoriesCreated: number } | { ok: false; error: string }> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: "The file has no product rows." };

  const { checked, newCategories, valid } = await validateRows(rows);
  if (valid.length === 0) return { ok: false, error: "No rows are valid. Fix the file and try again." };

  const user = auth.user;
  const db = await getDb();
  try {
    await db.transaction(async (tx) => {
      const categoryIds = new Map(
        (await tx.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories)).map((c) => [
          c.name.toLowerCase(),
          c.id,
        ]),
      );
      for (const name of newCategories) {
        const [created] = await tx.insert(schema.categories).values({ name }).returning({ id: schema.categories.id });
        categoryIds.set(name.toLowerCase(), created.id);
      }

      const usedSkus = new Set(valid.map((v) => v.data.sku).filter((s): s is string => !!s));
      const imported: string[] = [];
      for (const { row, data } of valid) {
        const sku = data.sku ?? (await nextSku(tx, usedSkus));
        usedSkus.add(sku);
        const [product] = await tx
          .insert(schema.products)
          .values({ ...data, sku, categoryId: categoryIds.get(row.category.toLowerCase())!, createdById: user.id })
          .returning({ id: schema.products.id });
        await tx.insert(schema.productPriceHistory).values({
          productId: product.id,
          costPrice: data.costPrice,
          sellingPrice: data.sellingPrice,
          minSellingPrice: data.minSellingPrice,
          reason: "Imported from spreadsheet",
          changedById: user.id,
          changedByName: user.fullName,
        });
        imported.push(sku);
      }

      await audit(
        {
          actor: { id: user.id, fullName: user.fullName, role: user.role },
          action: "product.import",
          entityType: "product",
          summary: `Imported ${imported.length} product${imported.length === 1 ? "" : "s"} from a spreadsheet${
            newCategories.length ? ` and created ${newCategories.length} categor${newCategories.length === 1 ? "y" : "ies"}` : ""
          }`,
          metadata: {
            imported: imported.length,
            skipped: checked.length - valid.length,
            newCategories,
            skus: imported.slice(0, 50),
          },
        },
        tx,
      );
    });
  } catch (error) {
    console.error("[import] failed", error);
    return { ok: false, error: "The import failed and nothing was saved. Another user may have added the same SKU or barcode — preview again." };
  }

  invalidate("catalog", "stock");
  revalidatePath("/products");
  revalidatePath("/categories");
  return { ok: true, imported: valid.length, skipped: checked.length - valid.length, categoriesCreated: newCategories.length };
}
