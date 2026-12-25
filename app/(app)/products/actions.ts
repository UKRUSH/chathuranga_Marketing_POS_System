"use server";

import { and, asc, count, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { redirect } from "next/navigation";
import { audit, diff } from "@/lib/audit";
import { authorizeAction, type CurrentUser } from "@/lib/auth/dal";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import { MAX_IMAGE_BYTES, saveFile, sniffImageType } from "@/lib/files";
import { can } from "@/lib/auth/permissions";
import { formatMoney, todayIso } from "@/lib/format";
import { StockError } from "@/lib/inventory";
import { formatQty, inStoreEan13, parseMoney, parseQuantity, skuFromSequence } from "@/lib/products";
import { receiveImmediately } from "@/lib/receipts";
import { tracksUnitBarcodes } from "@/lib/unit-barcodes";
import { formValues, productSchema, validationError, type FormState, type ProductInput } from "@/lib/validation";

const MAX_IMAGES = 8;
const actorOf = (u: CurrentUser) => ({ id: u.id, fullName: u.fullName, role: u.role });

function parseProduct(formData: FormData) {
  const text = (key: string) => String(formData.get(key) ?? "");
  return productSchema.safeParse({
    name: text("name"),
    sku: text("sku"),
    barcode: text("barcode"),
    categoryId: text("categoryId"),
    unit: text("unit"),
    packSize: text("packSize"),
    costPrice: text("costPrice"),
    sellingPrice: text("sellingPrice"),
    minSellingPrice: text("minSellingPrice"),
    taxable: formData.get("taxable") === "on",
    reorderLevel: text("reorderLevel"),
    description: text("description"),
    priceReason: text("priceReason"),
  });
}

/** Uniqueness of SKU/barcode and a usable category. Returns field errors or null. */
async function checkProduct(data: ProductInput, selfId?: string, currentCategoryId?: string) {
  const db = await getDb();
  const p = schema.products;
  const errors: Record<string, string[]> = {};

  if (data.sku) {
    const [clash] = await db
      .select({ name: p.name })
      .from(p)
      .where(and(sql`upper(${p.sku}) = ${data.sku}`, selfId ? ne(p.id, selfId) : undefined));
    if (clash) errors.sku = [`Already used by "${clash.name}"`];
  }
  if (data.barcode) {
    const [clash] = await db
      .select({ name: p.name })
      .from(p)
      .where(and(eq(p.barcode, data.barcode), selfId ? ne(p.id, selfId) : undefined));
    if (clash) errors.barcode = [`Already used by "${clash.name}"`];
  }
  const [category] = await db
    .select({ isActive: schema.categories.isActive })
    .from(schema.categories)
    .where(eq(schema.categories.id, data.categoryId));
  if (!category) errors.categoryId = ["Choose a category"];
  else if (!category.isActive && data.categoryId !== currentCategoryId) errors.categoryId = ["That category is inactive"];

  return Object.keys(errors).length ? errors : null;
}

async function nextval(db: Database | Transaction, seq: "product_sku_seq" | "product_barcode_seq"): Promise<number> {
  // `seq` is one of two fixed names (typed union), so inlining it is safe.
  const result = await db.execute<{ n: string }>(sql.raw(`select nextval('${seq}')::text as n`));
  return Number(result.rows[0].n);
}

/** Next unused SKU (skips any value someone typed by hand). */
async function generateSku(tx: Transaction): Promise<string> {
  for (;;) {
    const sku = skuFromSequence(await nextval(tx, "product_sku_seq"));
    const [taken] = await tx.select({ id: schema.products.id }).from(schema.products).where(sql`upper(${schema.products.sku}) = ${sku}`);
    if (!taken) return sku;
  }
}

/** Most units one opening-stock entry may add (each countable unit gets its own barcode). */
const MAX_OPENING_UNITS = 100_000;

/**
 * Optional opening stock typed on the new-product form. Returns the quantity and unit cost, nothing
 * when left empty, or field errors. Needs `inventory.manage`, like any goods receipt.
 */
function parseOpeningStock(formData: FormData, data: ProductInput, user: CurrentUser) {
  const rawQty = String(formData.get("openingQuantity") ?? "").trim();
  if (!rawQty || rawQty === "0") return { ok: true as const, opening: null };
  if (!can(user.role, "inventory.manage")) {
    return { ok: false as const, errors: { openingQuantity: ["Only inventory staff can add stock. Leave this empty and ask them to receive it."] } };
  }
  const quantity = parseQuantity(rawQty, data.unit);
  if (Number.isNaN(quantity) || quantity <= 0) {
    return { ok: false as const, errors: { openingQuantity: [data.unit === "kg" || data.unit === "l" ? "Enter a number (up to 3 decimals)" : "Enter a whole number"] } };
  }
  if (quantity > MAX_OPENING_UNITS) return { ok: false as const, errors: { openingQuantity: [`At most ${MAX_OPENING_UNITS.toLocaleString("en-US")} at a time`] } };

  const rawCost = String(formData.get("openingUnitCost") ?? "").trim();
  const unitCost = rawCost ? parseMoney(rawCost) : (data.costPrice ?? 0);
  if (Number.isNaN(unitCost)) return { ok: false as const, errors: { openingUnitCost: ["Enter an amount like 120 or 120.50"] } };
  return { ok: true as const, opening: { quantity, unitCost } };
}

export async function createProduct(_prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const parsed = parseProduct(formData);
  if (!parsed.success) return validationError(parsed.error, values);
  const problems = await checkProduct(parsed.data);
  const openingStock = parseOpeningStock(formData, parsed.data, auth.user);
  if (problems || !openingStock.ok) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors: { ...problems, ...(openingStock.ok ? {} : openingStock.errors) },
      values,
    };
  }
  const opening = openingStock.opening;

  const { priceReason, ...data } = parsed.data;
  const user = auth.user;
  const db = await getDb();

  let id: string;
  try {
    id = await db.transaction(async (tx) => {
      const sku = data.sku ?? (await generateSku(tx));
      const [created] = await tx
        .insert(schema.products)
        .values({ ...data, sku, sellingPrice: data.sellingPrice!, costPrice: data.costPrice ?? 0, createdById: user.id })
        .returning({ id: schema.products.id });
      await tx.insert(schema.productPriceHistory).values({
        productId: created.id,
        costPrice: data.costPrice ?? 0,
        sellingPrice: data.sellingPrice!,
        minSellingPrice: data.minSellingPrice,
        reason: priceReason ?? "Initial price",
        changedById: user.id,
        changedByName: user.fullName,
      });
      await audit(
        {
          actor: actorOf(user),
          action: "product.create",
          entityType: "product",
          entityId: created.id,
          summary: `Added product "${data.name}" (${sku}) at ${formatMoney(data.sellingPrice)}`,
          metadata: { sku, barcode: data.barcode, sellingPrice: data.sellingPrice, costPrice: data.costPrice ?? 0 },
        },
        tx,
      );

      // Opening stock is received like any delivery: a posted GRN, a ledger row and, for countable
      // units, one barcode per unit.
      if (opening) {
        const receipt = await receiveImmediately(tx, {
          productId: created.id,
          quantity: opening.quantity,
          unitCost: opening.unitCost,
          supplierName: "Opening stock",
          receivedOn: todayIso(),
          notes: `Entered with the new product ${sku}`,
          user,
        });
        await audit(
          {
            actor: actorOf(user),
            action: "inventory.receipt_post",
            entityType: "receipt",
            entityId: receipt.id,
            summary: `Opening stock of ${formatQty(opening.quantity, data.unit)} for "${data.name}" (${receipt.number})${
              tracksUnitBarcodes(data.unit) ? ` with ${opening.quantity} unit barcode${opening.quantity === 1 ? "" : "s"}` : ""
            }`,
            metadata: { productId: created.id, quantity: opening.quantity, unitCost: opening.unitCost },
          },
          tx,
        );
      }
      return created.id;
    });
  } catch (error) {
    if (error instanceof StockError) return { status: "error", message: error.message, values };
    throw error;
  }

  invalidate("catalog", "stock", "notifications");
  revalidatePath("/products");
  revalidatePath("/inventory", "layout");
  redirect(`/products/${id}?created=1${opening ? "&stocked=1" : ""}`);
}

