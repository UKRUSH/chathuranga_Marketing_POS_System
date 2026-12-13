import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export const userRole = pgEnum("user_role", [
  "admin",
  "office",
  "inventory",
  "team_leader",
  "sales_rep",
]);

export const employeeStatus = pgEnum("employee_status", ["active", "inactive"]);

/* ------------------------------------------------------------------ */
/* Employees                                                           */
/* ------------------------------------------------------------------ */

/** Feeds the human-readable employee code: EMP-0001, EMP-0002… */
export const employeeCodeSeq = pgSequence("employee_code_seq", { startWith: 1 });

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    fullName: text("full_name").notNull(),
    nic: text("nic"),
    phone: text("phone").notNull(),
    email: text("email"),
    address: text("address"),
    designation: text("designation").notNull(),
    joinedOn: date("joined_on"),
    status: employeeStatus("status").notNull().default("active"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdById: uuid("created_by_id"),
  },
  (t) => [
    uniqueIndex("employees_code_key").on(t.code),
    uniqueIndex("employees_nic_key")
      .on(sql`lower(${t.nic})`)
      .where(sql`${t.nic} is not null`),
    index("employees_status_idx").on(t.status),
    index("employees_full_name_idx").on(t.fullName),
  ],
);

/* ------------------------------------------------------------------ */
/* Users (login accounts)                                              */
/* ------------------------------------------------------------------ */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** A login always belongs to one employee; bootstrap admin gets an employee record too. */
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    /** Stored lower-case. */
    username: text("username").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: userRole("role").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    mustChangePassword: boolean("must_change_password").notNull().default(true),
    failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_username_key").on(t.username),
    uniqueIndex("users_employee_id_key").on(t.employeeId),
    index("users_role_idx").on(t.role),
  ],
);

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 (hex) of the random token held in the cookie. The raw token is never stored. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId), index("sessions_expires_at_idx").on(t.expiresAt)],
);

/* ------------------------------------------------------------------ */
/* Audit log                                                           */
/* ------------------------------------------------------------------ */

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Null for anonymous events such as a failed login with an unknown username. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    /** Snapshot of who did it, so the log stays readable even if names change later. */
    actorName: text("actor_name"),
    actorRole: userRole("actor_role"),
    /** Dotted action key, e.g. `auth.login`, `employee.update`, `user.role_change`. */
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    summary: text("summary").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
  },
  (t) => [
    index("audit_logs_created_at_idx").on(t.createdAt),
    index("audit_logs_user_id_idx").on(t.userId),
    index("audit_logs_action_idx").on(t.action),
    index("audit_logs_entity_idx").on(t.entityType, t.entityId),
  ],
);

/* ------------------------------------------------------------------ */
/* Files (binary uploads such as product photos)                       */
/* ------------------------------------------------------------------ */

/** PostgreSQL bytea ⇄ Node Buffer (node-postgres returns Buffer, PGlite returns Uint8Array). */
const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType() {
    return "bytea";
  },
  fromDriver(value) {
    return Buffer.isBuffer(value) ? value : Buffer.from(value);
  },
  toDriver(value) {
    return value;
  },
});

export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  contentType: text("content_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  data: bytea("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
});

/* ------------------------------------------------------------------ */
/* Products & categories (Part 2)                                      */
/* ------------------------------------------------------------------ */

/** Auto SKUs (PRD-00001…) and in-store EAN-13 barcodes (200… range) for products without one. */
export const productSkuSeq = pgSequence("product_sku_seq", { startWith: 1 });
export const productBarcodeSeq = pgSequence("product_barcode_seq", { startWith: 1 });

