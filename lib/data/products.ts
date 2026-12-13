import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { likePattern } from "./search";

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
  page: number;
};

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
    where.push(or(ilike(p.name, pattern), ilike(p.sku, pattern), ilike(p.barcode, pattern))!);
  }
  if (filters.categoryId && UUID_RE.test(filters.categoryId)) {
    // A top-level category also includes its sub-categories.
    where.push(
      sql`${p.categoryId} in (select ${c.id} from ${c} where ${c.id} = ${filters.categoryId} or ${c.parentId} = ${filters.categoryId})`,
    );
  }
  if (filters.status === "inactive") where.push(eq(p.isActive, false));
  else if (filters.status !== "all") where.push(eq(p.isActive, true));

  const condition = where.length ? and(...where) : undefined;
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
      })
      .from(p)
      .innerJoin(c, eq(c.id, p.categoryId))
      .where(condition)
      .orderBy(desc(p.isActive), asc(p.name))
      .limit(PRODUCT_PAGE_SIZE)
      .offset((filters.page - 1) * PRODUCT_PAGE_SIZE),
    db.select({ total: count() }).from(p).where(condition),
  ]);
  return { rows, total };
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
  return db
    .select({ id: schema.products.id, name: schema.products.name })
    .from(schema.products)
    .where(or(eq(schema.products.barcode, trimmed), sql`upper(${schema.products.sku}) = upper(${trimmed})`))
    .limit(5);
}

export type LabelProduct = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  sellingPrice: number;
  unit: string;
};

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
  return valid.map((id) => rows.find((r) => r.id === id)).filter((r): r is LabelProduct => !!r);
}

export async function searchProductsForLabels(q: string): Promise<LabelProduct[]> {
  const db = await getDb();
  const p = schema.products;
  const pattern = likePattern(q.trim());
  return db
    .select({ id: p.id, name: p.name, sku: p.sku, barcode: p.barcode, sellingPrice: p.sellingPrice, unit: p.unit })
    .from(p)
    .where(and(eq(p.isActive, true), or(ilike(p.name, pattern), ilike(p.sku, pattern), ilike(p.barcode, pattern))))
    .orderBy(asc(p.name))
    .limit(12);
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