export async function updateProduct(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const values = formValues(formData);

  const parsed = parseProduct(formData);
  if (!parsed.success) return validationError(parsed.error, values);

  const db = await getDb();
  const [before] = await db.select().from(schema.products).where(eq(schema.products.id, id));
  if (!before) return { status: "error", message: "This product no longer exists." };

  const problems = await checkProduct(parsed.data, id, before.categoryId);
  if (problems) return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: problems, values };

  const { priceReason, ...rest } = parsed.data;
  const data = { ...rest, sku: rest.sku ?? before.sku, costPrice: rest.costPrice ?? 0, sellingPrice: rest.sellingPrice! };
  const changes = diff(before, data);
  const priceChanged = ["costPrice", "sellingPrice", "minSellingPrice"].some((k) => k in changes);
  const user = auth.user;

  if (Object.keys(changes).length > 0) {
    await db.transaction(async (tx) => {
      await tx
        .update(schema.products)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(schema.products.id, id));

      if (priceChanged) {
        await tx.insert(schema.productPriceHistory).values({
          productId: id,
          costPrice: data.costPrice,
          sellingPrice: data.sellingPrice,
          minSellingPrice: data.minSellingPrice,
          reason: priceReason,
          changedById: user.id,
          changedByName: user.fullName,
        });
        await audit(
          {
            actor: actorOf(user),
            action: "product.price_change",
            entityType: "product",
            entityId: id,
            summary: `Changed price of "${data.name}" from ${formatMoney(before.sellingPrice)} to ${formatMoney(data.sellingPrice)}`,
            metadata: {
              changes: Object.fromEntries(
                Object.entries(changes).filter(([k]) => ["costPrice", "sellingPrice", "minSellingPrice"].includes(k)),
              ),
              ...(priceReason ? { reason: priceReason } : {}),
            },
          },
          tx,
        );
      }

      const otherChanges = Object.fromEntries(
        Object.entries(changes).filter(([k]) => !["costPrice", "sellingPrice", "minSellingPrice"].includes(k)),
      );
      if (Object.keys(otherChanges).length > 0) {
        await audit(
          {
            actor: actorOf(user),
            action: "product.update",
            entityType: "product",
            entityId: id,
            summary: `Updated "${data.name}" (${data.sku}): ${Object.keys(otherChanges).join(", ")}`,
            metadata: { changes: otherChanges },
          },
          tx,
        );
      }
    });
  }

  invalidate("catalog", "stock");
  revalidatePath("/products");
  revalidatePath(`/products/${id}`);
  redirect(`/products/${id}?updated=1`);
}