const money = (name: string) => numeric(name, { precision: 14, scale: 2, mode: "number" });

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** One level of nesting: a sub-category points at a top-level category. */
    parentId: uuid("parent_id").references((): AnyPgColumn => categories.id, { onDelete: "restrict" }),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("categories_name_key").on(sql`lower(${t.name})`), index("categories_parent_idx").on(t.parentId)],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sku: text("sku").notNull(),
    barcode: text("barcode"),
    name: text("name").notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    /** Selling unit, e.g. pcs, box, kg. */
    unit: text("unit").notNull().default("pcs"),
    /** How many selling units are in one case/pack (for receiving and loading). */
    packSize: integer("pack_size").notNull().default(1),
    costPrice: money("cost_price").notNull().default(0),
    sellingPrice: money("selling_price").notNull(),
    /** Discount floor: POS can never sell below this. Null = selling price is the floor only if no discounts. */
    minSellingPrice: money("min_selling_price"),
    taxable: boolean("taxable").notNull().default(false),
    /** Low-stock alert threshold (used from Part 3). */
    reorderLevel: integer("reorder_level").notNull().default(0),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("products_sku_key").on(sql`upper(${t.sku})`),
    uniqueIndex("products_barcode_key")
      .on(t.barcode)
      .where(sql`${t.barcode} is not null`),
    index("products_name_idx").on(t.name),
    index("products_category_idx").on(t.categoryId),
    index("products_active_idx").on(t.isActive),
  ],
);

export const productImages = pgTable(
  "product_images",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id, { onDelete: "cascade" }),
    /** 0 = cover photo. */
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("product_images_product_idx").on(t.productId, t.sortOrder)],
);

/** Every price set for a product, newest last. The first row is the price at creation. */
export const productPriceHistory = pgTable(
  "product_price_history",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    costPrice: money("cost_price").notNull(),
    sellingPrice: money("selling_price").notNull(),
    minSellingPrice: money("min_selling_price"),
    reason: text("reason"),
    changedById: uuid("changed_by_id").references(() => users.id, { onDelete: "set null" }),
    changedByName: text("changed_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("product_price_history_product_idx").on(t.productId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Warehouse inventory (Part 3)                                        */
/* ------------------------------------------------------------------ */

/** Stock quantities in the product's selling unit (3 decimals for kg / l products). */
const qty = (name: string) => numeric(name, { precision: 14, scale: 3, mode: "number" });

export const stockMovementType = pgEnum("stock_movement_type", [
  "receipt", // goods received from a supplier (GRN)
  "adjustment", // approved correction (+/−)
  "damage", // sellable → damaged
  "damage_restore", // damaged → sellable (recorded by mistake / repaired)
  "damage_disposal", // damaged stock written off / returned to supplier
  "transfer_out", // warehouse → vehicle (Part 6)
  "transfer_in", // vehicle → warehouse (Part 6)
  "order_delivery", // delivered call-center order (Part 4/5)
  "sale", // POS sale (Part 7)
  "sale_void", // voided POS sale (Part 7)
  "customer_return", // returned by a customer (Part 8)
]);

export const adjustmentReason = pgEnum("adjustment_reason", [
  "opening_stock",
  "count_correction",
  "expired",
  "lost",
  "found",
  "other",
]);

export const documentStatus = pgEnum("document_status", ["draft", "pending", "posted", "rejected", "cancelled"]);

export const grnSeq = pgSequence("grn_seq", { startWith: 1 });
export const adjustmentSeq = pgSequence("adjustment_seq", { startWith: 1 });
export const damageSeq = pgSequence("damage_seq", { startWith: 1 });

/** Current warehouse balance per product. Always equal to the sum of its movements. */
export const warehouseStock = pgTable(
  "warehouse_stock",
  {
    productId: uuid("product_id")
      .primaryKey()
      .references(() => products.id, { onDelete: "restrict" }),
    onHand: qty("on_hand").notNull().default(0),
    /** Held for confirmed orders (Part 4). Available = on hand − reserved. */
    reserved: qty("reserved").notNull().default(0),
    damaged: qty("damaged").notNull().default(0),
    /** Weighted average cost of the sellable stock, updated by receipts. */
    avgCost: numeric("avg_cost", { precision: 14, scale: 4, mode: "number" }).notNull().default(0),
    lastMovementAt: timestamp("last_movement_at", { withTimezone: true }),
  },
  (t) => [
    // The database itself refuses negative stock, even if application code had a bug.
    check("warehouse_stock_on_hand_nonneg", sql`${t.onHand} >= 0`),
    check("warehouse_stock_reserved_nonneg", sql`${t.reserved} >= 0`),
    check("warehouse_stock_damaged_nonneg", sql`${t.damaged} >= 0`),
  ],
);

/** The stock ledger: one row per change. Never updated or deleted. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    type: stockMovementType("type").notNull(),
    /** Change to sellable on-hand stock (+ in, − out). */
    quantity: qty("quantity").notNull(),
    /** Change to the damaged bucket. */
    damagedQuantity: qty("damaged_quantity").notNull().default(0),
    /** Sellable on-hand after this movement (running balance for the stock card). */
    balanceAfter: qty("balance_after").notNull(),
    damagedAfter: qty("damaged_after").notNull(),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4, mode: "number" }),
    /** Source document, e.g. ("receipt", id) — the number is copied for display. */
    referenceType: text("reference_type"),
    referenceId: uuid("reference_id"),
    referenceNumber: text("reference_number"),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("stock_movements_product_idx").on(t.productId, t.createdAt),
    index("stock_movements_created_idx").on(t.createdAt),
    index("stock_movements_reference_idx").on(t.referenceType, t.referenceId),
  ],
);

