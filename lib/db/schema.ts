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
    address: text("address"),
    areaId: uuid("area_id").references(() => areas.id, { onDelete: "restrict" }),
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
    index("customers_name_idx").on(t.name),
    index("customers_area_idx").on(t.areaId),
  ],
);

export const orders = pgTable(
  "orders",
  {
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
    uniqueIndex("orders_number_key").on(t.number),
    index("orders_status_idx").on(t.status, t.deliveryDate),
    index("orders_customer_idx").on(t.customerId, t.createdAt),
    index("orders_area_idx").on(t.areaId),
    index("orders_delivery_date_idx").on(t.deliveryDate),
  ],
);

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
export type Order = typeof orders.$inferSelect;
export type OrderStatus = (typeof orderStatus.enumValues)[number];
export type CustomerType = (typeof customerType.enumValues)[number];
export type Vehicle = typeof vehicles.$inferSelect;
export type VehicleStatus = (typeof vehicleStatus.enumValues)[number];
export type Team = typeof teams.$inferSelect;
export type TeamMemberRole = (typeof teamMemberRole.enumValues)[number];
export type Delivery = typeof deliveries.$inferSelect;
export type DeliveryStatus = (typeof deliveryStatus.enumValues)[number];
