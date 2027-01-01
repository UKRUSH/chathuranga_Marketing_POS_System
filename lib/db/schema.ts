import { sql } from "drizzle-orm";
import {
  bigint,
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
  primaryKey,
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
  "outlet_employee",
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
    /** New selling price set with this restock; applied to the product when the receipt is posted. Null = unchanged. */
    sellingPrice: money("selling_price"),
  },
  (t) => [index("stock_receipt_items_receipt_idx").on(t.receiptId)],
);

/**
 * Where a block of unit barcodes came from: a posted goods receipt (restock, or opening stock
 * entered with a new product), or stock that was already on the shelf before it was labelled.
 */
export const unitBarcodeSource = pgEnum("unit_barcode_source", ["receipt", "existing_stock"]);

/**
 * One row per stock intake of a countable product: a block of serial numbers, one per unit
 * (see lib/unit-barcodes.ts). Never updated or deleted. Blocks never overlap — allocation locks
 * the table, and the migration adds an exclusion constraint on the range as a second guard.
 */
export const unitBarcodeBatches = pgTable(
  "unit_barcode_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    firstSerial: bigint("first_serial", { mode: "number" }).notNull(),
    lastSerial: bigint("last_serial", { mode: "number" }).notNull(),
    quantity: integer("quantity").notNull(),
    source: unitBarcodeSource("source").notNull(),
    receiptId: uuid("receipt_id").references(() => stockReceipts.id, { onDelete: "restrict" }),
    /** The receipt line that brought the stock in: at most one block per line. */
    receiptItemId: uuid("receipt_item_id").references(() => stockReceiptItems.id, { onDelete: "restrict" }),
    referenceNumber: text("reference_number"),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("unit_barcode_batches_first_key").on(t.firstSerial),
    uniqueIndex("unit_barcode_batches_receipt_item_key")
      .on(t.receiptItemId)
      .where(sql`${t.receiptItemId} is not null`),
    index("unit_barcode_batches_product_idx").on(t.productId, t.createdAt),
    index("unit_barcode_batches_receipt_idx").on(t.receiptId),
    check("unit_barcode_batches_range", sql`${t.firstSerial} >= 1 and ${t.lastSerial} >= ${t.firstSerial}`),
    check("unit_barcode_batches_quantity", sql`${t.quantity} = ${t.lastSerial} - ${t.firstSerial} + 1`),
  ],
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

/* ------------------------------------------------------------------ */
/* Customers & call-center orders (Part 4)                             */
/* ------------------------------------------------------------------ */

export const customerType = pgEnum("customer_type", ["retail", "wholesale"]);

export const orderStatus = pgEnum("order_status", [
  "draft",
  "confirmed", // stock reserved
  "assigned", // given to a delivery team (Part 5)
  "out_for_delivery", // Part 5
  "delivered", // Part 5
  "partially_delivered", // Part 5
  "failed", // Part 5
  "closed", // paid / settled (Part 8)
  "cancelled", // stock released
]);

export const customerCodeSeq = pgSequence("customer_code_seq", { startWith: 1 });
export const orderSeq = pgSequence("order_seq", { startWith: 1 });

/** Delivery areas / routes. Customers and orders belong to one; teams cover several (Part 5). */
export const areas = pgTable(
  "areas",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("areas_name_key").on(sql`lower(${t.name})`)],
);

/**
 * Sales routes (add-on): an ordered list of customers a team visits on dates picked on a calendar.
 * Separate from areas — an area is where a customer is; a route is the round that visits them.
 * Each customer is on at most one route (customers.route_id). Deleting a route frees its customers.
 */
export const routes = pgTable(
  "routes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Route number, e.g. RT-001 — unique, shown beside the name. */
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /** The team that usually runs the route (optional). */
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "set null" }),
    /** The route's own vehicle: filled into its visit days (each day can still be changed). */
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("routes_name_key").on(sql`lower(${t.name})`),
    uniqueIndex("routes_code_key").on(sql`lower(${t.code})`),
    index("routes_team_idx").on(t.teamId),
  ],
);

/** Monthly route changes and the last month generated for a recurring visit. */
export const routeSchedules = pgTable("route_schedules", {
  routeId: uuid("route_id").notNull().references(() => routes.id, { onDelete: "cascade" }),
  month: date("month").notNull(),
  permanent: boolean("permanent").notNull(),
  originalDay: integer("original_day"),
  visitDate: date("visit_date"),
  day: integer("day").notNull(),
  generatedThrough: date("generated_through"),
}, t => [
  primaryKey({ columns: [t.routeId, t.month, t.permanent] }),
  check("route_schedule_day", sql`${t.day} between 1 and 31`),
]);

/** One row per route and visit date. */
export const routeVisits = pgTable(
  "route_visits",
  {
    routeId: uuid("route_id")
      .notNull()
      .references(() => routes.id, { onDelete: "cascade" }),
    visitDate: date("visit_date").notNull(),
    /** The vehicle that runs the route that day (optional). One route per vehicle per day. */
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.routeId, t.visitDate] }),
    index("route_visits_date_idx").on(t.visitDate),
    uniqueIndex("route_visits_vehicle_day_key")
      .on(t.vehicleId, t.visitDate)
      .where(sql`${t.vehicleId} is not null`),
  ],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    /** Contact person. */
    name: text("name").notNull(),
    /** Shop / business name, if any. */
    businessName: text("business_name"),
    /** Normalised local format 07XXXXXXXX — the main search key, unique. */
    phone: text("phone").notNull(),
    phone2: text("phone2"),
    /** National identity card number (old 9 digits + V/X, or new 12 digits), upper-case. Optional, unique. */
    nic: text("nic"),
    address: text("address"),
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "restrict" }),
    /** The sales route the customer is on, if any (add-on). */
    routeId: uuid("route_id").references(() => routes.id, { onDelete: "set null" }),
    /** Visiting order on the route: 1 = first stop. */
    routeStop: integer("route_stop"),
    type: customerType("type").notNull().default("retail"),
    /** Maximum unpaid balance allowed (enforced from Part 8). 0 = cash only. */
    creditLimit: money("credit_limit").notNull().default(0),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("customers_code_key").on(t.code),
    uniqueIndex("customers_phone_key").on(t.phone),
    uniqueIndex("customers_nic_key")
      .on(t.nic)
      .where(sql`${t.nic} is not null`),
    index("customers_name_idx").on(t.name),
    index("customers_area_idx").on(t.areaId),
    index("customers_route_idx").on(t.routeId, t.routeStop),
  ],
);