/** Products are deactivated, never deleted: their sales and stock history must stay readable. */
export async function setProductActive(id: string, active: boolean): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };

  const db = await getDb();
  const [row] = await db
    .select({ product: schema.products, categoryActive: schema.categories.isActive })
    .from(schema.products)
    .innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(eq(schema.products.id, id));
  if (!row) return { status: "error", message: "This product no longer exists." };
  if (row.product.isActive === active) return { status: "success", message: "No change needed." };
  if (active && !row.categoryActive) {
    return { status: "error", message: "Its category is inactive. Activate the category or move the product first." };
  }

  await db.transaction(async (tx) => {
    await tx.update(schema.products).set({ isActive: active, updatedAt: new Date() }).where(eq(schema.products.id, id));
    await audit(
      {
        actor: actorOf(auth.user),
        action: "product.status",
        entityType: "product",
        entityId: id,
        summary: `${active ? "Reactivated" : "Deactivated"} product "${row.product.name}" (${row.product.sku})`,
        metadata: { changes: { isActive: { from: !active, to: active } } },
      },
      tx,
    );
  });

  invalidate("catalog", "stock");
  revalidatePath("/products");
  revalidatePath(`/products/${id}`);
  return {
    status: "success",
    message: active
      ? `"${row.product.name}" is available again.`
      : `"${row.product.name}" is hidden from orders and the POS. Its history is kept.`,
  };
}

