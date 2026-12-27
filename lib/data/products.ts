import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { likePattern } from "./search";
import { productIdForUnitCode, unitRangesFor } from "./unit-barcodes";
import type { SerialRanges } from "@/lib/unit-barcodes";

export const PRODUCT_PAGE_SIZE = 24;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ---------------- Categories ---------------- */

export type CategoryRow = {
  id: string;
  name: string;
  parentId: string | null;
  description: string | null;
  isActive: boolean;
  productCount: number;
  activeProductCount: number;
};

/** All categories with product counts, ordered parent → children. */
export async function listCategories(): Promise<CategoryRow[]> {
  const db = await getDb();
  const { categories: c, products: p } = schema;
  const rows = await db
    .select({
      id: c.id,
      name: c.name,
      parentId: c.parentId,
      description: c.description,
      isActive: c.isActive,
      productCount: count(p.id),
      activeProductCount: sql<number>`count(${p.id}) filter (where ${p.isActive})`.mapWith(Number),
    })
    .from(c)
    .leftJoin(p, eq(p.categoryId, c.id))
    .groupBy(c.id)
    .orderBy(asc(c.name));

  const parents = rows.filter((r) => !r.parentId);
  const ordered: CategoryRow[] = [];
  for (const parent of parents) {
    ordered.push(parent);
    ordered.push(...rows.filter((r) => r.parentId === parent.id));
  }
  return ordered;
}

/** Options for <select>: active categories, sub-categories labelled "Parent › Child". */
export async function categoryOptions(includeId?: string | null) {
  const all = await listCategories();
  const byId = new Map(all.map((c) => [c.id, c]));
  return all
    .filter((c) => c.isActive || c.id === includeId)
    .map((c) => ({
      id: c.id,
      label: c.parentId ? `${byId.get(c.parentId)?.name ?? "?"} › ${c.name}` : c.name,
      isParent: !c.parentId,
    }));
}

/* ---------------- Products ---------------- */

export type ProductFilters = {
  q?: string;
  categoryId?: string;
  status?: string; // "active" (default) | "inactive" | "all"
  /** "name" (default) | "price-asc" | "price-desc" | "newest" | "stock-asc" */
  sort?: string;
  /** "" (any) | "in" | "low" | "out" — warehouse availability. */
  stock?: string;
  page: number;
};

export const PRODUCT_SORTS = {
  name: "Name A–Z",
  newest: "Newest first",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
  "stock-asc": "Stock: lowest first",
} as const;
export type ProductSort = keyof typeof PRODUCT_SORTS;

/** Warehouse availability (on hand − reserved); products that never moved count as zero. */
const availableQty = sql`(coalesce(${schema.warehouseStock.onHand}, 0) - coalesce(${schema.warehouseStock.reserved}, 0))`;
const isLowStock = sql`${schema.products.reorderLevel} > 0 and ${availableQty} <= ${schema.products.reorderLevel} and ${availableQty} > 0`;
const isOutOfStock = sql`${availableQty} <= 0`;

/** First photo of each product, as a correlated sub-query. */
function coverFileId() {
  return sql<string | null>`(
    select ${schema.productImages.fileId} from ${schema.productImages}
    where ${schema.productImages.productId} = ${schema.products.id}
    order by ${schema.productImages.sortOrder}, ${schema.productImages.createdAt}
    limit 1
  )`;
}

export async function listProducts(filters: ProductFilters) {
  const db = await getDb();
  const { products: p, categories: c } = schema;
  const where: SQL[] = [];

  if (filters.q) {
    const pattern = likePattern(filters.q);
    const unitProductId = await productIdForUnitCode(filters.q);
    where.push(
      or(ilike(p.name, pattern), ilike(p.sku, pattern), ilike(p.barcode, pattern), unitProductId ? eq(p.id, unitProductId) : undefined)!,
    );
  }
  if (filters.categoryId && UUID_RE.test(filters.categoryId)) {
    // A top-level category also includes its sub-categories.
    where.push(
      sql`${p.categoryId} in (select ${c.id} from ${c} where ${c.id} = ${filters.categoryId} or ${c.parentId} = ${filters.categoryId})`,
    );
  }
  if (filters.status === "inactive") where.push(eq(p.isActive, false));
  else if (filters.status !== "all") where.push(eq(p.isActive, true));
  if (filters.stock === "in") where.push(sql`${availableQty} > 0`);
  else if (filters.stock === "low") where.push(isLowStock);
  else if (filters.stock === "out") where.push(isOutOfStock);

  const condition = where.length ? and(...where) : undefined;
  const order =
    filters.sort === "price-asc"
      ? [asc(p.sellingPrice), asc(p.name)]
      : filters.sort === "price-desc"
        ? [desc(p.sellingPrice), asc(p.name)]
        : filters.sort === "newest"
          ? [desc(p.createdAt), asc(p.name)]
          : filters.sort === "stock-asc"
            ? [asc(availableQty), asc(p.name)]
            : [desc(p.isActive), asc(p.name)];
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        unit: p.unit,
        packSize: p.packSize,
        costPrice: p.costPrice,
        sellingPrice: p.sellingPrice,
        isActive: p.isActive,
        categoryName: c.name,
        coverFileId: coverFileId(),
        reorderLevel: p.reorderLevel,
        available: sql<number>`${availableQty}`.mapWith(Number),
        createdAt: p.createdAt,
      })
      .from(p)
      .innerJoin(c, eq(c.id, p.categoryId))
      .leftJoin(schema.warehouseStock, eq(schema.warehouseStock.productId, p.id))
      .where(condition)
      .orderBy(...order)
      .limit(PRODUCT_PAGE_SIZE)
      .offset((filters.page - 1) * PRODUCT_PAGE_SIZE),
    db
      .select({ total: count() })
      .from(p)
      .leftJoin(schema.warehouseStock, eq(schema.warehouseStock.productId, p.id))
      .where(condition),
  ]);
  return { rows, total };
}