export const orders = pgTable(
  "orders",
  {
    planRouteId: uuid("plan_route_id").references(()=>routes.id,{onDelete:"restrict"}),
    shipmentPackage: text("shipment_package"),
    planStart: date("plan_start"),
    /** On a free package order: the plan order it was given for (one per plan). */
    freeForOrderId: uuid("free_for_order_id").references((): AnyPgColumn => orders.id),
    peopleCount: integer("people_count").notNull().default(1),
    id: uuid("id").primaryKey().defaultRandom(),
    /** ORD-2026-000123 */
    number: text("number").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    status: orderStatus("status").notNull().default("draft"),
    deliveryDate: date("delivery_date").notNull(),
    deliveryAddress: text("delivery_address").notNull(),
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "restrict" }),
    contactPhone: text("contact_phone").notNull(),
    notes: text("notes"),
    /** Sum of quantity × unit price. */
    subtotal: money("subtotal").notNull().default(0),
    lineDiscountTotal: money("line_discount_total").notNull().default(0),
    /** Discount on the whole order, after line discounts. */
    orderDiscount: money("order_discount").notNull().default(0),
    total: money("total").notNull().default(0),
    cancelReason: text("cancel_reason"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [
    check("orders_people_positive",sql`${t.peopleCount} > 0`),
    uniqueIndex("orders_number_key").on(t.number),
    index("orders_status_idx").on(t.status, t.deliveryDate),
    index("orders_customer_idx").on(t.customerId, t.createdAt),
    index("orders_area_idx").on(t.areaId),
    index("orders_delivery_date_idx").on(t.deliveryDate),
    uniqueIndex("orders_free_for_order_key").on(t.freeForOrderId).where(sql`${t.freeForOrderId} is not null`),
  ],
);

// One customer decision per original order and calendar month.
export const monthlyOrders = pgTable("monthly_orders", {
  parentId: uuid("parent_id").notNull().references(()=>orders.id),
  month: date("month").notNull(),
  childId: uuid("child_id").references(()=>orders.id).unique(),
  /** The customer used this sample for the month: no delivery, the rep only collects the payment. */
  sampleId: uuid("sample_id").references(():AnyPgColumn=>samples.id),
  calledBy: text("called_by").notNull(),
  calledAt: timestamp("called_at",{withTimezone:true}).notNull().defaultNow(),
}, t=>[
  primaryKey({columns:[t.parentId,t.month]}),
  check("monthly_order_month",sql`extract(day from ${t.month}) = 1`),
  check("monthly_order_distinct",sql`${t.childId} <> ${t.parentId}`),
  uniqueIndex("monthly_orders_sample_key").on(t.sampleId).where(sql`${t.sampleId} is not null`),
  check("monthly_order_sample",sql`${t.sampleId} is null or ${t.childId} is null`),
]);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    /** Snapshots, so old orders read correctly after product edits. */
    productName: text("product_name").notNull(),
    sku: text("sku").notNull(),
    unit: text("unit").notNull(),
    quantity: qty("quantity").notNull(),
    unitPrice: money("unit_price").notNull(),
    /** Discount amount on this line (not per unit). */
    discount: money("discount").notNull().default(0),
    lineTotal: money("line_total").notNull(),
    /** Filled by deliveries (Part 5). */
    deliveredQuantity: qty("delivered_quantity").notNull().default(0),
    /**
     * Warehouse stock held for this line (add-on: backorders). A confirmed order may be short:
     * quantity − reserved_quantity is still to be filled, and is topped up as stock arrives.
     * Only a fully reserved order can go to a delivery team, so from then on it equals quantity.
     */
    reservedQuantity: qty("reserved_quantity").notNull().default(0),
  },
  (t) => [index("order_items_order_idx").on(t.orderId), index("order_items_product_idx").on(t.productId)],
);

export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: orderStatus("from_status"),
    toStatus: orderStatus("to_status").notNull(),
    note: text("note"),
    byId: uuid("by_id").references(() => users.id, { onDelete: "set null" }),
    byName: text("by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("order_status_history_order_idx").on(t.orderId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Delivery teams, vehicles & deliveries (Part 5)                      */
/* ------------------------------------------------------------------ */

export const vehicleStatus = pgEnum("vehicle_status", ["available", "on_trip", "maintenance"]);
export const teamMemberRole = pgEnum("team_member_role", ["leader", "sales_rep", "driver", "helper"]);
export const deliveryStatus = pgEnum("delivery_status", [
  "assigned", // given to a team, not yet on the road
  "out_for_delivery", // the team started its run
  "delivered", // everything handed over
  "partially_delivered", // some lines / quantities handed over; the rest released
  "failed", // nothing delivered (reason recorded); the order keeps its stock for another try
  "cancelled", // unassigned or moved to another team before delivery
]);

export const deliverySeq = pgSequence("delivery_seq", { startWith: 1 });

export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Stored upper-case with single spaces, e.g. "WP CAB-1234". */
    registrationNo: text("registration_no").notNull(),
    /** lorry, van, three_wheeler… (see VEHICLE_TYPES). */
    type: text("type").notNull(),
    makeModel: text("make_model"),
    /** Load capacity in kilograms. */
    capacityKg: integer("capacity_kg"),
    status: vehicleStatus("status").notNull().default("available"),
    insuranceExpiry: date("insurance_expiry"),
    /** Revenue licence. */
    licenceExpiry: date("licence_expiry"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // "WP CAB-1234", "wp cab 1234" and "WPCAB1234" are the same vehicle.
    uniqueIndex("vehicles_registration_key").on(sql`regexp_replace(upper(${t.registrationNo}), '[^A-Z0-9]', '', 'g')`),
    index("vehicles_status_idx").on(t.status),
  ],
);

export const teams = pgTable(
  "teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** One vehicle per team, one team per vehicle. */
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "restrict" }),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("teams_name_key").on(sql`lower(${t.name})`),
    uniqueIndex("teams_vehicle_key")
      .on(t.vehicleId)
      .where(sql`${t.vehicleId} is not null`),
  ],
);