/** Next free in-store EAN-13 (200… range) for products that have no manufacturer barcode. */
export async function generateBarcode(): Promise<{ ok: true; barcode: string } | { ok: false; error: string }> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { ok: false, error: auth.error };
  const db = await getDb();
  for (;;) {
    const barcode = inStoreEan13(await nextval(db, "product_barcode_seq"));
    const [taken] = await db.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.barcode, barcode));
    if (!taken) return { ok: true, barcode };
  }
}

/* ---------------- Photos ---------------- */

export async function uploadProductImage(productId: string, formData: FormData): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };

  const file = formData.get("image");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose a photo to upload." };
  if (file.size > MAX_IMAGE_BYTES) return { status: "error", message: "That photo is too large (max 3 MB)." };

  const data = Buffer.from(await file.arrayBuffer());
  const contentType = sniffImageType(data);
  if (!contentType) return { status: "error", message: "Only JPEG, PNG or WebP photos are accepted." };

  const db = await getDb();
  const [product] = await db.select({ name: schema.products.name }).from(schema.products).where(eq(schema.products.id, productId));
  if (!product) return { status: "error", message: "This product no longer exists." };

  const [{ n }] = await db.select({ n: count() }).from(schema.productImages).where(eq(schema.productImages.productId, productId));
  if (n >= MAX_IMAGES) return { status: "error", message: `A product can have up to ${MAX_IMAGES} photos.` };

  await db.transaction(async (tx) => {
    const fileId = await saveFile(tx, { contentType, data, createdById: auth.user.id });
    await tx.insert(schema.productImages).values({ productId, fileId, sortOrder: n });
    await audit(
      {
        actor: actorOf(auth.user),
        action: "product.image_add",
        entityType: "product",
        entityId: productId,
        summary: `Added a photo to "${product.name}"`,
        metadata: { sizeKb: Math.round(data.length / 1024) },
      },
      tx,
    );
  });

  invalidate("catalog", "stock");
  revalidatePath(`/products/${productId}`);
  revalidatePath("/products");
  return { status: "success", message: "Photo added." };
}

async function loadImage(imageId: string) {
  const db = await getDb();
  const [row] = await db
    .select({ image: schema.productImages, productName: schema.products.name })
    .from(schema.productImages)
    .innerJoin(schema.products, eq(schema.products.id, schema.productImages.productId))
    .where(eq(schema.productImages.id, imageId));
  return row ?? null;
}

/** Rewrites sort order 0..n-1, with `firstId` (if given) as the cover. */
async function renumber(tx: Transaction, productId: string, firstId?: string) {
  const images = await tx
    .select({ id: schema.productImages.id })
    .from(schema.productImages)
    .where(eq(schema.productImages.productId, productId))
    .orderBy(asc(schema.productImages.sortOrder), asc(schema.productImages.createdAt));
  const ordered = firstId ? [...images.filter((i) => i.id === firstId), ...images.filter((i) => i.id !== firstId)] : images;
  for (const [index, image] of ordered.entries()) {
    await tx.update(schema.productImages).set({ sortOrder: index }).where(eq(schema.productImages.id, image.id));
  }
}

export async function setCoverImage(imageId: string): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const row = await loadImage(imageId);
  if (!row) return { status: "error", message: "That photo no longer exists." };

  const db = await getDb();
  await db.transaction((tx) => renumber(tx, row.image.productId, imageId));
  invalidate("catalog", "stock");
  revalidatePath(`/products/${row.image.productId}`);
  revalidatePath("/products");
  return { status: "success", message: "Cover photo updated." };
}

export async function deleteProductImage(imageId: string): Promise<FormState> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok) return { status: "error", message: auth.error };
  const row = await loadImage(imageId);
  if (!row) return { status: "error", message: "That photo was already removed." };

  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.delete(schema.productImages).where(eq(schema.productImages.id, imageId));
    await tx.delete(schema.files).where(eq(schema.files.id, row.image.fileId));
    await renumber(tx, row.image.productId);
    await audit(
      {
        actor: actorOf(auth.user),
        action: "product.image_remove",
        entityType: "product",
        entityId: row.image.productId,
        summary: `Removed a photo from "${row.productName}"`,
      },
      tx,
    );
  });
  invalidate("catalog", "stock");
  revalidatePath(`/products/${row.image.productId}`);
  revalidatePath("/products");
  return { status: "success", message: "Photo removed." };
}