/** Catalogue summary for the products page tiles: stock health and catalogue gaps. */
export async function productCatalogueStats() {
  const db = await getDb();
  const { products: p } = schema;
  const [row] = await db
    .select({
      active: sql<number>`count(*) filter (where ${p.isActive})`.mapWith(Number),
      inactive: sql<number>`count(*) filter (where not ${p.isActive})`.mapWith(Number),
      low: sql<number>`count(*) filter (where ${p.isActive} and ${isLowStock})`.mapWith(Number),
      out: sql<number>`count(*) filter (where ${p.isActive} and ${isOutOfStock})`.mapWith(Number),
      noPhoto: sql<number>`count(*) filter (where ${p.isActive} and not exists (select 1 from ${schema.productImages} where ${schema.productImages.productId} = ${p.id}))`.mapWith(Number),
      newThisMonth: sql<number>`count(*) filter (where ${p.createdAt} >= now() - interval '30 days')`.mapWith(Number),
    })
    .from(p)
    .leftJoin(schema.warehouseStock, eq(schema.warehouseStock.productId, p.id));
  return row ?? { active: 0, inactive: 0, low: 0, out: 0, noPhoto: 0, newThisMonth: 0 };
}

export async function getProduct(id: string) {
  if (!UUID_RE.test(id)) return null;
  const db = await getDb();
  const { products: p, categories: c } = schema;

  const [row] = await db
    .select({
      product: p,
      categoryName: c.name,
      categoryActive: c.isActive,
      parentCategoryName: sql<string | null>`(select parent.name from ${c} as parent where parent.id = ${c.parentId})`,
    })
    .from(p)
    .innerJoin(c, eq(c.id, p.categoryId))
    .where(eq(p.id, id));
  if (!row) return null;

  const [images, prices] = await Promise.all([
    db
      .select({ id: schema.productImages.id, fileId: schema.productImages.fileId, sortOrder: schema.productImages.sortOrder })
      .from(schema.productImages)
      .where(eq(schema.productImages.productId, id))
      .orderBy(asc(schema.productImages.sortOrder), asc(schema.productImages.createdAt)),
    db
      .select()
      .from(schema.productPriceHistory)
      .where(eq(schema.productPriceHistory.productId, id))
      .orderBy(desc(schema.productPriceHistory.createdAt), desc(schema.productPriceHistory.id))
      .limit(50),
  ]);

  return { ...row, images, prices };
}

/** Exact barcode or SKU match — used by the scanner lookup box. */
export async function findProductByCode(code: string) {
  const db = await getDb();
  const trimmed = code.trim();
  if (!trimmed) return [];
  // A unit barcode (21…) belongs to whichever product its block of serials was made for.
  const unitProductId = await productIdForUnitCode(trimmed);
  return db
    .select({ id: schema.products.id, name: schema.products.name })
    .from(schema.products)
    .where(
      or(
        eq(schema.products.barcode, trimmed),
        sql`upper(${schema.products.sku}) = upper(${trimmed})`,
        unitProductId ? eq(schema.products.id, unitProductId) : undefined,
      ),
    )
    .limit(5);
}

export type LabelProduct = {
  ranges: SerialRanges;
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  sellingPrice: number;
  unit: string;
};

async function withLabelRanges(rows: Omit<LabelProduct, "ranges">[]): Promise<LabelProduct[]> {
  const ranges = await unitRangesFor(rows.map((row) => row.id));
  return rows.map((row) => ({ ...row, ranges: ranges.get(row.id) ?? [] }));
}

export async function productsForLabels(ids: string[]): Promise<LabelProduct[]> {
  const valid = ids.filter((id) => UUID_RE.test(id)).slice(0, 200);
  if (valid.length === 0) return [];
  const db = await getDb();
  const p = schema.products;
  const rows = await db
    .select({ id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, sellingPrice: p.sellingPrice, unit: p.unit })
    .from(p)
    .where(inArray(p.id, valid));
  // Keep the order the ids were given in.
  const byId = new Map(rows.map((row) => [row.id, row]));
  return withLabelRanges([...new Set(valid)].flatMap((id) => byId.get(id) ?? []));
}

export async function searchProductsForLabels(q: string): Promise<LabelProduct[]> {
  const db = await getDb();
  const p = schema.products;
  const pattern = likePattern(q.trim());
  const rows = await db
    .select({ id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, sellingPrice: p.sellingPrice, unit: p.unit })
    .from(p)
    .where(and(eq(p.isActive, true), or(ilike(p.name, pattern), ilike(p.sku, pattern), ilike(p.barcode, pattern))))
    .orderBy(asc(p.name))
    .limit(12);
  return withLabelRanges(rows);
}

export async function productStats() {
  const db = await getDb();
  const p = schema.products;
  const [[products], [categories], [noBarcode]] = await Promise.all([
    db
      .select({ total: count(), active: sql<number>`count(*) filter (where ${p.isActive})`.mapWith(Number) })
      .from(p),
    db.select({ n: count() }).from(schema.categories).where(eq(schema.categories.isActive, true)),
    db
      .select({ n: count() })
      .from(p)
      .where(and(eq(p.isActive, true), sql`${p.barcode} is null`)),
  ]);
  return { total: products.total, active: products.active, categories: categories.n, withoutBarcode: noBarcode.n };
}