/** Who is in which team. An employee belongs to at most one team; each team has one leader. */
export const teamMembers = pgTable(
  "team_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    role: teamMemberRole("role").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("team_members_employee_key").on(t.employeeId),
    uniqueIndex("team_members_leader_key")
      .on(t.teamId)
      .where(sql`${t.role} = 'leader'`),
    index("team_members_team_idx").on(t.teamId),
  ],
);

/**
 * Who works on a vehicle on one day, when it differs from its regular crew (team_members).
 * Set from the route's day sheet; on that day these people act as the vehicle's team.
 */
export const vehicleDayCrew = pgTable(
  "vehicle_day_crew",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id").notNull().references(() => vehicles.id, { onDelete: "cascade" }),
    workDate: date("work_date").notNull(),
    employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "restrict" }),
    role: teamMemberRole("role").notNull(),
    addedByName: text("added_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("vehicle_day_crew_person").on(t.workDate, t.employeeId),
    uniqueIndex("vehicle_day_crew_leader").on(t.vehicleId, t.workDate).where(sql`${t.role} = 'leader'`),
    index("vehicle_day_crew_vehicle").on(t.vehicleId, t.workDate),
  ],
);

/** Areas / routes a team covers (used to suggest the team when assigning orders). */
export const teamAreas = pgTable(
  "team_areas",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    areaId: uuid("area_id")
      .notNull()
      .references(() => areas.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.areaId] }), index("team_areas_area_idx").on(t.areaId)],
);

/**
 * One attempt to deliver an order by one team. A failed delivery can be followed by another
 * one (same order, possibly another team); the order's history keeps every attempt.
 */
export const deliveries = pgTable(
  "deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** DLV-00001 */
    number: text("number").notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "restrict" }),
    /** The team's vehicle when it was assigned (snapshot). */
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "restrict" }),
    status: deliveryStatus("status").notNull().default("assigned"),
    deliveryDate: date("delivery_date").notNull(),
    assignedById: uuid("assigned_by_id").references(() => users.id, { onDelete: "set null" }),
    assignedByName: text("assigned_by_name"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    completedById: uuid("completed_by_id").references(() => users.id, { onDelete: "set null" }),
    completedByName: text("completed_by_name"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    /** Who accepted the goods at the shop. */
    receiverName: text("receiver_name"),
    /** Reason code for failed deliveries (see FAILURE_REASONS). */
    failureReason: text("failure_reason"),
    note: text("note"),
    /** Value of what was actually handed over (line prices less the order discount share). */
    deliveredValue: money("delivered_value").notNull().default(0),
    /** Paid by the customer when the goods were handed over (the rest went on their account). */
    planRemaining: money("plan_remaining"),
    collectedAmount: money("collected_amount").notNull().default(0),
    /**
     * True while this delivery's goods are on the vehicle (loaded, not yet delivered or returned).
     * Its order's reservation is then held in the vehicle's stock instead of the warehouse (Part 6).
     */
    onVehicle: boolean("on_vehicle").notNull().default(false),
    /** The loading that put the goods on the vehicle. */
    loadingId: uuid("loading_id").references((): AnyPgColumn => stockTransfers.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("deliveries_number_key").on(t.number),
    // An order can only be with one team at a time.
    uniqueIndex("deliveries_active_order_key")
      .on(t.orderId)
      .where(sql`${t.status} in ('assigned', 'out_for_delivery')`),
    index("deliveries_team_date_idx").on(t.teamId, t.deliveryDate),
    index("deliveries_status_idx").on(t.status, t.deliveryDate),
    index("deliveries_order_idx").on(t.orderId),
  ],
);

export const deliveryItems = pgTable(
  "delivery_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deliveryId: uuid("delivery_id")
      .notNull()
      .references(() => deliveries.id, { onDelete: "cascade" }),
    /**
     * The order line this delivers. Only active deliveries need it (to record delivered
     * quantities); editing an order replaces its lines, so older attempts keep their snapshot.
     */
    orderItemId: uuid("order_item_id").references(() => orderItems.id, { onDelete: "set null" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    productName: text("product_name").notNull(),
    unit: text("unit").notNull(),
    /** Quantity sent with this delivery (what was still undelivered on the order). */
    quantity: qty("quantity").notNull(),
    deliveredQuantity: qty("delivered_quantity").notNull().default(0),
  },
  (t) => [index("delivery_items_delivery_idx").on(t.deliveryId)],
);

/* ------------------------------------------------------------------ */
/* Vehicle stock: loading, returns & discrepancies (Part 6)            */
/* ------------------------------------------------------------------ */

export const vehicleMovementType = pgEnum("vehicle_movement_type", [
  "load", // warehouse → vehicle
  "return", // vehicle → warehouse (sellable)
  "damaged_return", // vehicle → warehouse damaged stock
  "discrepancy", // counted at return ≠ expected
  "order_delivery", // delivered call-center order
  "sale", // POS sale (Part 7)
  "sale_void", // voided POS sale (Part 7)
]);

export const discrepancyResolution = pgEnum("discrepancy_resolution", [
  "write_off", // accepted as a loss
  "charge_employee", // the responsible person pays it back
  "found_later", // the missing stock turned up and goes back into the warehouse
  "accepted", // a surplus kept in stock
]);

export const loadingSeq = pgSequence("loading_seq", { startWith: 1 });
export const vehicleReturnSeq = pgSequence("vehicle_return_seq", { startWith: 1 });
export const discrepancySeq = pgSequence("discrepancy_seq", { startWith: 1 });

/** Current stock on each vehicle. Always equal to the sum of its movements. */
export const vehicleStock = pgTable(
  "vehicle_stock",
  {
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    onHand: qty("on_hand").notNull().default(0),
    /** Loaded for orders on this vehicle — POS can't sell it. Free to sell = on hand − reserved. */
    reserved: qty("reserved").notNull().default(0),
    lastMovementAt: timestamp("last_movement_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.vehicleId, t.productId] }),
    check("vehicle_stock_on_hand_nonneg", sql`${t.onHand} >= 0`),
    check("vehicle_stock_reserved_nonneg", sql`${t.reserved} >= 0`),
    check("vehicle_stock_reserved_le_on_hand", sql`${t.reserved} <= ${t.onHand}`),
  ],
);

/** The vehicle stock ledger: one row per change. Never updated or deleted. */
export const vehicleStockMovements = pgTable(
  "vehicle_stock_movements",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    type: vehicleMovementType("type").notNull(),
    quantity: qty("quantity").notNull(),
    balanceAfter: qty("balance_after").notNull(),
    referenceType: text("reference_type"),
    referenceId: uuid("reference_id"),
    referenceNumber: text("reference_number"),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("vehicle_stock_movements_vehicle_idx").on(t.vehicleId, t.createdAt),
    index("vehicle_stock_movements_product_idx").on(t.vehicleId, t.productId, t.createdAt),
  ],
);

/**
 * Loading requests (warehouse → vehicle). The team leader asks; Inventory approves, which posts
 * the stock movement. Status: pending → posted, or rejected / cancelled.
 */
export const stockTransfers = pgTable(
  "stock_transfers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** LOAD-00001 */
    number: text("number").notNull(),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "restrict" }),
    loadDate: date("load_date").notNull(),
    status: documentStatus("status").notNull().default("pending"),
    notes: text("notes"),
    requestedById: uuid("requested_by_id").references(() => users.id, { onDelete: "set null" }),
    requestedByName: text("requested_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedById: uuid("decided_by_id").references(() => users.id, { onDelete: "set null" }),
    decidedByName: text("decided_by_name"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
  },
  (t) => [
    uniqueIndex("stock_transfers_number_key").on(t.number),
    index("stock_transfers_status_idx").on(t.status, t.createdAt),
    index("stock_transfers_vehicle_idx").on(t.vehicleId, t.loadDate),
  ],
);

export const stockTransferItems = pgTable(
  "stock_transfer_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => stockTransfers.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    /** Needed for the orders on this loading (fixed). */
    orderQuantity: qty("order_quantity").notNull().default(0),
    /** Extra stock the team asked for, to sell from the vehicle. */
    requestedExtra: qty("requested_extra").notNull().default(0),
    /** Extra stock Inventory approved (filled on approval). */
    approvedExtra: qty("approved_extra"),
  },
  (t) => [uniqueIndex("stock_transfer_items_product_key").on(t.transferId, t.productId)],
);

