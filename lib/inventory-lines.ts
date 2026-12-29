import "server-only";
import { inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { allowsFraction, parseMoney, parseQuantity } from "@/lib/products";

/**
 * Validates document lines posted from the browser as JSON. Every quantity is re-parsed
 * against the product's real unit (decimals only for kg / l), and products must be active.
 */

export type RawLine = { productId?: unknown; quantity?: unknown; unitCost?: unknown; sellingPrice?: unknown };
export type LineProduct = { id: string; name: string; unit: string; isActive: boolean; minSellingPrice: number | null };

export function readLines(formData: FormData): RawLine[] | null {
  try {
    const parsed = JSON.parse(String(formData.get("lines") ?? "[]"));
    return Array.isArray(parsed) ? (parsed as RawLine[]) : null;
  } catch {
    return null;
  }
}

export async function loadLineProducts(ids: string[]): Promise<Map<string, LineProduct>> {
  const valid = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!valid.length) return new Map();
  const db = await getDb();
  const rows = await db
    .select({ id: schema.products.id, name: schema.products.name, unit: schema.products.unit, isActive: schema.products.isActive, minSellingPrice: schema.products.minSellingPrice })
    .from(schema.products)
    .where(inArray(schema.products.id, valid));
  return new Map(rows.map((r) => [r.id, r]));
}

export type ParsedLine = {
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  unitCost: number | null;
  /** Only with withSellingPrice: the new selling price, or null when left blank. */
  sellingPrice: number | null;
};

/**
 * Returns parsed lines or a list of human-readable problems.
 * mode "in": positive quantity (+ unit cost when withCost, + optional selling price when withSellingPrice);
 * "signed": non-zero +/− quantity.
 */
export async function parseLines(
  raw: RawLine[],
  {
    mode,
    withCost = false,
    withSellingPrice = false,
    maxLines = 200,
  }: { mode: "in" | "signed"; withCost?: boolean; withSellingPrice?: boolean; maxLines?: number },
): Promise<{ ok: true; lines: ParsedLine[] } | { ok: false; errors: string[] }> {
  if (raw.length === 0) return { ok: false, errors: ["Add at least one product."] };
  if (raw.length > maxLines) return { ok: false, errors: [`At most ${maxLines} products per document.`] };

  const products = await loadLineProducts(raw.map((l) => String(l.productId ?? "")));
  const errors: string[] = [];
  const lines: ParsedLine[] = [];
  const seen = new Set<string>();

  raw.forEach((line, i) => {
    const product = products.get(String(line.productId ?? ""));
    const label = product ? `"${product.name}"` : `Line ${i + 1}`;
    if (!product) return void errors.push(`${label}: product not found.`);
    if (!product.isActive) return void errors.push(`${label} is inactive.`);
    if (seen.has(product.id)) return void errors.push(`${label} is listed twice — combine the quantities.`);
    seen.add(product.id);

    const quantity = parseQuantity(String(line.quantity ?? ""), product.unit, { signed: mode === "signed" });
    if (Number.isNaN(quantity)) {
      errors.push(
        `${label}: enter a ${mode === "signed" ? "+/− " : ""}${allowsFraction(product.unit) ? "number (up to 3 decimals)" : "whole number"}.`,
      );
      return;
    }
    if (mode === "in" && quantity <= 0) return void errors.push(`${label}: quantity must be more than zero.`);
    if (mode === "signed" && quantity === 0) return void errors.push(`${label}: the change can't be zero.`);
    if (Math.abs(quantity) > 1_000_000) return void errors.push(`${label}: quantity is too large.`);

    let unitCost: number | null = null;
    if (withCost) {
      unitCost = parseMoney(String(line.unitCost ?? ""));
      if (Number.isNaN(unitCost) || unitCost > 99_999_999) return void errors.push(`${label}: enter a valid unit cost.`);
    }
    let sellingPrice: number | null = null;
    const rawPrice = String(line.sellingPrice ?? "").trim();
    if (withSellingPrice && rawPrice !== "") {
      sellingPrice = parseMoney(rawPrice);
      if (Number.isNaN(sellingPrice) || sellingPrice <= 0 || sellingPrice > 99_999_999) {
        return void errors.push(`${label}: enter a valid selling price.`);
      }
      if (product.minSellingPrice != null && sellingPrice < product.minSellingPrice) {
        return void errors.push(`${label}: the selling price can't be below its minimum price (Rs ${product.minSellingPrice.toFixed(2)}).`);
      }
    }
    lines.push({ productId: product.id, name: product.name, unit: product.unit, quantity, unitCost, sellingPrice });
  });

  return errors.length ? { ok: false, errors } : { ok: true, lines };
}