/** Goods received notes. Drafts can be edited; posting adds the stock. */
export const stockReceipts = pgTable(
  "stock_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    supplierName: text("supplier_name").notNull(),
    supplierReference: text("supplier_reference"),
    receivedOn: date("received_on").notNull(),
    notes: text("notes"),
    status: documentStatus("status").notNull().default("draft"),
    totalCost: money("total_cost").notNull().default(0),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    postedById: uuid("posted_by_id").references(() => users.id, { onDelete: "set null" }),
    postedByName: text("posted_by_name"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("stock_receipts_number_key").on(t.number), index("stock_receipts_status_idx").on(t.status, t.createdAt)],
);

export const stockReceiptItems = pgTable(
  "stock_receipt_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    receiptId: uuid("receipt_id")
      .notNull()
      .references(() => stockReceipts.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    quantity: qty("quantity").notNull(),
    unitCost: money("unit_cost").notNull(),
    lineTotal: money("line_total").notNull(),
  },
  (t) => [index("stock_receipt_items_receipt_idx").on(t.receiptId)],
);

/** Requested corrections. They change stock only when approved by someone else. */
export const stockAdjustments = pgTable(
  "stock_adjustments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    reason: adjustmentReason("reason").notNull(),
    notes: text("notes"),
    status: documentStatus("status").notNull().default("pending"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedById: uuid("decided_by_id").references(() => users.id, { onDelete: "set null" }),
    decidedByName: text("decided_by_name"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
  },
  (t) => [
    uniqueIndex("stock_adjustments_number_key").on(t.number),
    index("stock_adjustments_status_idx").on(t.status, t.createdAt),
  ],
);

export const stockAdjustmentItems = pgTable(
  "stock_adjustment_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adjustmentId: uuid("adjustment_id")
      .notNull()
      .references(() => stockAdjustments.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    /** Signed change to sellable stock. */
    quantityChange: qty("quantity_change").notNull(),
    /** On-hand when the request was made (stock take: what the system said). */
    systemQuantity: qty("system_quantity").notNull(),
    /** Physically counted quantity, for stock takes. */
    countedQuantity: qty("counted_quantity"),
  },
  (t) => [index("stock_adjustment_items_adjustment_idx").on(t.adjustmentId)],
);

/** Damage register: each time sellable stock is found damaged. */
export const damagedStock = pgTable(
  "damaged_stock",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: text("number").notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    quantity: qty("quantity").notNull(),
    reason: text("reason").notNull(),
    photoFileId: uuid("photo_file_id").references(() => files.id, { onDelete: "set null" }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("damaged_stock_number_key").on(t.number), index("damaged_stock_product_idx").on(t.productId)],
);

export type Employee = typeof employees.$inferSelect;
export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type UserRole = (typeof userRole.enumValues)[number];
export type Category = typeof categories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type ProductPrice = typeof productPriceHistory.$inferSelect;
export type StockMovement = typeof stockMovements.$inferSelect;
export type StockMovementType = (typeof stockMovementType.enumValues)[number];
export type AdjustmentReason = (typeof adjustmentReason.enumValues)[number];