/** Deliveries whose goods travel with a loading. */
export const stockTransferDeliveries = pgTable(
  "stock_transfer_deliveries",
  {
    transferId: uuid("transfer_id")
      .notNull()
      .references(() => stockTransfers.id, { onDelete: "cascade" }),
    deliveryId: uuid("delivery_id")
      .notNull()
      .references(() => deliveries.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.transferId, t.deliveryId] }), index("stock_transfer_deliveries_delivery_idx").on(t.deliveryId)],
);

/**
 * End-of-day return: everything left on the vehicle comes back. The team declares what it
 * brings back; Inventory counts it and posts, which records any difference as a discrepancy.
 */
export const vehicleReturns = pgTable(
  "vehicle_returns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** RET-00001 */
    number: text("number").notNull(),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "restrict" }),
    returnDate: date("return_date").notNull(),
    status: documentStatus("status").notNull().default("pending"),
    notes: text("notes"),
    declaredById: uuid("declared_by_id").references(() => users.id, { onDelete: "set null" }),
    declaredByName: text("declared_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    checkedById: uuid("checked_by_id").references(() => users.id, { onDelete: "set null" }),
    checkedByName: text("checked_by_name"),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    checkNote: text("check_note"),
  },
  (t) => [
    uniqueIndex("vehicle_returns_number_key").on(t.number),
    // One open return per vehicle at a time.
    uniqueIndex("vehicle_returns_pending_key")
      .on(t.vehicleId)
      .where(sql`${t.status} = 'pending'`),
    index("vehicle_returns_status_idx").on(t.status, t.createdAt),
  ],
);

export const vehicleReturnItems = pgTable(
  "vehicle_return_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    returnId: uuid("return_id")
      .notNull()
      .references(() => vehicleReturns.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    /** What the system says is on the vehicle when the return is checked. */
    expectedQuantity: qty("expected_quantity").notNull().default(0),
    /** What the team says it brought back (sellable / damaged). */
    declaredQuantity: qty("declared_quantity").notNull().default(0),
    declaredDamaged: qty("declared_damaged").notNull().default(0),
    /** What Inventory physically counted (filled on posting). */
    countedQuantity: qty("counted_quantity"),
    countedDamaged: qty("counted_damaged"),
  },
  (t) => [uniqueIndex("vehicle_return_items_product_key").on(t.returnId, t.productId)],
);

export const stockDiscrepancies = pgTable(
  "stock_discrepancies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** DSC-00001 */
    number: text("number").notNull(),
    returnId: uuid("return_id")
      .notNull()
      .references(() => vehicleReturns.id, { onDelete: "restrict" }),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    /** Counted − expected: negative = missing, positive = surplus. */
    quantity: qty("quantity").notNull(),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4, mode: "number" }).notNull(),
    value: money("value").notNull(),
    reason: text("reason"),
    responsibleEmployeeId: uuid("responsible_employee_id").references(() => employees.id, { onDelete: "restrict" }),
    resolution: discrepancyResolution("resolution"),
    resolutionNote: text("resolution_note"),
    resolvedById: uuid("resolved_by_id").references(() => users.id, { onDelete: "set null" }),
    resolvedByName: text("resolved_by_name"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("stock_discrepancies_number_key").on(t.number),
    index("stock_discrepancies_open_idx").on(t.resolvedAt, t.createdAt),
    index("stock_discrepancies_return_idx").on(t.returnId),
  ],
);

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

/** Small admin-editable business settings, e.g. the sales rep discount limit. */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedById: uuid("updated_by_id").references(() => users.id, { onDelete: "set null" }),
  updatedByName: text("updated_by_name"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Field sales POS (Part 7)                                            */
/* ------------------------------------------------------------------ */

export const saleStatus = pgEnum("sale_status", ["completed", "voided"]);
/** How the sale is settled. Part 8 adds the payment records and more methods. */
export const salePaymentMethod = pgEnum("sale_payment_method", ["cash", "credit", "card"]);

export const invoiceSeq = pgSequence("invoice_seq", { startWith: 1 });

export const sales = pgTable(
  "sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** INV-2026-000001 */
    number: text("number").notNull(),
    /** Null for an office counter sale (sold from the warehouse). */
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "restrict" }),
    /** Null for an office counter sale. */
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "restrict" }),
    sellerId: uuid("seller_id").references(() => users.id, { onDelete: "set null" }),
    sellerName: text("seller_name").notNull(),
    /** Null for a walk-in customer. */
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "restrict" }),
    /** Snapshot shown on the receipt ("Walk-in customer" when unknown). */
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone"),
    status: saleStatus("status").notNull().default("completed"),
    paymentMethod: salePaymentMethod("payment_method").notNull().default("cash"),
    subtotal: money("subtotal").notNull(),
    lineDiscountTotal: money("line_discount_total").notNull().default(0),
    saleDiscount: money("sale_discount").notNull().default(0),
    total: money("total").notNull(),
    /** (line + sale discounts) ÷ subtotal × 100. */
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2, mode: "number" }).notNull().default(0),
    /** Cost of the goods sold at the time (average cost), for profit reports. */
    costTotal: money("cost_total").notNull().default(0),
    /** Paid at the till (cash or card); the rest, if any, went on the customer's account (Part 8). */
    paidAtSale: money("paid_at_sale").notNull().default(0),
    cashReceived: money("cash_received"),
    changeGiven: money("change_given"),
    notes: text("notes"),
    /** Random token for the customer's receipt link (/r/<token>). */
    publicToken: text("public_token").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedById: uuid("voided_by_id").references(() => users.id, { onDelete: "set null" }),
    voidedByName: text("voided_by_name"),
    voidReason: text("void_reason"),
    voidApprovedById: uuid("void_approved_by_id").references(() => users.id, { onDelete: "set null" }),
    voidApprovedByName: text("void_approved_by_name"),
  },
  (t) => [
    uniqueIndex("sales_number_key").on(t.number),
    uniqueIndex("sales_public_token_key").on(t.publicToken),
    index("sales_created_idx").on(t.createdAt),
    index("sales_vehicle_idx").on(t.vehicleId, t.createdAt),
    index("sales_team_idx").on(t.teamId, t.createdAt),
    index("sales_seller_idx").on(t.sellerId, t.createdAt),
    index("sales_customer_idx").on(t.customerId, t.createdAt),
  ],
);

export const saleItems = pgTable(
  "sale_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    productName: text("product_name").notNull(),
    sku: text("sku").notNull(),
    unit: text("unit").notNull(),
    quantity: qty("quantity").notNull(),
    unitPrice: money("unit_price").notNull(),
    /** Discount amount on this line (not per unit). */
    discount: money("discount").notNull().default(0),
    lineTotal: money("line_total").notNull(),
    unitCost: numeric("unit_cost", { precision: 14, scale: 4, mode: "number" }).notNull().default(0),
  },
  (t) => [index("sale_items_sale_idx").on(t.saleId), index("sale_items_product_idx").on(t.productId)],
);

/** A discount above the seller's limit, approved on the spot by a team leader (or admin). */
export const discountApprovals = pgTable(
  "discount_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    saleId: uuid("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    sellerId: uuid("seller_id").references(() => users.id, { onDelete: "set null" }),
    approvedById: uuid("approved_by_id").references(() => users.id, { onDelete: "set null" }),
    approvedByName: text("approved_by_name").notNull(),
    discountAmount: money("discount_amount").notNull(),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2, mode: "number" }).notNull(),
    limitPercent: numeric("limit_percent", { precision: 5, scale: 2, mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("discount_approvals_sale_idx").on(t.saleId)],
);

/* ------------------------------------------------------------------ */
/* Payments, refunds & cash hand-overs (Part 8)                        */
/* ------------------------------------------------------------------ */

export const paymentMethod = pgEnum("payment_method", ["cash", "bank_transfer", "card", "cheque"]);
/** Bank transfers and cheques wait for the office to verify them; cash and card are confirmed at once. */
export const paymentStatus = pgEnum("payment_status", ["pending", "confirmed", "rejected", "voided"]);
export const paymentSource = pgEnum("payment_source", ["pos", "delivery", "office", "field"]);
export const handoverStatus = pgEnum("handover_status", ["pending", "confirmed", "cancelled"]);

export const paymentSeq = pgSequence("payment_seq", { startWith: 1 });
export const refundSeq = pgSequence("refund_seq", { startWith: 1 });
export const handoverSeq = pgSequence("handover_seq", { startWith: 1 });

/** Cash collected in the field, handed to the office in one go. */
export const cashHandovers = pgTable(
  "cash_handovers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** HND-00001 */
    number: text("number").notNull(),
    collectorId: uuid("collector_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    collectorName: text("collector_name").notNull(),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "restrict" }),
    status: handoverStatus("status").notNull().default("pending"),
    /** Sum of the cash payments included. */
    expectedAmount: money("expected_amount").notNull(),
    /** What the collector says they are handing over. */
    declaredAmount: money("declared_amount").notNull(),
    /** What the office counted (on confirmation). */
    countedAmount: money("counted_amount"),
    /** Counted − expected: negative = short. */
    difference: money("difference"),
    note: text("note"),
    confirmNote: text("confirm_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedById: uuid("confirmed_by_id").references(() => users.id, { onDelete: "set null" }),
    confirmedByName: text("confirmed_by_name"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("cash_handovers_number_key").on(t.number), index("cash_handovers_status_idx").on(t.status, t.createdAt), index("cash_handovers_collector_idx").on(t.collectorId)],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** PAY-00001 */
    number: text("number").notNull(),
    /** Null only for a walk-in POS sale. */
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "restrict" }),
    method: paymentMethod("method").notNull(),
    status: paymentStatus("status").notNull(),
    amount: money("amount").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    source: paymentSource("source").notNull(),
    collectedById: uuid("collected_by_id").references(() => users.id, { onDelete: "set null" }),
    collectedByName: text("collected_by_name").notNull(),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "restrict" }),
    vehicleId: uuid("vehicle_id").references(() => vehicles.id, { onDelete: "restrict" }),
    /** Cash taken in the field must be handed to the office. */
    needsHandover: boolean("needs_handover").notNull().default(false),
    handoverId: uuid("handover_id").references(() => cashHandovers.id, { onDelete: "restrict" }),
    bankName: text("bank_name"),
    /** Bank transfer reference, card approval code… */
    referenceNo: text("reference_no"),
    chequeNo: text("cheque_no"),
    chequeDate: date("cheque_date"),
    slipFileId: uuid("slip_file_id").references(() => files.id, { onDelete: "set null" }),
    notes: text("notes"),
    /** For a monthly plan: the plan month (1st of the month) this payment is for. */
    planMonth: date("plan_month"),
    verifiedById: uuid("verified_by_id").references(() => users.id, { onDelete: "set null" }),
    verifiedByName: text("verified_by_name"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verificationNote: text("verification_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("payments_number_key").on(t.number),
    index("payments_customer_idx").on(t.customerId, t.receivedAt),
    index("payments_status_idx").on(t.status, t.receivedAt),
    index("payments_collector_idx").on(t.collectedById, t.handoverId),
    index("payments_received_idx").on(t.receivedAt),
    check("payments_amount_positive", sql`${t.amount} > 0`),
    check("payments_plan_month", sql`${t.planMonth} is null or extract(day from ${t.planMonth}) = 1`),
  ],
);

/** Which invoice / delivered order a payment pays (part of). */
export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "cascade" }),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "restrict" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "restrict" }),
    amount: money("amount").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("payment_allocations_payment_idx").on(t.paymentId),
    index("payment_allocations_sale_idx").on(t.saleId),
    index("payment_allocations_order_idx").on(t.orderId),
    check("payment_allocations_one_document", sql`(${t.saleId} is null) <> (${t.orderId} is null)`),
    check("payment_allocations_amount_positive", sql`${t.amount} > 0`),
  ],
);

/**
 * Goods returned by a customer and/or money paid back. Returned goods lower what the document
 * is worth; a refund pays back what the customer then overpaid (or an unused advance payment).
 */
export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** RFD-00001 */
    number: text("number").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "restrict" }),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "restrict" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "restrict" }),
    /** The original payment the money came from (advance refunds, or for reference). */
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "restrict" }),
    returnedValue: money("returned_value").notNull().default(0),
    refundAmount: money("refund_amount").notNull().default(0),
    refundMethod: paymentMethod("refund_method"),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("refunds_number_key").on(t.number),
    index("refunds_customer_idx").on(t.customerId, t.createdAt),
    index("refunds_sale_idx").on(t.saleId),
    index("refunds_order_idx").on(t.orderId),
    index("refunds_payment_idx").on(t.paymentId),
  ],
);

export const refundItems = pgTable(
  "refund_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    refundId: uuid("refund_id")
      .notNull()
      .references(() => refunds.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    productName: text("product_name").notNull(),
    unit: text("unit").notNull(),
    quantity: qty("quantity").notNull(),
    value: money("value").notNull(),
    /** Returned broken / spoilt: goes to damaged stock. */
    damaged: boolean("damaged").notNull().default(false),
  },
  (t) => [index("refund_items_refund_idx").on(t.refundId), index("refund_items_product_idx").on(t.productId)],
);

/* ------------------------------------------------------------------ */
/* Installment plans                                                   */
/* ------------------------------------------------------------------ */

export const installmentFrequency = pgEnum("installment_frequency", ["weekly", "biweekly", "monthly"]);
/** Completed is worked out from the document (nothing left to pay), never stored. */
export const installmentPlanStatus = pgEnum("installment_plan_status", ["active", "cancelled"]);
export const installmentPlanSeq = pgSequence("installment_plan_seq", { startWith: 1 });

/**
 * What is still due on one invoice / delivered order, split into dated installments. Payments
 * are recorded as usual against the document; how far the plan is paid is worked out from what
 * is still outstanding on the document, so the plan never holds money of its own.
 */
export const installmentPlans = pgTable(
  "installment_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** INS-00001 */
    number: text("number").notNull(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "restrict" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "restrict" }),
    /** What was due on the document when the plan was set up (= the sum of the installments). */
    planAmount: money("plan_amount").notNull(),
    frequency: installmentFrequency("frequency").notNull(),
    status: installmentPlanStatus("status").notNull().default("active"),
    notes: text("notes"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledById: uuid("cancelled_by_id").references(() => users.id, { onDelete: "set null" }),
    cancelledByName: text("cancelled_by_name"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
  },
  (t) => [
    uniqueIndex("installment_plans_number_key").on(t.number),
    index("installment_plans_customer_idx").on(t.customerId, t.createdAt),
    index("installment_plans_status_idx").on(t.status),
    // One running plan per document.
    uniqueIndex("installment_plans_active_sale_key").on(t.saleId).where(sql`${t.status} = 'active' and ${t.saleId} is not null`),
    uniqueIndex("installment_plans_active_order_key").on(t.orderId).where(sql`${t.status} = 'active' and ${t.orderId} is not null`),
    check("installment_plans_one_document", sql`(${t.saleId} is null) <> (${t.orderId} is null)`),
    check("installment_plans_amount_positive", sql`${t.planAmount} > 0`),
  ],
);

export const installmentPlanItems = pgTable(
  "installment_plan_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => installmentPlans.id, { onDelete: "cascade" }),
    /** 1, 2, 3… */
    seq: integer("seq").notNull(),
    dueDate: date("due_date").notNull(),
    amount: money("amount").notNull(),
  },
  (t) => [uniqueIndex("installment_plan_items_plan_seq_key").on(t.planId, t.seq), index("installment_plan_items_due_idx").on(t.dueDate), check("installment_plan_items_amount_positive", sql`${t.amount} > 0`)],
);

/* ------------------------------------------------------------------ */
/* Notifications (Part 10)                                             */
/* ------------------------------------------------------------------ */

/**
 * One row per event. Who sees it is decided when it is read: everyone whose role is in
 * `roles`, the users in `user_ids`, and the members of `team_id` — never the person who caused
 * it (`actor_id`), and never people whose account was created later. Kept for 90 days.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    roles: userRole("roles").array().notNull().default(sql`'{}'::user_role[]`),
    userIds: uuid("user_ids").array().notNull().default(sql`'{}'::uuid[]`),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id"),
    actorName: text("actor_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_created_idx").on(t.createdAt), index("notifications_team_idx").on(t.teamId)],
);

export const notificationReads = pgTable(
  "notification_reads",
  {
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.notificationId, t.userId] }), index("notification_reads_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------ */
/* Trip expenses (add-on): money a vehicle's crew spends on a working day  */
/* ------------------------------------------------------------------ */

export const tripExpenseCategory = pgEnum("trip_expense_category", ["food", "fuel", "other"]);

/** Food, fuel and other costs of one vehicle's trip (day), recorded by its crew leader or the office. */
export const tripExpenses = pgTable(
  "trip_expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict" }),
    expenseDate: date("expense_date").notNull(),
    category: tripExpenseCategory("category").notNull(),
    /** What it was — required for "other". */
    description: text("description"),
    amount: money("amount").notNull(),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("trip_expenses_vehicle_day_idx").on(t.vehicleId, t.expenseDate), check("trip_expenses_amount_positive", sql`${t.amount} > 0`)],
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
export type Customer = typeof customers.$inferSelect;
export type Route = typeof routes.$inferSelect;
export type RouteVisit = typeof routeVisits.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderStatus = (typeof orderStatus.enumValues)[number];
export type CustomerType = (typeof customerType.enumValues)[number];
export type Vehicle = typeof vehicles.$inferSelect;
export type VehicleStatus = (typeof vehicleStatus.enumValues)[number];
export type Team = typeof teams.$inferSelect;
export type TeamMemberRole = (typeof teamMemberRole.enumValues)[number];
export type Delivery = typeof deliveries.$inferSelect;
export type DeliveryStatus = (typeof deliveryStatus.enumValues)[number];
export type VehicleMovementType = (typeof vehicleMovementType.enumValues)[number];
export type DiscrepancyResolution = (typeof discrepancyResolution.enumValues)[number];
export type Sale = typeof sales.$inferSelect;
export type SaleStatus = (typeof saleStatus.enumValues)[number];
export type SalePaymentMethod = (typeof salePaymentMethod.enumValues)[number];
export type Payment = typeof payments.$inferSelect;
export type PaymentMethod = (typeof paymentMethod.enumValues)[number];
export type PaymentStatus = (typeof paymentStatus.enumValues)[number];
export type PaymentSource = (typeof paymentSource.enumValues)[number];
export type InstallmentPlan = typeof installmentPlans.$inferSelect;
export type InstallmentFrequency = (typeof installmentFrequency.enumValues)[number];
export type Notification = typeof notifications.$inferSelect;
export type TripExpense = typeof tripExpenses.$inferSelect;
export type TripExpenseCategory = (typeof tripExpenseCategory.enumValues)[number];

/** Each outlet owns a stock ledger, initially empty. */
export const outlets = pgTable("outlets", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull().unique(),
  address: text("address").notNull(),
});

export const outletAssignments = pgTable("outlet_assignments", {
  employeeId: uuid("employee_id").primaryKey().references(() => employees.id),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
});

export const outletStock = pgTable("outlet_stock", {
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  balance: qty("balance").notNull().default(0),
}, t => [primaryKey({columns:[t.outletId,t.productId]}), check("outlet_nonnegative", sql`${t.balance} >= 0`)]);

export const outletAssets = pgTable("outlet_assets", {
  id: uuid("id").defaultRandom().primaryKey(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  name: text("name").notNull(),
  balance: integer("balance").notNull(),
  fixed: boolean("fixed").notNull().default(false),
}, t => [uniqueIndex("outlet_asset_name").on(t.outletId,t.name), check("asset_nonnegative",sql`${t.balance} >= 0`)]);

export type OutletLine = { id: string; name: string; qty: number; price: number; unit: string; costPrice?: number };
export const outletEvents = pgTable("outlet_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  number: bigserial("number",{mode:"number"}).unique().notNull(),
  outletId: uuid("outlet_id").notNull().references(() => outlets.id),
  kind: text("kind", {enum:["dispatch","receive","sale","supply","use","expense","request","classify","asset_edit","asset_delete"]}).notNull(),
  actorId: uuid("actor_id").notNull().references(() => users.id),
  actor: text("actor").notNull(),
  created: timestamp("created",{withTimezone:true}).defaultNow().notNull(),
  // Unique predecessor: request → dispatch → receipt. Manual dispatches have no predecessor.
  dispatchId: uuid("dispatch_id").unique().references(():AnyPgColumn=>outletEvents.id),
  lines: jsonb("lines").$type<OutletLine[]>().notNull(),
  discount: money("discount").notNull().default(0),
  total: money("total").notNull().default(0),
  note: text("note").notNull().default(""),
}, t=>[index("outlet_history").on(t.outletId,t.created)]);

export type PackageLine = { productId: string; name: string; unit: string; quantity: number };
export const inventoryPackages = pgTable("inventory_packages", {
  id: uuid("id").defaultRandom().primaryKey(),
  number: bigserial("number", {mode:"number"}).notNull().unique(),
  name: text("name").notNull(),
  customerId: uuid("customer_id").references(()=>customers.id),
  lines: jsonb("lines").$type<PackageLine[]>().notNull(),
  createdBy: uuid("created_by").notNull().references(()=>users.id),
  createdAt: timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),
  pendingBy: uuid("pending_by").references(()=>users.id),
  pendingAt: timestamp("pending_at",{withTimezone:true}),
}, t=>[check("inventory_package_pending_pair",sql`(${t.pendingAt} is null) = (${t.pendingBy} is null)`)]);

export const inventoryPackageCustomers = pgTable("inventory_package_customers", {
  packageId: uuid("package_id").notNull().references(()=>inventoryPackages.id,{onDelete:"cascade"}),
  customerId: uuid("customer_id").notNull().references(()=>customers.id),
  pendingAt: timestamp("pending_at",{withTimezone:true}),
  pendingBy: uuid("pending_by").references(()=>users.id),
}, t=>[check("package_customer_pending_pair",sql`(${t.pendingAt} is null) = (${t.pendingBy} is null)`),primaryKey({columns:[t.packageId,t.customerId]}),index("package_extra_customer").on(t.customerId)]);

export const inquiries = pgTable("customer_inquiries", {
  id: uuid("id").primaryKey().defaultRandom(),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  subject: text("subject").notNull(),
  details: text("details").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  /** Damaged-product service: which order and products, and whether they are replaced or repaired. */
  orderId: uuid("order_id").references(() => orders.id),
  routeId: uuid("route_id").references(() => routes.id),
  action: text("action", { enum: ["replace", "repair"] }),
  /** replace: deliver_new → return_old (team has the old one) → done · repair: collect → repairing → return → done */
  stage: text("stage", { enum: ["deliver_new", "return_old", "collect", "repairing", "return", "done"] }),
  lines: jsonb("lines").$type<InquiryLine[]>(),
  replacementOrderId: uuid("replacement_order_id").references(() => orders.id),
  /** Repairs go back from this date (the month after collection). */
  returnAfter: date("return_after"),
  collectedAt: timestamp("collected_at", { withTimezone: true }),
  collectedBy: text("collected_by"),
  repairedAt: timestamp("repaired_at", { withTimezone: true }),
  repairedBy: text("repaired_by"),
  returnedAt: timestamp("returned_at", { withTimezone: true }),
  returnedBy: text("returned_by"),
}, t => [
  index("inquiries_customer").on(t.customerId), index("inquiries_created").on(t.createdAt),
  uniqueIndex("inquiries_replacement_order").on(t.replacementOrderId).where(sql`${t.replacementOrderId} is not null`),
  index("inquiries_route_stage").on(t.routeId, t.stage),
  check("inquiry_action", sql`${t.action} is null or ${t.action} in ('replace','repair')`),
  check("inquiry_stage", sql`${t.stage} is null or ${t.stage} in ('deliver_new','return_old','collect','repairing','return','done')`),
]);
export type InquiryLine = { orderItemId: string; productId: string; name: string; unit: string; quantity: number };

export type SampleCustomer = {
  id:string; code:string; name:string; shop:string|null; phone:string; phone2:string|null; nic:string|null;
  address:string|null; area:string|null; route:string|null; routeCode:string|null; stop:number|null; type:string;
};
export const samples = pgTable("samples", {
  deletedAt: timestamp("deleted_at",{withTimezone:true}),
  id: uuid("id").primaryKey(),
  number: bigserial("number",{mode:"number"}).unique().notNull(),
  customerId: uuid("customer_id").notNull().references(()=>customers.id),
  customer: jsonb("customer").$type<SampleCustomer>().notNull(),
  packageId: uuid("package_id").references(()=>inventoryPackages.id,{onDelete:"set null"}),
  packageName: text("package_name").notNull(),
  lines: jsonb("lines").$type<PackageLine[]>().notNull(),
  planId: uuid("plan_id").references(()=>installmentPlans.id),
  saleId: uuid("sale_id").references(()=>sales.id),
  orderId: uuid("order_id").references(()=>orders.id),
  /** The order that carried the free / replacement package given at the end of orderId's plan. */
  freeOrderId: uuid("free_order_id").references(()=>orders.id).unique(),
  status: text("status",{enum:["issued","returned","first","free","used"]}).default("issued").notNull(),
  issuedAt: timestamp("issued_at",{withTimezone:true}).defaultNow().notNull(),
  issuedBy: uuid("issued_by").notNull().references(()=>users.id),
  issuer: text("issuer").notNull(),
  completedAt: timestamp("completed_at",{withTimezone:true}),
  completedBy: uuid("completed_by").references(()=>users.id),
  handler: text("handler"),
  /** Handed to the customer by the crew (or recorded by the office). */
  deliveredAt: timestamp("delivered_at",{withTimezone:true}),
  deliveredBy: text("delivered_by"),
  receiverName: text("receiver_name"),
},t=>[
  uniqueIndex("samples_active_order").on(t.orderId).where(sql`${t.orderId} is not null and ${t.deletedAt} is null`),
  index("samples_customer").on(t.customerId),
  index("samples_issued").on(t.issuedAt),
  check("sample_status",sql`${t.status} in ('issued','returned','first','free','used') and (${t.status} <> 'free' or ${t.planId} is not null or ${t.orderId} is not null)`),
]);

export const sampleRewards = pgTable("sample_rewards", {
  orderId: uuid("order_id").primaryKey().references(()=>orders.id),
  sampleId: uuid("sample_id").notNull().unique().references(()=>samples.id),
  releasedAt: timestamp("released_at",{withTimezone:true}),
  releasedBy: uuid("released_by").references(()=>users.id),
}, t=>[check("sample_reward_release_pair",sql`(${t.releasedAt} is null) = (${t.releasedBy} is null)`)]);

/**
 * Unload check after a route day: what the store counted coming back, kept apart for the
 * delivery products (one row per product) and the samples (one row per sample: returned to
 * inventory, or missing). A product counted short, or a missing sample, is shown as missing.
 */
export const routeUnloadChecks = pgTable("route_unload_checks", {
  id: uuid("id").primaryKey().defaultRandom(),
  routeId: uuid("route_id").notNull().references(()=>routes.id,{onDelete:"cascade"}),
  visitDate: date("visit_date").notNull(),
  kind: text("kind",{enum:["product","sample"]}).notNull(),
  productId: uuid("product_id").references(()=>products.id,{onDelete:"restrict"}),
  unit: text("unit"),
  sampleId: uuid("sample_id").references(()=>samples.id,{onDelete:"cascade"}),
  /** Should have come back / was counted (products). */
  expected: qty("expected").notNull().default(0),
  counted: qty("counted").notNull().default(0),
  /** Samples: returned to inventory, or not found at the unload. */
  sampleResult: text("sample_result",{enum:["returned","missing"]}),
  checkedById: uuid("checked_by_id").references(()=>users.id,{onDelete:"set null"}),
  checkedByName: text("checked_by_name").notNull(),
  checkedAt: timestamp("checked_at",{withTimezone:true}).notNull().defaultNow(),
}, t=>[
  uniqueIndex("route_unload_product_key").on(t.routeId,t.visitDate,t.productId,t.unit).where(sql`${t.kind} = 'product'`),
  uniqueIndex("route_unload_sample_key").on(t.routeId,t.visitDate,t.sampleId).where(sql`${t.kind} = 'sample'`),
  check("route_unload_kind",sql`(${t.kind} = 'product' and ${t.productId} is not null and ${t.sampleId} is null)
    or (${t.kind} = 'sample' and ${t.sampleId} is not null and ${t.sampleResult} is not null)`),
  check("route_unload_counted_nonneg",sql`${t.counted} >= 0 and ${t.expected} >= 0`),
]);
