/**
 * Demo data for Chathuranga ERP — a small Sri Lankan FMCG distributor with about two months of
 * trading history, ready to click through.
 *
 *   npm run db:seed              → the LOCAL database (.data/pglite, or PGLITE_DATA_DIR)
 *   npm run db:seed -- --remote  → the database in DATABASE_URL (e.g. Neon). Run db:migrate first.
 *
 * What you get:
 *   - 15 staff (10 with logins), 3 delivery teams with vehicles, 9 areas, ~37 customers,
 *     43 products in 12 categories (with sub-categories), weekly supplier deliveries.
 *   - ~8 weeks of daily business: call-center orders delivered by the teams (some partly, some
 *     failed and sent again), van sales from the POS, morning loadings and evening returns,
 *     cash / card / cheque / bank-transfer payments, cash hand-overs, cheque verification (one
 *     bounced), price changes, damage, stock adjustments, refunds, discrepancies, a voided sale,
 *     notifications and a full audit trail — all on the right dates.
 *   - The last few days are hand-written so every screen has something to act on today.
 *
 * It only runs on an empty database (no products yet) and does everything in one transaction,
 * so it either seeds everything or nothing. Stock, reservations, vehicle stock and payments go
 * through the same functions the app uses, so ledgers, balances and numbers are consistent.
 * The history is generated from a fixed random seed, so every run produces the same data.
 *
 * Every demo login uses the password printed at the end. Locally they can sign in straight away;
 * on a remote database they must change it at first sign-in.
 * Stop `npm run dev` first if it uses the same local database (PGlite allows one process).
 */
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { and, count, eq, gt, inArray, isNull, sql } from "drizzle-orm";

for (const file of [".env.local", ".env"]) {
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
const remote = process.argv.includes("--remote");
if (!remote) delete process.env.DATABASE_URL;
else if (!process.env.DATABASE_URL?.trim()) {
  console.error("--remote was given but DATABASE_URL is empty.");
  process.exit(1);
}

const DEMO_PASSWORD = "Demo@12345";
const DAY = 24 * 60 * 60 * 1000;
/** First trading day of the generated history (days before today). */
const HISTORY_FROM = 60;
/** Last generated day; from the day after, the hand-written "current" scenario takes over. */
const HISTORY_TO = 5;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Small deterministic random generator, so the demo data is the same on every run. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  // Imported after the environment is settled (getDb reads DATABASE_URL on first use).
  const { getDb, schema, nextEmployeeCode } = await import("@/lib/db");
  const { hashPassword } = await import("@/lib/auth/password");
  const { changeReservations, nextDocumentNumber, postMovement } = await import("@/lib/inventory");
  const { postVehicleMovement } = await import("@/lib/vehicle-stock");
  const { createPayment } = await import("@/lib/payments");
  const { notify } = await import("@/lib/notifications");
  const { formatDate, formatMoney } = await import("@/lib/format");
  const { inStoreEan13, roundQty } = await import("@/lib/products");
  const { FAILURE_REASONS } = await import("@/lib/delivery-labels");
  type Tx = Parameters<Parameters<Awaited<ReturnType<typeof getDb>>["transaction"]>[0]>[0];

  const target = remote ? "the DATABASE_URL database (remote)" : `the local database (${process.env.PGLITE_DATA_DIR || ".data/pglite"})`;
  console.log(`Seeding ${target}…`);
  const db = await getDb();

  try {
    const [{ n }] = await db.select({ n: count() }).from(schema.products);
    if (n > 0) {
      console.error(`This database already has ${n} products — the seed only runs on an empty database. Nothing was changed.`);
      if (!remote) console.error("To start over locally, stop the app and delete the local database folder, then run the seed again.");
      process.exit(1);
    }
  } catch (error) {
    console.error("The tables don't exist yet. Run `npm run db:migrate` first.", error instanceof Error ? error.message : error);
    process.exit(1);
  }

  const [admin] = await db
    .select({ id: schema.users.id, fullName: schema.employees.fullName, employeeId: schema.employees.id })
    .from(schema.users)
    .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))
    .where(eq(schema.users.role, "admin"))
    .limit(1);
  if (!admin) throw new Error("No admin account found.");

  const now = Date.now();
  const colomboDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" });
  const dateIso = (daysFromToday: number) => colomboDate.format(new Date(now + daysFromToday * DAY));
  /** How many days before today a moment falls on (Colombo calendar days). */
  const daysAgoOf = (when: Date) => Math.round((Date.parse(`${dateIso(0)}T00:00:00Z`) - Date.parse(`${colomboDate.format(when)}T00:00:00Z`)) / DAY);
  /** A Colombo clock time `daysAgo` days back. Times later than now are pulled back to just before now (order kept). */
  const at = (daysAgo: number, hour = 10, minute = 0) => {
    const minutes = hour * 60 + minute;
    const t = new Date(`${dateIso(-daysAgo)}T00:00:00+05:30`).getTime() + minutes * 60_000;
    return new Date(t <= now ? t : now - (24 * 60 - minutes) * 1000);
  };
  /** 0 = Sunday … 6 = Saturday, in Colombo. */
  const weekday = (daysAgo: number) => new Date(`${dateIso(-daysAgo)}T12:00:00+05:30`).getUTCDay();
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const startedAt = Date.now();

  const summary = await db.transaction(async (tx: Tx) => {
    const seq = async (name: string) => Number((await tx.execute<{ n: string }>(sql.raw(`select nextval('${name}')::text as n`))).rows[0].n);

    /* ---------------- randomness ---------------- */
    const rnd = mulberry32(20261215);
    const chance = (p: number) => rnd() < p;
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
    const weighted = <T>(list: readonly T[], weight: (item: T) => number): T => {
      const total = list.reduce((s, x) => s + weight(x), 0);
      let r = rnd() * total;
      for (const x of list) {
        r -= weight(x);
        if (r <= 0) return x;
      }
      return list[list.length - 1];
    };
    const sampleWeighted = <T>(list: readonly T[], n: number, weight: (item: T) => number): T[] => {
      const left = [...list];
      const out: T[] = [];
      while (out.length < n && left.length) {
        const x = weighted(left, weight);
        out.push(x);
        left.splice(left.indexOf(x), 1);
      }
      return out;
    };

    /**
     * The app's functions stamp ledger rows, notifications and allocations with the transaction
     * time. Right after each event, move whatever is still on that time to when it happened, so
     * stock cards, statements and the notification list read in true order.
     */
    const stamp = async (when: Date) => {
      const w = when.toISOString();
      await tx.execute(sql`with
        a as (update stock_movements set created_at = ${w}::timestamptz where created_at = now() returning 1),
        b as (update vehicle_stock_movements set created_at = ${w}::timestamptz where created_at = now() returning 1),
        c as (update notifications set created_at = ${w}::timestamptz where created_at = now() returning 1),
        d as (update payment_allocations set created_at = ${w}::timestamptz where created_at = now() returning 1)
        select 1`);
    };

    /* ---------------- people ---------------- */
    type RoleName = "admin" | "office" | "inventory" | "team_leader" | "sales_rep";
    type Person = { employeeId: string; userId: string | null; fullName: string; username?: string; role?: RoleName };
    const people: Record<string, Person> = {
      admin: { employeeId: admin.employeeId, userId: admin.id, fullName: admin.fullName, username: "admin", role: "admin" },
    };
    const staff: { key: string; fullName: string; designation: string; phone: string; joined: number; role?: Exclude<RoleName, "admin">; email?: string; inactive?: boolean }[] = [
      { key: "sunil", fullName: "Sunil Fernando", designation: "Call Center Agent", phone: "0773334444", joined: 820, role: "office" },
      { key: "nadeesha", fullName: "Nadeesha Jayawardena", designation: "Accounts & Office Staff", phone: "0774445555", joined: 610, role: "office" },
      { key: "indika", fullName: "Indika Bandara", designation: "Inventory Manager", phone: "0779998888", joined: 1150, role: "inventory" },
      { key: "kasun", fullName: "Kasun Madushanka", designation: "Store Keeper", phone: "0703456721", joined: 240, role: "inventory" },
      { key: "kamal", fullName: "Kamal Perera", designation: "Team Leader", phone: "0771112222", joined: 980, role: "team_leader" },
      { key: "pradeep", fullName: "Pradeep Kumara", designation: "Team Leader", phone: "0765554444", joined: 700, role: "team_leader" },
      { key: "lahiru", fullName: "Lahiru Wickramasinghe", designation: "Team Leader", phone: "0768812345", joined: 390, role: "team_leader" },
      { key: "nimal", fullName: "Nimal Silva", designation: "Sales Representative", phone: "0712345678", joined: 530, role: "sales_rep" },
      { key: "chaminda", fullName: "Chaminda Rathnayake", designation: "Sales Representative", phone: "0718765432", joined: 450, role: "sales_rep" },
      { key: "dilshan", fullName: "Dilshan Perera", designation: "Sales Representative", phone: "0719087654", joined: 160, role: "sales_rep" },
      { key: "saman", fullName: "Saman Kumara", designation: "Driver", phone: "0751231234", joined: 1300 },
      { key: "ajith", fullName: "Ajith Silva", designation: "Helper", phone: "0754564567", joined: 300 },
      { key: "ranjith", fullName: "Ranjith Gunawardena", designation: "Driver", phone: "0757788990", joined: 420 },
      { key: "mahesh", fullName: "Mahesh Gamage", designation: "Driver", phone: "0759911223", joined: 900, inactive: true },
    ];
    for (const s of staff) {
      const [employee] = await tx
        .insert(schema.employees)
        .values({
          code: await nextEmployeeCode(tx),
          fullName: s.fullName,
          phone: s.phone,
          designation: s.designation,
          joinedOn: dateIso(-s.joined),
          status: s.inactive ? "inactive" : "active",
          createdById: admin.id,
          createdAt: at(Math.max(s.joined, 70), 9),
        })
        .returning({ id: schema.employees.id });
      let userId: string | null = null;
      if (s.role) {
        const [user] = await tx
          .insert(schema.users)
          .values({ employeeId: employee.id, username: s.key, passwordHash, role: s.role, mustChangePassword: remote, createdAt: at(Math.max(s.joined, 70), 9, 30) })
          .returning({ id: schema.users.id });
        userId = user.id;
      }
      people[s.key] = { employeeId: employee.id, userId, fullName: s.fullName, username: s.role ? s.key : undefined, role: s.role };
    }
    // Notifications are only shown to accounts older than them: the admin account predates the history too.
    await tx.update(schema.users).set({ createdAt: at(400, 8) }).where(eq(schema.users.id, admin.id));
    await tx.update(schema.employees).set({ createdAt: at(400, 8), joinedOn: dateIso(-1500) }).where(eq(schema.employees.id, admin.employeeId));
    const actor = (key: string) => ({ id: people[key].userId!, fullName: people[key].fullName });

    /* ---------------- audit trail ---------------- */
    const OFFICE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const PHONE_UA = "Mozilla/5.0 (Linux; Android 14; SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    const fieldRoles = new Set(["team_leader", "sales_rep"]);
    const auditRows: (typeof schema.auditLogs.$inferInsert)[] = [];
    const log = (who: string, action: string, when: Date, summary: string, entity?: { type: string; id: string }, metadata?: Record<string, unknown>) => {
      const p = people[who];
      const field = fieldRoles.has(p.role ?? "");
      auditRows.push({
        userId: p.userId,
        actorName: p.fullName,
        actorRole: p.role ?? null,
        action,
        entityType: entity?.type ?? null,
        entityId: entity?.id ?? null,
        summary,
        metadata: metadata ?? null,
        ipAddress: field ? `112.134.${(p.fullName.length * 7) % 200}.${(p.fullName.length * 13) % 250}` : `192.168.1.${20 + (p.fullName.length % 30)}`,
        userAgent: field ? PHONE_UA : OFFICE_UA,
        createdAt: when,
      });
    };
    const flushAudit = async () => {
      while (auditRows.length) await tx.insert(schema.auditLogs).values(auditRows.splice(0, 200));
    };

    /* ---------------- categories ---------------- */
    const categoryTree: { name: string; description: string; subs?: [string, string][] }[] = [
      { name: "Beverages", description: "Tea, coffee, soft drinks and malted drinks", subs: [["Tea & Coffee", "Tea leaves, tea bags and instant coffee"], ["Soft Drinks", "Carbonated drinks in PET bottles"], ["Malted Drinks", "Milo, Horlicks and similar"]] },
      { name: "Dairy", description: "Milk powder, yoghurt and cheese", subs: [["Milk Powder", "Full cream milk powder packs"], ["Yoghurt & Cheese", "Chilled — keep in the cooler box"]] },
      { name: "Biscuits & Snacks", description: "Biscuits, crackers, cakes and chocolate" },
      { name: "Rice & Grains", description: "Rice, dhal, flour, sugar and pulses — sold by the kilo" },
      { name: "Household", description: "Soap, detergent and cleaning products" },
      { name: "Personal Care", description: "Toothpaste, bath soap and shampoo" },
      { name: "Spices", description: "Chilli, curry and other spice powders" },
      { name: "Oils & Sauces", description: "Cooking oil, sauces and condiments" },
    ];
    const categories: Record<string, string> = {};
    for (const c of categoryTree) {
      const [row] = await tx.insert(schema.categories).values({ name: c.name, description: c.description, createdAt: at(70, 10) }).returning({ id: schema.categories.id });
      categories[c.name] = row.id;
      log("admin", "category.create", at(70, 10), `Created category "${c.name}"`, { type: "category", id: row.id });
      for (const [name, description] of c.subs ?? []) {
        const [sub] = await tx.insert(schema.categories).values({ name, description, parentId: row.id, createdAt: at(70, 10, 5) }).returning({ id: schema.categories.id });
        categories[name] = sub.id;
        log("admin", "category.create", at(70, 10, 5), `Created category "${name}" in ${c.name}`, { type: "category", id: sub.id });
      }
    }
    await tx.insert(schema.categories).values({ name: "Frozen Foods", description: "Stopped — no freezer space at the warehouse", isActive: false, createdAt: at(70, 10, 10) });

    /* ---------------- products ---------------- */
    const SUPPLIERS: Record<string, { name: string; ref: string }> = {
      nestle: { name: "Nestlé Lanka PLC", ref: "NL-INV" },
      cbl: { name: "Ceylon Biscuits Ltd", ref: "CBL" },
      maliban: { name: "Maliban Biscuit Manufactories", ref: "MBM" },
      araliya: { name: "Araliya Rice Mills", ref: "ARM" },
      unilever: { name: "Unilever Sri Lanka", ref: "UL" },
      ccs: { name: "Coca-Cola Beverages Sri Lanka", ref: "CCBSL" },
      elephant: { name: "Ceylon Cold Stores PLC", ref: "CCS" },
      fonterra: { name: "Fonterra Brands Lanka", ref: "FBL" },
      hemas: { name: "Hemas Consumer Brands", ref: "HCB" },
      md: { name: "Lanka Canneries (MD)", ref: "LC" },
      general: { name: "Sathosa Wholesale Supplies", ref: "SWS" },
    };
    // name, sku, category, unit, pack, cost, price, lowest price, alert level, stock kept, supplier, popularity, description
    type CatalogueRow = [string, string, string, string, number, number, number, number | null, number, number, keyof typeof SUPPLIERS, number, string?];
    const catalogue: CatalogueRow[] = [
      ["Milo 400g Tin", "MILO-400", "Malted Drinks", "pcs", 24, 1210, 1450, 1400, 10, 144, "nestle", 5, "Chocolate malt drink, 400 g tin"],
      ["Horlicks 500g Jar", "HOR-500", "Malted Drinks", "pcs", 12, 1150, 1390, 1340, 6, 48, "hemas", 1],
      ["Nescafé Classic 50g", "NES-050", "Tea & Coffee", "pcs", 24, 640, 780, 750, 10, 72, "nestle", 3],
      ["Nescafé 3in1 (20 sachets)", "NES-3IN1", "Tea & Coffee", "pack", 24, 520, 620, 590, 12, 72, "nestle", 2],
      ["Lipton Ceylonta Tea 200g", "LIP-200", "Tea & Coffee", "pack", 20, 455, 560, 530, 15, 120, "unilever", 4],
      ["Dilmah Premium Tea 100 Bags", "DIL-100", "Tea & Coffee", "pack", 12, 690, 820, 790, 12, 72, "general", 2],
      ["Coca-Cola 1.5L", "COKE-1500", "Soft Drinks", "bottle", 12, 330, 400, 380, 24, 144, "ccs", 5],
      ["Sprite 1.5L", "SPR-1500", "Soft Drinks", "bottle", 12, 320, 390, 370, 24, 96, "ccs", 2],
      ["Elephant House Ginger Beer 1.5L", "EGB-1500", "Soft Drinks", "bottle", 12, 300, 360, 345, 24, 120, "elephant", 3],
      ["Anchor Milk Powder 400g", "ANC-400", "Milk Powder", "pack", 24, 1080, 1290, 1250, 12, 96, "fonterra", 5, "Full cream milk powder"],
      ["Anchor Milk Powder 1kg", "ANC-1000", "Milk Powder", "pack", 12, 2550, 2990, 2920, 8, 48, "fonterra", 3],
      ["Lakspray Milk Powder 400g", "LAK-400", "Milk Powder", "pack", 24, 1020, 1220, 1180, 12, 72, "fonterra", 2],
      ["Highland Yoghurt 80g", "HLY-080", "Yoghurt & Cheese", "pcs", 48, 55, 70, null, 48, 96, "general", 2, "Keep chilled; 14-day shelf life"],
      ["Kotmale Cheese Slices 200g", "KOT-200", "Yoghurt & Cheese", "pack", 24, 690, 830, 800, 6, 36, "general", 1],
      ["Munchee Lemon Puff 200g", "MLP-200", "Biscuits & Snacks", "pack", 36, 215, 260, null, 20, 216, "cbl", 5],
      ["Munchee Super Cream Cracker 490g", "MSC-490", "Biscuits & Snacks", "pack", 18, 460, 550, 530, 12, 72, "cbl", 3],
      ["Maliban Cream Crackers 490g", "MAL-490", "Biscuits & Snacks", "pack", 18, 470, 560, 540, 12, 72, "maliban", 3],
      ["Tiara Chocolate Swiss Roll", "TIA-SWR", "Biscuits & Snacks", "pcs", 24, 260, 320, 300, 12, 48, "cbl", 2],
      ["Ritzbury Chocolate 100g", "RTZ-100", "Biscuits & Snacks", "pcs", 48, 230, 290, 270, 24, 96, "cbl", 3],
      ["Samba Rice", "RICE-SMB", "Rice & Grains", "kg", 1, 220, 260, 250, 100, 900, "araliya", 6],
      ["Red Raw Rice", "RICE-RED", "Rice & Grains", "kg", 1, 190, 230, 220, 100, 600, "araliya", 4],
      ["Keeri Samba Rice", "RICE-KRS", "Rice & Grains", "kg", 1, 285, 330, 320, 50, 400, "araliya", 3],
      ["Mysore Dhal", "DHAL-MYS", "Rice & Grains", "kg", 1, 300, 360, 345, 50, 250, "araliya", 4],
      ["Green Gram", "GRM-KG", "Rice & Grains", "kg", 1, 520, 620, 600, 20, 100, "araliya", 1],
      ["White Sugar", "SUG-WHT", "Rice & Grains", "kg", 1, 240, 280, 270, 100, 600, "general", 4],
      ["Prima Wheat Flour 1kg", "PRM-1000", "Rice & Grains", "pack", 10, 210, 250, 240, 30, 200, "general", 3],
      ["Sunlight Soap 110g", "SUN-110", "Household", "pcs", 72, 78, 95, 90, 72, 432, "unilever", 5],
      ["Rin Bar Soap 250g", "RIN-250", "Household", "pcs", 40, 120, 145, 140, 40, 200, "unilever", 3],
      ["Vim Dishwash Bar 300g", "VIM-300", "Household", "pcs", 36, 150, 185, 175, 36, 120, "unilever", 3],
      ["Surf Excel Washing Powder 1kg", "SRF-1000", "Household", "pack", 12, 820, 980, 950, 12, 72, "unilever", 2],
      ["Harpic Toilet Cleaner 500ml", "HAR-500", "Household", "bottle", 12, 560, 680, 650, 8, 48, "general", 1],
      ["Signal Toothpaste 120g", "SIG-120", "Personal Care", "pcs", 48, 210, 255, 245, 24, 144, "unilever", 3],
      ["Clogard Toothpaste 120g", "CLO-120", "Personal Care", "pcs", 48, 190, 230, 220, 24, 120, "hemas", 2],
      ["Baby Cheramy Soap 100g", "BCH-100", "Personal Care", "pcs", 72, 95, 120, 115, 48, 216, "hemas", 4],
      ["Lifebuoy Soap 100g", "LFB-100", "Personal Care", "pcs", 72, 110, 135, 130, 48, 216, "unilever", 3],
      ["Sunsilk Shampoo 180ml", "SNS-180", "Personal Care", "bottle", 24, 590, 710, 680, 12, 72, "unilever", 2],
      ["MD Chilli Powder 250g", "MDC-250", "Spices", "pack", 24, 330, 395, 380, 12, 72, "md", 3],
      ["MD Curry Powder 250g", "MDK-250", "Spices", "pack", 24, 360, 430, 410, 12, 72, "md", 2],
      ["Turmeric Powder 100g", "TUR-100", "Spices", "pack", 48, 140, 175, 165, 24, 96, "md", 1],
      ["Black Pepper 100g", "PEP-100", "Spices", "pack", 48, 290, 350, 335, 12, 48, "md", 1],
      ["Fortune Coconut Oil 1L", "FCO-1000", "Oils & Sauces", "bottle", 12, 780, 920, 890, 12, 96, "general", 3],
      ["MD Tomato Sauce 400g", "MDT-400", "Oils & Sauces", "bottle", 24, 380, 450, 430, 12, 72, "md", 2],
    ];
    /** Prices before a change part-way through the history: [days ago it changed, old cost, old price, old lowest price, reason]. */
    const PRICE_CHANGES: Record<string, [number, number, number, number | null, string]> = {
      "MILO-400": [28, 1160, 1400, 1350, "Nestlé price revision (new cost from supplier)"],
      "COKE-1500": [20, 315, 380, 360, "Coca-Cola distributor price increase"],
      "SUG-WHT": [35, 255, 295, 285, "Sugar price dropped — passed on to customers"],
      "ANC-400": [14, 1040, 1250, 1210, "Fonterra price revision"],
    };
    type Product = { id: string; name: string; sku: string; unit: string; packSize: number; cost: number; price: number; min: number | null; reorder: number; level: number; supplier: string; weight: number };
    const products: Record<string, Product> = {};
    for (const [name, sku, category, unit, packSize, cost, price, min, reorder, level, supplier, weight, description] of catalogue) {
      const barcode = inStoreEan13(await seq("product_barcode_seq"));
      const change = PRICE_CHANGES[sku];
      const [p] = await tx
        .insert(schema.products)
        .values({ name, sku, barcode, categoryId: categories[category], unit, packSize, costPrice: cost, sellingPrice: price, minSellingPrice: min, reorderLevel: reorder, description: description ?? null, createdById: admin.id, createdAt: at(70, 11), updatedAt: change ? at(change[0], 8) : at(70, 11) })
        .returning({ id: schema.products.id });
      await tx.insert(schema.productPriceHistory).values({
        productId: p.id,
        costPrice: change ? change[1] : cost,
        sellingPrice: change ? change[2] : price,
        minSellingPrice: change ? change[3] : min,
        reason: "Opening price",
        changedById: admin.id,
        changedByName: admin.fullName,
        createdAt: at(70, 11),
      });
      log("admin", "product.create", at(70, 11), `Created product ${sku} — ${name}`, { type: "product", id: p.id });
      products[sku] = { id: p.id, name, sku, unit, packSize, cost, price, min, reorder, level, supplier, weight };
    }
    {
      // A discontinued product, kept for its history.
      const barcode = inStoreEan13(await seq("product_barcode_seq"));
      await tx.insert(schema.products).values({ name: "Elephant House Cream Soda 1.5L", sku: "ECS-1500", barcode, categoryId: categories["Soft Drinks"], unit: "bottle", packSize: 12, costPrice: 300, sellingPrice: 360, minSellingPrice: 345, isActive: false, description: "Discontinued by the supplier", createdById: admin.id, createdAt: at(70, 11) });
    }
    const productList = Object.values(products);
    /** The price list in force on a given day. */
    const priceOn = (sku: string, daysAgo: number) => {
      const p = products[sku];
      const change = PRICE_CHANGES[sku];
      return change && daysAgo > change[0] ? { cost: change[1], price: change[2], min: change[3] } : { cost: p.cost, price: p.price, min: p.min };
    };

    /* ---------------- areas & customers ---------------- */
    const areaRows: [string, string][] = [
      ["Malabe", "Malabe town, Thalahena and Pittugala"],
      ["Kaduwela", "Kaduwela town and Kandy Road up to Ranala"],
      ["Athurugiriya", "Athurugiriya town and Oruwala"],
      ["Battaramulla", "Battaramulla, Pelawatta and Thalangama"],
      ["Rajagiriya", "Rajagiriya and Welikada"],
      ["Nugegoda", "Nugegoda town, Mirihana and Gangodawila"],
      ["Kottawa", "Kottawa, Pannipitiya and Rukmalgama"],
      ["Homagama", "Homagama town and Godagama"],
      ["Maharagama", "Maharagama town and Navinna"],
    ];
    const areas: Record<string, string> = {};
    for (const [name, description] of areaRows) {
      const [a] = await tx.insert(schema.areas).values({ name, description, createdAt: at(70, 12) }).returning({ id: schema.areas.id });
      areas[name] = a.id;
      log("admin", "area.create", at(70, 12), `Created area "${name}"`, { type: "area", id: a.id });
    }

    type Pay = "cash" | "cheque" | "credit" | "mixed";
    type Cust = { key: string; id: string; name: string; label: string; phone: string; address: string; area: string; type: "retail" | "wholesale"; creditLimit: number; pay: Pay; since: number; slow?: boolean };
    const customers: Record<string, Cust> = {};
    // key, phone, contact, shop, address, area, type, credit limit, how they pay, customer since (days ago), notes
    const customerRows: [string, string, string, string | null, string, string, "retail" | "wholesale", number, Pay, number, string?][] = [
      ["ruwan", "0775551234", "Ruwan Jayasinghe", "Ruwan Stores", "12 Main Street, Malabe", "Malabe", "retail", 25000, "cash", 300],
      ["kumari", "0712223333", "Kumari Perera", "Kumari Grocery", "45 Temple Road, Kaduwela", "Kaduwela", "retail", 15000, "cheque", 280],
      ["lanka", "0114567890", "Mahinda Gunasekara", "Lanka Wholesale Traders", "88 Kandy Road, Kaduwela", "Kaduwela", "wholesale", 150000, "credit", 260, "Pays by bank transfer every Friday"],
      ["sameera", "0763456789", "Sameera Bandara", "Sameera Super", "7 Hospital Road, Battaramulla", "Battaramulla", "retail", 30000, "mixed", 250],
      ["rizwan", "0789876543", "Fathima Rizwan", "Rizwan Stores", "21 Pannipitiya Road, Kottawa", "Kottawa", "retail", 0, "cash", 240, "Cash only"],
      ["nuwan", "0701112233", "Nuwan Silva", "New Nuwan Mini Mart", "155 Athurugiriya Road, Athurugiriya", "Athurugiriya", "retail", 20000, "cash", 230],
      ["kumar", "0752223344", "Dinesh Kumar", "Kumar Wholesale", "3 Pelawatta Road, Battaramulla", "Battaramulla", "wholesale", 100000, "credit", 220, "Call before arriving"],
      ["chathu", "0724445566", "Chathura Weerasinghe", "Chathu Grocery", "62 Pittugala Road, Malabe", "Malabe", "retail", 10000, "cheque", 210],
      ["priyanka", "0778889900", "Priyanka De Silva", null, "14/2 Station Road, Kottawa", "Kottawa", "retail", 0, "cash", 200],
      ["herath", "0716667788", "Asanka Herath", "Herath Stores", "9 Thalahena Junction, Malabe", "Malabe", "retail", 15000, "cash", 195],
      ["sanjeewa", "0773219876", "Sanjeewa Rodrigo", "Sanjeewa Stores", "201 New Kandy Road, Malabe", "Malabe", "retail", 20000, "cash", 190],
      ["malabe_super", "0112748800", "Rohan Peiris", "Malabe Super Centre", "1 Kaduwela Road, Malabe", "Malabe", "wholesale", 200000, "credit", 185, "Deliver to the back store, gate B"],
      ["dinusha", "0717771234", "Dinusha Karunaratne", "Dinusha Food City", "34 Ranala Road, Kaduwela", "Kaduwela", "retail", 40000, "cheque", 180],
      ["wijaya", "0112539900", "Wijaya Senanayake", "Wijaya Traders", "77 Kandy Road, Kaduwela", "Kaduwela", "wholesale", 120000, "credit", 175],
      ["amal", "0762345098", "Amal Rathnayake", "Amal Grocery", "18 Oruwala Road, Athurugiriya", "Athurugiriya", "retail", 0, "cash", 170],
      ["athuru_mart", "0779090901", "Gayan Fonseka", "Athuru Mini Mart", "5 Habarakada Road, Athurugiriya", "Athurugiriya", "retail", 15000, "mixed", 165],
      ["hasini", "0713456222", "Hasini Mendis", "Hasini Stores", "56 Thalangama North, Battaramulla", "Battaramulla", "retail", 0, "cash", 160],
      ["diyawanna", "0768877665", "Upul Diyawanna", "Diyawanna Super", "12 Parliament Road, Battaramulla", "Battaramulla", "retail", 50000, "cheque", 155],
      ["raja_super", "0112861234", "Ishan Jayawardena", "Rajagiriya Super Market", "402 Sri Jayawardenepura Mawatha, Rajagiriya", "Rajagiriya", "wholesale", 180000, "credit", 150],
      ["nimali", "0774512369", "Nimali Herath", "Nimali Grocery", "8 Obeysekara Road, Rajagiriya", "Rajagiriya", "retail", 0, "cash", 145],
      ["greenleaf", "0779988776", "Thushara Alwis", "Green Leaf Café", "61 Welikada Road, Rajagiriya", "Rajagiriya", "retail", 10000, "mixed", 140, "Café — morning deliveries only"],
      ["nugegoda_tr", "0112812345", "Sunil Abeysekara", "Nugegoda Traders", "120 High Level Road, Nugegoda", "Nugegoda", "wholesale", 150000, "credit", 135],
      ["lakmini", "0711239876", "Lakmini Fernando", "Lakmini Stores", "22 Stanley Thilakaratne Mw, Nugegoda", "Nugegoda", "retail", 25000, "cheque", 130],
      ["jayasiri", "0765432178", "Jayasiri Pathirana", "Jayasiri Stores", "4 Mirihana Road, Nugegoda", "Nugegoda", "retail", 0, "cash", 125],
      ["anoma", "0772109876", "Anoma Wickramasinghe", null, "17/3 Gangodawila, Nugegoda", "Nugegoda", "retail", 0, "cash", 120],
      ["kottawa_city", "0714455667", "Nalin Perera", "Kottawa City Mart", "88 High Level Road, Kottawa", "Kottawa", "retail", 30000, "mixed", 115],
      ["silva_bros", "0112781122", "Roshan Silva", "Silva Brothers", "15 Rukmalgama Road, Kottawa", "Kottawa", "wholesale", 100000, "credit", 110],
      ["homagama_fc", "0763322110", "Pubudu Weerakoon", "Homagama Food Centre", "45 Highlevel Road, Homagama", "Homagama", "retail", 35000, "cheque", 105],
      ["pathum", "0718899001", "Pathum Kodikara", "Pathum Stores", "9 Godagama Road, Homagama", "Homagama", "retail", 0, "cash", 100],
      ["homagama_ws", "0112855443", "Chandana Liyanage", "Homagama Wholesale", "2 Station Road, Homagama", "Homagama", "wholesale", 160000, "credit", 95, "Slow payer — follow up on old invoices"],
      ["chandima", "0753344556", "Chandima Ratnayake", null, "33/1 Katuwana Road, Homagama", "Homagama", "retail", 0, "cash", 90],
      ["maha_mart", "0779876501", "Saman Edirisinghe", "Maharagama Mini Mart", "140 High Level Road, Maharagama", "Maharagama", "retail", 0, "cash", 85],
      ["dilan", "0712309871", "Dilan Rajapaksha", "Dilan Grocery", "6 Navinna Junction, Maharagama", "Maharagama", "retail", 15000, "mixed", 80],
      ["royal_bakers", "0768899221", "Kanchana Gunasekara", "Royal Bakers", "51 Old Road, Maharagama", "Maharagama", "retail", 30000, "cheque", 75, "Buys flour and sugar in bulk"],
      // Customers who joined during the history (they only order after joining).
      ["new_lanka", "0778123456", "Harsha Ekanayake", "New Lanka Stores", "71 Kandy Road, Kaduwela", "Kaduwela", "retail", 15000, "cash", 44],
      ["ocean_fresh", "0765559012", "Ruwani Silva", "Ocean Fresh Mart", "12 Pelawatta, Battaramulla", "Battaramulla", "retail", 20000, "mixed", 31],
      ["godagama", "0716543287", "Ajantha Perera", "Godagama Grocery", "88 Godagama Road, Homagama", "Homagama", "retail", 0, "cash", 19],
    ];
    for (const [key, phone, name, business, address, area, type, creditLimit, pay, since, notes] of customerRows) {
      const code = `CUS-${String(await seq("customer_code_seq")).padStart(5, "0")}`;
      const createdBy = since > 60 ? "sunil" : pick(["sunil", "nadeesha"]);
      const created = at(since, 11, int(0, 50));
      const [c] = await tx
        .insert(schema.customers)
        .values({ code, name, businessName: business, phone, address, areaId: areas[area], type, creditLimit, notes: notes ?? null, createdById: people[createdBy].userId, createdAt: created, updatedAt: created })
        .returning({ id: schema.customers.id });
      customers[key] = { key, id: c.id, name, label: business ?? name, phone, address, area, type, creditLimit, pay, since, slow: key === "homagama_ws" };
      log(createdBy, "customer.create", created, `Added customer ${code} — ${business ?? name}`, { type: "customer", id: c.id });
    }
    {
      const code = `CUS-${String(await seq("customer_code_seq")).padStart(5, "0")}`;
      await tx.insert(schema.customers).values({ code, name: "Lucky Bandara", businessName: "Lucky Stores", phone: "0753219870", address: "3 Temple Road, Malabe", areaId: areas.Malabe, notes: "Shop closed down", isActive: false, createdById: people.sunil.userId, createdAt: at(150, 11) });
    }
    const customerList = Object.values(customers);

    /* ---------------- vehicles & teams ---------------- */
    const [lorry] = await tx
      .insert(schema.vehicles)
      .values({ registrationNo: "WP CAB-1234", type: "lorry", makeModel: "Isuzu Elf 250", capacityKg: 2500, insuranceExpiry: dateIso(140), licenceExpiry: dateIso(210), createdAt: at(70, 13) })
      .returning({ id: schema.vehicles.id });
    const [van] = await tx
      .insert(schema.vehicles)
      .values({ registrationNo: "WP LK-5678", type: "van", makeModel: "Toyota Dyna", capacityKg: 1500, insuranceExpiry: dateIso(18), licenceExpiry: dateIso(95), notes: "Insurance renewal due this month", createdAt: at(70, 13) })
      .returning({ id: schema.vehicles.id });
    const [van2] = await tx
      .insert(schema.vehicles)
      .values({ registrationNo: "WP PH-2468", type: "van", makeModel: "Nissan Caravan", capacityKg: 1200, insuranceExpiry: dateIso(250), licenceExpiry: dateIso(41), createdAt: at(70, 13) })
      .returning({ id: schema.vehicles.id });
    await tx.insert(schema.vehicles).values({ registrationNo: "WP BAA-4321", type: "motorcycle", makeModel: "Bajaj CT100", capacityKg: 120, status: "maintenance", insuranceExpiry: dateIso(60), licenceExpiry: dateIso(-5), notes: "Clutch repair — back next week", createdAt: at(70, 13) });
    for (const reg of ["WP CAB-1234", "WP LK-5678", "WP PH-2468", "WP BAA-4321"]) log("admin", "vehicle.create", at(70, 13), `Added vehicle ${reg}`);

    type Team = { key: string; id: string; name: string; vehicleId: string; reg: string; leader: string; rep: string; areas: string[] };
    const teamDefs: Omit<Team, "id">[] = [
      { key: "A", name: "Malabe Route", vehicleId: lorry.id, reg: "WP CAB-1234", leader: "kamal", rep: "nimal", areas: ["Malabe", "Kaduwela", "Athurugiriya"] },
      { key: "B", name: "Battaramulla Route", vehicleId: van.id, reg: "WP LK-5678", leader: "pradeep", rep: "chaminda", areas: ["Battaramulla", "Rajagiriya", "Nugegoda"] },
      { key: "C", name: "Kottawa Route", vehicleId: van2.id, reg: "WP PH-2468", leader: "lahiru", rep: "dilshan", areas: ["Kottawa", "Homagama", "Maharagama"] },
    ];
    const teams: Team[] = [];
    for (const t of teamDefs) {
      const [row] = await tx.insert(schema.teams).values({ name: t.name, vehicleId: t.vehicleId, createdAt: at(70, 14) }).returning({ id: schema.teams.id });
      teams.push({ ...t, id: row.id });
      log("admin", "team.create", at(70, 14), `Created team ${t.name}`, { type: "team", id: row.id });
    }
    const [teamA, teamB, teamC] = teams;
    await tx.insert(schema.teamMembers).values([
      { teamId: teamA.id, employeeId: people.kamal.employeeId, role: "leader" },
      { teamId: teamA.id, employeeId: people.nimal.employeeId, role: "sales_rep" },
      { teamId: teamA.id, employeeId: people.saman.employeeId, role: "driver" },
      { teamId: teamB.id, employeeId: people.pradeep.employeeId, role: "leader" },
      { teamId: teamB.id, employeeId: people.chaminda.employeeId, role: "sales_rep" },
      { teamId: teamB.id, employeeId: people.ajith.employeeId, role: "helper" },
      { teamId: teamC.id, employeeId: people.lahiru.employeeId, role: "leader" },
      { teamId: teamC.id, employeeId: people.dilshan.employeeId, role: "sales_rep" },
      { teamId: teamC.id, employeeId: people.ranjith.employeeId, role: "driver" },
    ]);
    await tx.insert(schema.teamAreas).values(teams.flatMap((t) => t.areas.map((a) => ({ teamId: t.id, areaId: areas[a] }))));
    const teamFor = (area: string) => teams.find((t) => t.areas.includes(area))!;

    /* ---------------- shared business steps ---------------- */
    type Line = { sku: string; qty: number; price?: number; discount?: number };
    const history = (orderId: string, from: string | null, to: string, by: string, when: Date, note?: string) =>
      tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: from as never, toStatus: to as never, note: note ?? null, byId: people[by].userId, byName: people[by].fullName, createdAt: when });

    const whAvailable = async (productId: string) => {
      const [r] = await tx.select({ onHand: schema.warehouseStock.onHand, reserved: schema.warehouseStock.reserved }).from(schema.warehouseStock).where(eq(schema.warehouseStock.productId, productId));
      return r ? roundQty(r.onHand - r.reserved) : 0;
    };
    const whOnHand = async (productId: string) => {
      const [r] = await tx.select({ onHand: schema.warehouseStock.onHand }).from(schema.warehouseStock).where(eq(schema.warehouseStock.productId, productId));
      return r?.onHand ?? 0;
    };

    async function createOrder(key: string, lines: Line[], opts: { created: Date; deliveryDate: string; status: "draft" | "confirmed" | "cancelled"; taker?: string; orderDiscount?: number; notes?: string; cancelAt?: Date; cancelReason?: string; daysAgo?: number }) {
      const c = customers[key];
      const items = lines.map((l) => {
        const p = products[l.sku];
        const unitPrice = l.price ?? (opts.daysAgo != null ? priceOn(l.sku, opts.daysAgo).price : p.price);
        const discount = l.discount ?? 0;
        return { p, quantity: l.qty, unitPrice, discount, lineTotal: round2(l.qty * unitPrice - discount) };
      });
      const subtotal = round2(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
      const lineDiscountTotal = round2(items.reduce((s, i) => s + i.discount, 0));
      const orderDiscount = opts.orderDiscount ?? 0;
      const total = round2(subtotal - lineDiscountTotal - orderDiscount);
      const taker = opts.taker ?? "sunil";
      const created = opts.created;
      const confirmed = opts.status !== "draft";
      if (confirmed) await changeReservations(tx, items.map((i) => ({ productId: i.p.id, quantity: i.quantity })), "reserve");
      const number = `ORD-${dateIso(0).slice(0, 4)}-${String(await seq("order_seq")).padStart(6, "0")}`;
      const [o] = await tx
        .insert(schema.orders)
        .values({
          number,
          customerId: c.id,
          status: confirmed ? "confirmed" : "draft",
          deliveryDate: opts.deliveryDate,
          deliveryAddress: c.address,
          areaId: areas[c.area],
          contactPhone: c.phone,
          notes: opts.notes ?? null,
          subtotal,
          lineDiscountTotal,
          orderDiscount,
          total,
          createdById: people[taker].userId,
          createdByName: people[taker].fullName,
          createdAt: created,
          updatedAt: created,
          confirmedAt: confirmed ? created : null,
        })
        .returning({ id: schema.orders.id });
      const inserted = await tx
        .insert(schema.orderItems)
        .values(items.map((i) => ({ orderId: o.id, productId: i.p.id, productName: i.p.name, sku: i.p.sku, unit: i.p.unit, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discount, lineTotal: i.lineTotal, reservedQuantity: confirmed ? i.quantity : 0 })))
        .returning();
      await history(o.id, null, confirmed ? "confirmed" : "draft", taker, created, confirmed ? "Stock reserved" : undefined);
      log(taker, "order.create", created, `Took order ${number} for ${c.label} — ${formatMoney(total)}`, { type: "order", id: o.id });
      if (opts.status === "cancelled") {
        const when = opts.cancelAt ?? new Date(created.getTime() + 5 * 60 * 60 * 1000);
        const reason = opts.cancelReason ?? "Customer changed their mind";
        await changeReservations(tx, items.map((i) => ({ productId: i.p.id, quantity: i.quantity })), "release");
        await tx.update(schema.orders).set({ status: "cancelled", cancelReason: reason, cancelledAt: when, updatedAt: when }).where(eq(schema.orders.id, o.id));
        await history(o.id, "confirmed", "cancelled", taker, when, reason);
        log(taker, "order.cancel", when, `Cancelled order ${number} — ${reason}`, { type: "order", id: o.id });
      }
      return { id: o.id, number, total, subtotal, lineDiscountTotal, customer: c, items: inserted, deliveryDate: opts.deliveryDate };
    }
    type Order = Awaited<ReturnType<typeof createOrder>>;

    async function assign(o: Order, team: Team, when: Date, from: "confirmed" | "failed" = "confirmed", deliveryDate = o.deliveryDate) {
      const number = await nextDocumentNumber(tx, "delivery");
      const [d] = await tx
        .insert(schema.deliveries)
        .values({ number, orderId: o.id, teamId: team.id, vehicleId: team.vehicleId, deliveryDate, assignedById: people.sunil.userId, assignedByName: people.sunil.fullName, assignedAt: when, createdAt: when, updatedAt: when })
        .returning({ id: schema.deliveries.id });
      const items = await tx
        .insert(schema.deliveryItems)
        .values(o.items.map((i) => ({ deliveryId: d.id, orderItemId: i.id, productId: i.productId, productName: i.productName, unit: i.unit, quantity: i.quantity })))
        .returning();
      await tx.update(schema.orders).set({ status: "assigned", deliveryDate, updatedAt: when }).where(eq(schema.orders.id, o.id));
      await history(o.id, from, "assigned", "sunil", when, `Assigned to ${team.name} (${number})${from === "failed" ? " — second attempt" : ""}`);
      log("sunil", "delivery.assign", when, `Assigned ${o.number} to ${team.name} for ${formatDate(deliveryDate)}`, { type: "delivery", id: d.id });
      return { id: d.id, number, items, team };
    }
    type Delivery = Awaited<ReturnType<typeof assign>>;

    /** Completes a delivery from the warehouse (like the app does for goods not loaded on a vehicle). */
    async function deliver(o: Order, d: Delivery, opts: { by: string; when: Date; receiver: string; short?: Record<string, number> }) {
      const lines = d.items.map((it) => {
        const oi = o.items.find((x) => x.id === it.orderItemId)!;
        const delivered = roundQty(Math.max(0, it.quantity - (opts.short?.[oi.sku] ?? 0)));
        return { it, oi, delivered };
      });
      await changeReservations(tx, lines.map((l) => ({ productId: l.it.productId, quantity: l.it.quantity })), "release");
      for (const l of [...lines].sort((a, b) => a.it.productId.localeCompare(b.it.productId))) {
        if (l.delivered > 0) {
          await postMovement(tx, { productId: l.it.productId, type: "order_delivery", quantity: -l.delivered, consumesReservation: true, reference: { type: "order", id: o.id, number: o.number }, note: `${d.number} — ${o.customer.label}`, actor: actor(opts.by) });
        }
        await tx.update(schema.deliveryItems).set({ deliveredQuantity: l.delivered }).where(eq(schema.deliveryItems.id, l.it.id));
        await tx.update(schema.orderItems).set({ deliveredQuantity: l.delivered }).where(eq(schema.orderItems.id, l.oi.id));
      }
      const factor = o.subtotal - o.lineDiscountTotal > 0 ? o.total / (o.subtotal - o.lineDiscountTotal) : 1;
      const value = round2(lines.reduce((s, l) => s + (l.delivered * l.oi.lineTotal) / l.oi.quantity, 0) * factor);
      const full = lines.every((l) => l.delivered === l.it.quantity);
      const status = full ? "delivered" : "partially_delivered";
      const dispatched = new Date(Math.min(opts.when.getTime() - 60 * 60 * 1000, at(daysAgoOf(opts.when), 8, 45).getTime()));
      await tx
        .update(schema.deliveries)
        .set({ status, receiverName: opts.receiver, deliveredValue: value, dispatchedAt: dispatched, completedAt: opts.when, completedById: people[opts.by].userId, completedByName: people[opts.by].fullName, updatedAt: opts.when })
        .where(eq(schema.deliveries.id, d.id));
      await tx.update(schema.orders).set({ status, updatedAt: opts.when }).where(eq(schema.orders.id, o.id));
      await history(o.id, "assigned", "out_for_delivery", opts.by, dispatched, "Run started");
      await history(o.id, "out_for_delivery", status, opts.by, opts.when, `Received by ${opts.receiver} (${d.number})${full ? "" : " — some items short, the rest returned to available stock"}`);
      await stamp(opts.when);
      log(opts.by, "delivery.complete", opts.when, `${full ? "Delivered" : "Partly delivered"} ${o.number} to ${o.customer.label} — ${formatMoney(value)}`, { type: "delivery", id: d.id });
      return value;
    }

    async function failDelivery(o: Order, d: Delivery, opts: { by: string; when: Date; reason: string; note?: string }) {
      const dispatched = new Date(opts.when.getTime() - 90 * 60 * 1000);
      await tx
        .update(schema.deliveries)
        .set({ status: "failed", failureReason: opts.reason, note: opts.note ?? null, dispatchedAt: dispatched, completedAt: opts.when, completedById: people[opts.by].userId, completedByName: people[opts.by].fullName, updatedAt: opts.when })
        .where(eq(schema.deliveries.id, d.id));
      await tx.update(schema.orders).set({ status: "failed", updatedAt: opts.when }).where(eq(schema.orders.id, o.id));
      await history(o.id, "assigned", "out_for_delivery", opts.by, dispatched, "Run started");
      await history(o.id, "out_for_delivery", "failed", opts.by, opts.when, `Not delivered (${d.number}) — ${FAILURE_REASONS[opts.reason]}${opts.note ? `: ${opts.note}` : ""}`);
      log(opts.by, "delivery.fail", opts.when, `Could not deliver ${o.number} to ${o.customer.label} — ${FAILURE_REASONS[opts.reason]}`, { type: "delivery", id: d.id });
    }

    /** The working day `n` working days after `daysAgo` (Sundays closed). */
    const workingDaysAfter = (daysAgo: number, n: number) => {
      let d = daysAgo;
      for (let i = 0; i < n; i++) {
        d--;
        while (weekday(d) === 0) d--;
      }
      return d;
    };

    /* Money owed, per document, for the payment logic. */
    type OpenDoc = { kind: "order" | "sale"; id: string; number: string; customer: string; due: number; day: number };
    const openDocs: OpenDoc[] = [];
    const owe = (doc: OpenDoc) => doc.due > 0.005 && openDocs.push(doc);
    const settle = (docs: { doc: OpenDoc; amount: number }[]) => {
      for (const { doc, amount } of docs) doc.due = round2(doc.due - amount);
      for (let i = openDocs.length - 1; i >= 0; i--) if (openDocs[i].due <= 0.005) openDocs.splice(i, 1);
    };
    const allocationsFor = (docs: { doc: OpenDoc; amount: number }[]) => docs.map(({ doc, amount }) => (doc.kind === "order" ? { orderId: doc.id, amount } : { saleId: doc.id, amount }));

    type Cheque = { paymentId: string; number: string; amount: number; customer: string; docs: { doc: OpenDoc; amount: number }[]; verifyOn: number; bounce: boolean };
    const toVerify: Cheque[] = [];

    async function pay(c: Cust, method: "cash" | "cheque" | "bank_transfer" | "card", amount: number, docs: { doc: OpenDoc; amount: number }[], opts: { when: Date; by: string; source: "delivery" | "office" | "field" | "pos"; team?: Team; notes?: string; verifyIn?: number; bounce?: boolean }) {
      const cheque = method === "cheque";
      const transfer = method === "bank_transfer";
      const payment = await createPayment(tx, {
        customerId: c.id,
        method,
        amount,
        source: opts.source,
        collector: actor(opts.by),
        teamId: opts.team?.id ?? null,
        vehicleId: opts.team?.vehicleId ?? null,
        bankName: cheque || transfer ? pick(["Bank of Ceylon", "Commercial Bank", "Sampath Bank", "People's Bank", "Hatton National Bank"]) : null,
        chequeNo: cheque ? String(int(100000, 999999)) : null,
        chequeDate: cheque ? dateIso(-daysAgoOf(opts.when) + int(0, 5)) : null,
        referenceNo: transfer ? `TRX-${int(100000, 999999)}` : null,
        notes: opts.notes ?? null,
        receivedAt: opts.when,
        allocations: allocationsFor(docs),
      });
      await tx.update(schema.payments).set({ createdAt: opts.when }).where(eq(schema.payments.id, payment.id));
      await stamp(opts.when);
      settle(docs);
      log(opts.by, "payment.create", opts.when, `Recorded ${payment.number}: ${formatMoney(amount)} ${method.replace("_", " ")} from ${c.label}`, { type: "payment", id: payment.id });
      if (cheque || transfer) toVerify.push({ paymentId: payment.id, number: payment.number, amount, customer: c.key, docs, verifyOn: workingDaysAfter(daysAgoOf(opts.when), opts.verifyIn ?? (transfer ? 1 : 2)), bounce: !!opts.bounce });
      return payment;
    }

    /* ---------------- POS (van) sales ---------------- */
    let invoiceCount = 0;
    async function sale(team: Team, opts: { seller: string; customer?: string; lines: Line[]; method: "cash" | "card" | "credit"; paid?: number; cashGiven?: number; when: Date; daysAgo?: number; approver?: string }) {
      const c = opts.customer ? customers[opts.customer] : null;
      const items = opts.lines.map((l) => {
        const p = products[l.sku];
        const unitPrice = l.price ?? (opts.daysAgo != null ? priceOn(l.sku, opts.daysAgo).price : p.price);
        const cost = opts.daysAgo != null ? priceOn(l.sku, opts.daysAgo).cost : p.cost;
        const discount = l.discount ?? 0;
        return { p, quantity: l.qty, unitPrice, cost, discount, lineTotal: round2(l.qty * unitPrice - discount) };
      });
      const subtotal = round2(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
      const lineDiscountTotal = round2(items.reduce((s, i) => s + i.discount, 0));
      const total = round2(subtotal - lineDiscountTotal);
      const discountPercent = subtotal > 0 ? Math.round((lineDiscountTotal / subtotal) * 10000) / 100 : 0;
      const paid = opts.method === "credit" ? Math.min(total, opts.paid ?? 0) : total;
      const cashGiven = opts.method === "cash" || (opts.method === "credit" && paid > 0) ? Math.max(paid, opts.cashGiven ?? paid) : null;
      const when = opts.when;
      const number = `INV-${dateIso(0).slice(0, 4)}-${String(await seq("invoice_seq")).padStart(6, "0")}`;
      invoiceCount++;
      const [s] = await tx
        .insert(schema.sales)
        .values({
          number, vehicleId: team.vehicleId, teamId: team.id, sellerId: people[opts.seller].userId, sellerName: people[opts.seller].fullName,
          customerId: c?.id ?? null, customerName: c?.label ?? "Walk-in customer", customerPhone: c?.phone ?? null,
          paymentMethod: opts.method, subtotal, lineDiscountTotal, total, discountPercent,
          costTotal: round2(items.reduce((sum, i) => sum + i.quantity * i.cost, 0)),
          paidAtSale: paid, cashReceived: cashGiven, changeGiven: cashGiven != null ? round2(cashGiven - paid) : null,
          publicToken: randomBytes(18).toString("base64url"), createdAt: when,
        })
        .returning({ id: schema.sales.id });
      await tx.insert(schema.saleItems).values(items.map((i) => ({ saleId: s.id, productId: i.p.id, productName: i.p.name, sku: i.p.sku, unit: i.p.unit, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discount, lineTotal: i.lineTotal, unitCost: i.cost })));
      if (opts.approver && discountPercent > 5) {
        await tx.insert(schema.discountApprovals).values({ saleId: s.id, sellerId: people[opts.seller].userId, approvedById: people[opts.approver].userId, approvedByName: people[opts.approver].fullName, discountAmount: lineDiscountTotal, discountPercent, limitPercent: 5, createdAt: when });
      }
      for (const i of [...items].sort((a, b) => a.p.id.localeCompare(b.p.id))) {
        await postVehicleMovement(tx, { vehicleId: team.vehicleId, productId: i.p.id, type: "sale", quantity: -i.quantity, reference: { type: "sale", id: s.id, number }, note: c?.label ?? null, actor: actor(opts.seller) });
      }
      let paymentId: string | null = null;
      if (paid > 0) {
        const payment = await createPayment(tx, {
          customerId: c?.id ?? null, method: opts.method === "card" ? "card" : "cash", amount: paid, source: "pos", collector: actor(opts.seller), teamId: team.id, vehicleId: team.vehicleId,
          referenceNo: opts.method === "card" ? `APP-${int(100000, 999999)}` : null, receivedAt: when, allocations: [{ saleId: s.id, amount: paid }],
        });
        await tx.update(schema.payments).set({ createdAt: when }).where(eq(schema.payments.id, payment.id));
        paymentId = payment.id;
      }
      await stamp(when);
      if (c && total - paid > 0.005) owe({ kind: "sale", id: s.id, number, customer: c.key, due: round2(total - paid), day: daysAgoOf(when) });
      log(opts.seller, "sale.create", when, `Sale ${number} to ${c?.label ?? "a walk-in customer"} — ${formatMoney(total)} (${opts.method})`, { type: "sale", id: s.id });
      return { id: s.id, number, total, paid, paymentId, items };
    }

    async function loadVehicle(team: Team, lines: [string, number][], when: Date, opts: { decidedBy?: string; status?: "posted" | "pending"; note?: string } = {}) {
      const number = await nextDocumentNumber(tx, "loading");
      const status = opts.status ?? "posted";
      const decidedBy = opts.decidedBy ?? "indika";
      const requested = new Date(when.getTime() - 40 * 60 * 1000);
      const [t] = await tx
        .insert(schema.stockTransfers)
        .values({
          number, vehicleId: team.vehicleId, teamId: team.id, loadDate: dateIso(-daysAgoOf(when)), status, notes: opts.note ?? `Shop sales on the ${team.name}`,
          requestedById: people[team.leader].userId, requestedByName: people[team.leader].fullName, createdAt: requested,
          ...(status === "posted" ? { decidedById: people[decidedBy].userId, decidedByName: people[decidedBy].fullName, decidedAt: when } : {}),
        })
        .returning({ id: schema.stockTransfers.id });
      await tx.insert(schema.stockTransferItems).values(lines.map(([sku, q]) => ({ transferId: t.id, productId: products[sku].id, orderQuantity: 0, requestedExtra: q, approvedExtra: status === "posted" ? q : null })));
      log(team.leader, "transfer.request", requested, `Requested loading ${number} for ${team.reg}`, { type: "transfer", id: t.id });
      if (status === "posted") {
        for (const [sku, q] of [...lines].sort((a, b) => products[a[0]].id.localeCompare(products[b[0]].id))) {
          await postMovement(tx, { productId: products[sku].id, type: "transfer_out", quantity: -q, reference: { type: "transfer", id: t.id, number }, note: `Loaded on ${team.reg}`, actor: actor(decidedBy) });
          await postVehicleMovement(tx, { vehicleId: team.vehicleId, productId: products[sku].id, type: "load", quantity: q, reference: { type: "transfer", id: t.id, number }, actor: actor(decidedBy) });
        }
        await stamp(when);
        log(decidedBy, "transfer.approve", when, `Approved loading ${number}: ${lines.length} products onto ${team.reg}`, { type: "transfer", id: t.id });
      }
      return { id: t.id, number };
    }

    /** End-of-day return: everything left comes back; any difference becomes a discrepancy. */
    async function returnVehicle(team: Team, when: Date, opts: { short?: string; damaged?: string } = {}) {
      const onBoard = await tx
        .select({ productId: schema.vehicleStock.productId, onHand: schema.vehicleStock.onHand })
        .from(schema.vehicleStock)
        .where(and(eq(schema.vehicleStock.vehicleId, team.vehicleId), gt(schema.vehicleStock.onHand, 0)));
      if (!onBoard.length) return null;
      const number = await nextDocumentNumber(tx, "return");
      const declared = new Date(when.getTime() - 30 * 60 * 1000);
      const checker = pick(["indika", "kasun"]);
      const skuOf = (id: string) => productList.find((p) => p.id === id)!;
      const lines = onBoard.map((r) => {
        const p = skuOf(r.productId);
        const damaged = opts.damaged === p.sku && r.onHand >= 1 ? 1 : 0;
        const missing = opts.short === p.sku && r.onHand - damaged >= 1 ? 1 : 0;
        return { p, expected: r.onHand, good: roundQty(r.onHand - damaged - missing), damaged, diff: -missing };
      });
      const [ret] = await tx
        .insert(schema.vehicleReturns)
        .values({
          number, vehicleId: team.vehicleId, teamId: team.id, returnDate: dateIso(-daysAgoOf(when)), status: "posted",
          notes: opts.damaged ? "One item damaged on the road" : null,
          declaredById: people[team.leader].userId, declaredByName: people[team.leader].fullName, createdAt: declared,
          checkedById: people[checker].userId, checkedByName: people[checker].fullName, checkedAt: when,
          checkNote: opts.short ? "One item missing — recorded as a discrepancy" : null,
        })
        .returning({ id: schema.vehicleReturns.id });
      await tx.insert(schema.vehicleReturnItems).values(
        lines.map((l) => ({ returnId: ret.id, productId: l.p.id, expectedQuantity: l.expected, declaredQuantity: l.good, declaredDamaged: l.damaged, countedQuantity: l.good, countedDamaged: l.damaged })),
      );
      const ref = { type: "return", id: ret.id, number };
      const discrepancies: { id: string; number: string; productId: string; quantity: number }[] = [];
      for (const l of [...lines].sort((a, b) => a.p.id.localeCompare(b.p.id))) {
        if (l.diff !== 0) await postVehicleMovement(tx, { vehicleId: team.vehicleId, productId: l.p.id, type: "discrepancy", quantity: l.diff, reference: ref, actor: actor(checker) });
        if (l.good > 0) await postVehicleMovement(tx, { vehicleId: team.vehicleId, productId: l.p.id, type: "return", quantity: -l.good, reference: ref, actor: actor(checker) });
        if (l.damaged > 0) await postVehicleMovement(tx, { vehicleId: team.vehicleId, productId: l.p.id, type: "damaged_return", quantity: -l.damaged, reference: ref, note: "Damaged on the vehicle", actor: actor(checker) });
        if (l.good > 0) await postMovement(tx, { productId: l.p.id, type: "transfer_in", quantity: l.good, reference: ref, note: `Returned from ${team.reg}`, actor: actor(checker) });
        if (l.damaged > 0) await postMovement(tx, { productId: l.p.id, type: "transfer_in", quantity: 0, damagedQuantity: l.damaged, reference: ref, note: `Damaged, returned from ${team.reg}`, actor: actor(checker) });
        if (l.diff !== 0) {
          const unitCost = l.p.cost;
          const dscNumber = await nextDocumentNumber(tx, "discrepancy");
          const [dsc] = await tx
            .insert(schema.stockDiscrepancies)
            .values({ number: dscNumber, returnId: ret.id, vehicleId: team.vehicleId, teamId: team.id, productId: l.p.id, quantity: l.diff, unitCost, value: round2(l.diff * unitCost), reason: `Expected ${l.expected} ${l.p.unit}, counted ${roundQty(l.good + l.damaged)}`, responsibleEmployeeId: people[team.leader].employeeId, createdAt: when })
            .returning({ id: schema.stockDiscrepancies.id });
          discrepancies.push({ id: dsc.id, number: dscNumber, productId: l.p.id, quantity: l.diff });
        }
      }
      if (discrepancies.length) {
        await notify(tx, {
          type: "discrepancy.recorded",
          title: `${discrepancies.length} stock discrepanc${discrepancies.length === 1 ? "y" : "ies"} on ${team.reg}`,
          body: `${number} · checked by ${people[checker].fullName}`,
          href: "/returns/discrepancies",
          to: { permission: "returns.manage" },
          actor: actor(checker),
        });
      }
      await stamp(when);
      log(team.leader, "return.declare", declared, `Declared return ${number} from ${team.reg}`, { type: "return", id: ret.id });
      log(checker, "return.post", when, `Checked return ${number} from ${team.reg}: ${lines.length} products, ${discrepancies.length} discrepanc${discrepancies.length === 1 ? "y" : "ies"}`, { type: "return", id: ret.id });
      return discrepancies;
    }

    /** Cash the team collected today goes to the office. */
    async function handOver(collector: string, team: Team | null, when: Date, opts: { short?: number; confirm?: Date | null } = {}) {
      const unpaid = await tx
        .select({ id: schema.payments.id, amount: schema.payments.amount })
        .from(schema.payments)
        .where(and(eq(schema.payments.collectedById, people[collector].userId!), eq(schema.payments.needsHandover, true), isNull(schema.payments.handoverId), eq(schema.payments.status, "confirmed")));
      if (!unpaid.length) return null;
      const expected = round2(unpaid.reduce((s, p) => s + p.amount, 0));
      const counted = round2(expected - (opts.short ?? 0));
      const number = await nextDocumentNumber(tx, "handover");
      const confirmAt = opts.confirm === undefined ? new Date(when.getTime() + 20 * 60 * 1000) : opts.confirm;
      const [h] = await tx
        .insert(schema.cashHandovers)
        .values({
          number, collectorId: people[collector].userId!, collectorName: people[collector].fullName, teamId: team?.id ?? null,
          status: confirmAt ? "confirmed" : "pending", expectedAmount: expected, declaredAmount: counted,
          countedAmount: confirmAt ? counted : null, difference: confirmAt ? round2(counted - expected) : null,
          note: opts.short ? "Short — will be settled tomorrow" : null,
          confirmNote: confirmAt && opts.short ? `Short by ${formatMoney(opts.short)}; recovered from the collector` : null,
          createdAt: when,
          ...(confirmAt ? { confirmedById: people.nadeesha.userId, confirmedByName: people.nadeesha.fullName, confirmedAt: confirmAt } : {}),
        })
        .returning({ id: schema.cashHandovers.id });
      await tx.update(schema.payments).set({ handoverId: h.id }).where(inArray(schema.payments.id, unpaid.map((p) => p.id)));
      log(collector, "handover.create", when, `Handed over ${formatMoney(counted)} cash (${number})`, { type: "handover", id: h.id });
      if (confirmAt) log("nadeesha", "handover.confirm", confirmAt, `Received ${number} from ${people[collector].fullName}: counted ${formatMoney(counted)}${opts.short ? `, short ${formatMoney(opts.short)}` : ""}`, { type: "handover", id: h.id });
      return { id: h.id, number, expected };
    }

    async function receiveGoods(supplierKey: string, lines: { p: Product; qty: number; cost: number }[], when: Date, by = "indika") {
      const supplier = SUPPLIERS[supplierKey];
      const number = await nextDocumentNumber(tx, "grn");
      const total = round2(lines.reduce((s, l) => s + l.qty * l.cost, 0));
      const [r] = await tx
        .insert(schema.stockReceipts)
        .values({
          number, supplierName: supplier.name, supplierReference: `${supplier.ref}-${int(10000, 99999)}`, receivedOn: dateIso(-daysAgoOf(when)), status: "posted", totalCost: total,
          createdById: people[by].userId, createdByName: people[by].fullName, createdAt: new Date(when.getTime() - 45 * 60 * 1000),
          postedById: people.indika.userId, postedByName: people.indika.fullName, postedAt: when,
        })
        .returning({ id: schema.stockReceipts.id });
      await tx.insert(schema.stockReceiptItems).values(lines.map((l) => ({ receiptId: r.id, productId: l.p.id, quantity: l.qty, unitCost: l.cost, lineTotal: round2(l.qty * l.cost) })));
      for (const l of [...lines].sort((a, b) => a.p.id.localeCompare(b.p.id))) {
        await postMovement(tx, { productId: l.p.id, type: "receipt", quantity: l.qty, unitCost: l.cost, reference: { type: "receipt", id: r.id, number }, note: supplier.name, actor: actor("indika") });
      }
      await stamp(when);
      log("indika", "inventory.receipt_post", when, `Posted ${number} from ${supplier.name}: ${lines.length} products, ${formatMoney(total)}`, { type: "receipt", id: r.id });
    }

    async function recordDamage(sku: string, qty: number, reason: string, when: Date, by = "kasun") {
      const p = products[sku];
      if ((await whAvailable(p.id)) < qty) return;
      const number = await nextDocumentNumber(tx, "damage");
      const [dmg] = await tx
        .insert(schema.damagedStock)
        .values({ number, productId: p.id, quantity: qty, reason, createdById: people[by].userId, createdByName: people[by].fullName, createdAt: when })
        .returning({ id: schema.damagedStock.id });
      await postMovement(tx, { productId: p.id, type: "damage", quantity: -qty, damagedQuantity: qty, reference: { type: "damage", id: dmg.id, number }, note: reason, actor: actor(by) });
      await stamp(when);
      log(by, "inventory.damage_record", when, `Recorded ${qty} ${p.unit} of ${p.name} as damaged (${number}) — ${reason}`, { type: "damage", id: dmg.id });
    }

    async function adjustment(reason: "count_correction" | "expired" | "lost" | "found" | "other", lines: { sku: string; change: number; counted?: number }[], opts: { requested: Date; decided?: Date; approve?: boolean; notes: string; decisionNote?: string; by?: string; approver?: string }) {
      const number = await nextDocumentNumber(tx, "adjustment");
      const by = opts.by ?? "kasun";
      const approver = opts.approver ?? "indika";
      const status = opts.decided ? (opts.approve ? "posted" : "rejected") : "pending";
      const [adj] = await tx
        .insert(schema.stockAdjustments)
        .values({
          number, reason, notes: opts.notes, status, createdById: people[by].userId, createdByName: people[by].fullName, createdAt: opts.requested,
          ...(opts.decided ? { decidedById: people[approver].userId, decidedByName: people[approver].fullName, decidedAt: opts.decided, decisionNote: opts.decisionNote ?? null } : {}),
        })
        .returning({ id: schema.stockAdjustments.id });
      const items = [];
      for (const l of lines) {
        const onHand = await whOnHand(products[l.sku].id);
        items.push({ adjustmentId: adj.id, productId: products[l.sku].id, quantityChange: l.change, systemQuantity: onHand, countedQuantity: l.counted ?? null });
      }
      await tx.insert(schema.stockAdjustmentItems).values(items);
      log(by, "inventory.adjustment_request", opts.requested, `Requested adjustment ${number} (${reason.replace("_", " ")})`, { type: "adjustment", id: adj.id });
      if (status === "posted") {
        for (const l of [...lines].sort((a, b) => products[a.sku].id.localeCompare(products[b.sku].id))) {
          await postMovement(tx, { productId: products[l.sku].id, type: "adjustment", quantity: l.change, reference: { type: "adjustment", id: adj.id, number }, note: opts.notes, actor: actor(approver) });
        }
        await stamp(opts.decided!);
        log(approver, "inventory.adjustment_approve", opts.decided!, `Approved adjustment ${number}`, { type: "adjustment", id: adj.id });
      } else if (status === "rejected") {
        log(approver, "inventory.adjustment_reject", opts.decided!, `Rejected adjustment ${number} — ${opts.decisionNote ?? ""}`, { type: "adjustment", id: adj.id });
      }
      return { id: adj.id, number };
    }

    /* ================================================================== */
    /* History: ~8 weeks of trading                                        */
    /* ================================================================== */

    // Opening stock, received before the first trading day.
    {
      const bySupplier = new Map<string, Product[]>();
      for (const p of productList) bySupplier.set(p.supplier, [...(bySupplier.get(p.supplier) ?? []), p]);
      let i = 0;
      for (const [supplier, list] of bySupplier) {
        await receiveGoods(supplier, list.map((p) => ({ p, qty: p.level, cost: priceOn(p.sku, HISTORY_FROM + 2).cost })), at(HISTORY_FROM + 2, 9 + Math.floor(i / 2), (i % 2) * 30 + 10));
        i++;
      }
    }

    /* ================================================================== */
    /* The last few days — hand-written, so every screen has something    */
    /* to act on today. Called by the daily loop at the right moment.      */
    /* ================================================================== */

    const order = (key: string, lines: Line[], opts: { daysAgo: number; deliveryIn: number; status: "draft" | "confirmed" | "cancelled"; orderDiscount?: number; notes?: string }) => {
      // Delivery a number of working days later (the shop is closed on Sundays).
      const day = opts.deliveryIn === 0 ? opts.daysAgo : workingDaysAfter(opts.daysAgo, opts.deliveryIn);
      return createOrder(key, lines, { created: at(opts.daysAgo, 9, 30), deliveryDate: dateIso(-day), status: opts.status, orderDiscount: opts.orderDiscount, notes: opts.notes, cancelAt: at(opts.daysAgo, 15) });
    };
    type Phase = "loadings" | "deliveries" | "sales" | "afternoon" | "orders";
    const story: { o1?: Order; d1?: Delivery; o2?: Order; d2?: Delivery; o3?: Order; d3?: Delivery } = {};

    async function scenario(d: number, phase: Phase) {
      // Thursday afternoon: a top-up from the suppliers before the last few days (chocolate and yoghurt stay short).
      if (d === 5 && phase === "afternoon") {
        const bySupplier = new Map<string, { p: Product; qty: number; cost: number }[]>();
        for (const p of productList) {
          if (p.sku === "RTZ-100" || p.sku === "HLY-080") continue;
          const qty = roundQty(p.level - (await whAvailable(p.id)));
          if (qty < (p.unit === "kg" ? 25 : p.packSize)) continue;
          const rounded = p.unit === "kg" ? Math.ceil(qty / 25) * 25 : Math.ceil(qty / p.packSize) * p.packSize;
          bySupplier.set(p.supplier, [...(bySupplier.get(p.supplier) ?? []), { p, qty: rounded, cost: p.cost }]);
        }
        let minute = 0;
        for (const [supplier, lines] of bySupplier) {
          await receiveGoods(supplier, lines, at(5, 16, minute), "kasun");
          minute += 5;
        }
      }

      // Friday: Ruwan's order, delivered on Saturday and paid in cash.
      if (d === 4 && phase === "orders") {
        story.o1 = await order("ruwan", [{ sku: "MILO-400", qty: 6 }, { sku: "MLP-200", qty: 24 }, { sku: "SUN-110", qty: 36 }], { daysAgo: 4, deliveryIn: 1, status: "confirmed" });
        story.d1 = await assign(story.o1, teamA, at(4, 14));
      }
      if (d === 3 && phase === "deliveries" && story.o1 && story.d1) {
        const v1 = await deliver(story.o1, story.d1, { by: "kamal", when: at(3, 11, 20), receiver: "Ruwan" });
        await pay(customers.ruwan, "cash", v1, [{ doc: { kind: "order", id: story.o1.id, number: story.o1.number, customer: "ruwan", due: v1, day: 3 }, amount: v1 }], { when: at(3, 11, 22), by: "kamal", source: "delivery", team: teamA, notes: `Collected on delivery ${story.d1.number}` });
      }
      if (d === 3 && phase === "afternoon") await recordDamage("COKE-1500", 2, "Bottles cracked while unloading", at(3, 15), "indika");

      // Saturday: two orders for Monday (one partly delivered and paid by cheque, one on credit) and a cancellation.
      if (d === 3 && phase === "orders") {
        story.o2 = await order("kumari", [{ sku: "RICE-SMB", qty: 25 }, { sku: "DHAL-MYS", qty: 10 }, { sku: "MDC-250", qty: 6 }], { daysAgo: 3, deliveryIn: 1, status: "confirmed" });
        story.d2 = await assign(story.o2, teamA, at(3, 14));
        story.o3 = await order("lanka", [{ sku: "ANC-400", qty: 12 }, { sku: "LIP-200", qty: 20 }, { sku: "RICE-RED", qty: 100, price: 225 }, { sku: "MAL-490", qty: 18 }], { daysAgo: 3, deliveryIn: 1, status: "confirmed", orderDiscount: 500, notes: "Deliver before 10 am — back gate" });
        story.d3 = await assign(story.o3, teamA, at(3, 16));
        await order("rizwan", [{ sku: "COKE-1500", qty: 6 }], { daysAgo: 3, deliveryIn: 1, status: "cancelled" });
      }
      if (d === 1 && phase === "deliveries" && story.o2 && story.d2 && story.o3 && story.d3) {
        const v3 = await deliver(story.o3, story.d3, { by: "nimal", when: at(1, 9, 40), receiver: "Mahinda (owner)" });
        owe({ kind: "order", id: story.o3.id, number: story.o3.number, customer: "lanka", due: v3, day: 1 });
        const v2 = await deliver(story.o2, story.d2, { by: "kamal", when: at(1, 13, 5), receiver: "Kumari", short: { "MDC-250": 2 } });
        await pay(customers.kumari, "cheque", v2, [{ doc: { kind: "order", id: story.o2.id, number: story.o2.number, customer: "kumari", due: v2, day: 1 }, amount: v2 }], { when: at(1, 13, 7), by: "kamal", source: "delivery", team: teamA, notes: `Collected on delivery ${story.d2.number}` });
      }

      // Monday: today's runs for Malabe Route and Kottawa Route (assigned, not yet loaded).
      if (d === 1 && phase === "orders") {
        const runs: [string, Line[], Team, string?][] = [
          ["chathu", [{ sku: "MILO-400", qty: 4 }, { sku: "COKE-1500", qty: 12 }, { sku: "BCH-100", qty: 24 }], teamA],
          ["herath", [{ sku: "RICE-SMB", qty: 50 }, { sku: "SIG-120", qty: 12 }, { sku: "VIM-300", qty: 6 }], teamA],
          ["nuwan", [{ sku: "LIP-200", qty: 10 }, { sku: "MLP-200", qty: 36 }], teamA],
          ["silva_bros", [{ sku: "SUG-WHT", qty: 100 }, { sku: "PRM-1000", qty: 20 }, { sku: "FCO-1000", qty: 12 }], teamC, "Wholesale — unload at the side lane"],
          ["royal_bakers", [{ sku: "PRM-1000", qty: 30 }, { sku: "SUG-WHT", qty: 50 }], teamC],
        ];
        let minute = 0;
        for (const [key, lines, team, notes] of runs) {
          const o = await order(key, lines, { daysAgo: 1, deliveryIn: 1, status: "confirmed", notes });
          await assign(o, team, at(1, 16, minute));
          minute += 5;
        }
      }

      // Today.
      if (d === 0 && phase === "loadings") {
        await loadVehicle(teamB, [["MILO-400", 24], ["MLP-200", 36], ["ANC-400", 12], ["SUN-110", 72], ["COKE-1500", 24], ["RICE-SMB", 50]], at(0, 7, 15), { note: "Shop sales on the Battaramulla route" });
        await tx.update(schema.vehicles).set({ status: "on_trip" }).where(eq(schema.vehicles.id, van.id));
        // Kottawa Route asked for a loading — waiting for Inventory to approve.
        const pending = await loadVehicle(teamC, [["SUG-WHT", 50], ["PRM-1000", 20], ["FCO-1000", 12], ["LFB-100", 36], ["MDT-400", 12]], at(0, 7, 40), { status: "pending", note: "Shop sales on the Kottawa route" });
        await notify(tx, {
          type: "loading.requested",
          title: `Loading ${pending.number} waiting for approval`,
          body: `Kottawa Route · WP PH-2468 · 5 products · requested by ${people.lahiru.fullName}`,
          href: `/transfers/${pending.id}`,
          to: { permission: "transfers.approve" },
          actor: actor("lahiru"),
        });
        await stamp(at(0, 7, 40));
      }
      if (d === 0 && phase === "deliveries" && story.o3) {
        // Lanka Wholesale paid part of Monday's delivery by bank transfer this morning (verified).
        const due = openDocs.find((x) => x.id === story.o3!.id)!;
        const transfer = await pay(customers.lanka, "bank_transfer", 30000, [{ doc: due, amount: 30000 }], { when: at(0, 9, 5), by: "sunil", source: "office" });
        await tx.update(schema.payments).set({ status: "confirmed", verifiedById: people.nadeesha.userId, verifiedByName: people.nadeesha.fullName, verifiedAt: at(0, 9, 30), verificationNote: "Seen in the bank statement" }).where(eq(schema.payments.id, transfer.id));
        log("nadeesha", "payment.verify", at(0, 9, 30), `Verified ${transfer.number} — ${formatMoney(30000)} (${customers.lanka.label})`, { type: "payment", id: transfer.id });
        toVerify.splice(toVerify.findIndex((x) => x.paymentId === transfer.id), 1);
        // An adjustment waiting for approval.
        const adj = await adjustment("expired", [{ sku: "ANC-400", change: -3 }], { requested: at(0, 9, 15), notes: "Found 3 packs past expiry at the back of rack B", by: "indika" });
        await notify(tx, {
          type: "adjustment.pending",
          title: `Stock adjustment ${adj.number} waiting for approval`,
          body: `Expired · 1 product · requested by ${people.indika.fullName}`,
          href: `/inventory/adjustments/${adj.id}`,
          to: { permission: "inventory.approve" },
          actor: actor("indika"),
        });
        await stamp(at(0, 9, 15));
        // A bank transfer recorded at the office, waiting for verification.
        await pay(customers.ruwan, "bank_transfer", 5000, [], { when: at(0, 10, 15), by: "sunil", source: "office", notes: "Advance for next week's order" });
      }
      if (d === 0 && phase === "sales") {
        await sale(teamB, { seller: "chaminda", lines: [{ sku: "MILO-400", qty: 2 }, { sku: "MLP-200", qty: 3 }], method: "cash", cashGiven: 4000, when: at(0, 11, 5) });
        await sale(teamB, { seller: "chaminda", customer: "sameera", lines: [{ sku: "SUN-110", qty: 24 }, { sku: "ANC-400", qty: 4, price: 1260 }], method: "card", when: at(0, 11, 25) });
        await sale(teamB, { seller: "pradeep", customer: "kumar", lines: [{ sku: "RICE-SMB", qty: 25, price: 255 }, { sku: "COKE-1500", qty: 12 }], method: "credit", paid: 5000, when: at(0, 11, 50) });
        await sale(teamB, { seller: "chaminda", lines: [{ sku: "COKE-1500", qty: 2 }, { sku: "MLP-200", qty: 2 }], method: "cash", when: at(0, 12, 10) });
      }
      if (d === 0 && phase === "orders") {
        // Waiting for a team (one today, two tomorrow), and a draft.
        const waiting = [
          await order("sameera", [{ sku: "NES-050", qty: 12 }, { sku: "ANC-400", qty: 6 }, { sku: "SUN-110", qty: 72 }], { daysAgo: 0, deliveryIn: 0, status: "confirmed" }),
          await order("kumar", [{ sku: "RICE-SMB", qty: 100, price: 255 }, { sku: "RICE-RED", qty: 100, price: 225 }, { sku: "DHAL-MYS", qty: 25 }], { daysAgo: 0, deliveryIn: 1, status: "confirmed", notes: "Wholesale — call before arriving" }),
          await order("pathum", [{ sku: "LFB-100", qty: 24 }, { sku: "RIN-250", qty: 20 }, { sku: "MDK-250", qty: 6 }], { daysAgo: 0, deliveryIn: 1, status: "confirmed" }),
        ];
        for (const o of waiting) {
          await notify(tx, {
            type: "order.new",
            title: `New order ${o.number} — assign a team`,
            body: `${o.customer.label} · ${formatMoney(o.total)} · deliver ${formatDate(o.deliveryDate)}`,
            href: `/orders/${o.id}`,
            to: { permission: "delivery.manage" },
            actor: actor("sunil"),
          });
          await stamp(at(0, 9, 30));
        }
        await order("priyanka", [{ sku: "MILO-400", qty: 1 }, { sku: "HLY-080", qty: 6 }], { daysAgo: 0, deliveryIn: 2, status: "draft", notes: "Customer will call back to confirm" });
      }
    }

    const nextWorkingDay = (daysAgo: number) => workingDaysAfter(daysAgo, 1);
    type Scheduled = { order: Order; team: Team; from: "confirmed" | "failed"; delivery?: Delivery };
    const schedule = new Map<number, Scheduled[]>();
    const plan = (day: number, s: Scheduled) => schedule.set(day, [...(schedule.get(day) ?? []), s]);
    const openDsc: { id: string; number: string; productId: string; quantity: number; day: number; team: Team }[] = [];
    const deliveredOrders: { order: Order; value: number; day: number; paidCash: boolean }[] = [];
    const salesForRefund: { sale: Awaited<ReturnType<typeof sale>>; customer: string; day: number }[] = [];
    const loginUsers = ["sunil", "nadeesha", "indika", "kasun", "kamal", "pradeep", "lahiru", "nimal", "chaminda", "dilshan"];
    const lastLogin: Record<string, Date> = {};
    const onBoardOf = (team: Team, minimum = 0) =>
      tx
        .select({ productId: schema.vehicleStock.productId, onHand: schema.vehicleStock.onHand })
        .from(schema.vehicleStock)
        .where(and(eq(schema.vehicleStock.vehicleId, team.vehicleId), gt(schema.vehicleStock.onHand, minimum)));
    const productById = (id: string) => productList.find((p) => p.id === id)!;
    let voids = 0;
    let bounced = false;

    for (let d = HISTORY_FROM; d >= 0; d--) {
      const wd = weekday(d);
      if (wd === 0) continue; // closed on Sundays
      /** No new random orders from here on; the hand-written days take over. */
      const lastDay = d <= HISTORY_TO;
      const today = d === 0;

      /* 06:00–09:00 — sign-ins */
      for (const u of [...loginUsers, ...(chance(0.6) ? ["admin"] : [])]) {
        if (u !== "admin" && chance(0.06)) continue; // day off
        const when = at(d, fieldRoles.has(people[u].role ?? "") ? 6 : 8, int(5, 55));
        log(u, "auth.login", when, "Signed in");
        lastLogin[u] = when;
      }
      if (d % 17 === 3) log("chaminda", "auth.login_failed", at(d, 6, 2), 'Failed sign-in for "chaminda" (wrong password)');
      if (d === 23) {
        log("dilshan", "auth.login_failed", at(d, 6, 1), 'Failed sign-in for "dilshan" (wrong password)');
        log("dilshan", "auth.login_failed", at(d, 6, 2), 'Failed sign-in for "dilshan" (wrong password)');
      }

      /* 07:00 — discrepancies from earlier returns get resolved */
      for (const dsc of today ? [] : openDsc.filter((x) => x.day - d >= 3)) {
        const when = at(d, 7, int(0, 10));
        const resolution = pick(["write_off", "charge_employee", "found_later"] as const);
        if (resolution === "found_later") {
          await postMovement(tx, { productId: dsc.productId, type: "transfer_in", quantity: -dsc.quantity, reference: { type: "discrepancy", id: dsc.id, number: dsc.number }, note: "Found later: left in the warehouse loading bay", actor: actor("admin") });
          await stamp(when);
        }
        const note = { write_off: "Small loss on the road — written off", charge_employee: "Recovered from the team leader's commission", found_later: "Left in the warehouse loading bay" }[resolution];
        await tx.update(schema.stockDiscrepancies).set({ resolution, resolutionNote: note, resolvedById: admin.id, resolvedByName: admin.fullName, resolvedAt: when }).where(eq(schema.stockDiscrepancies.id, dsc.id));
        log("admin", "discrepancy.resolve", when, `Resolved ${dsc.number} on ${dsc.team.reg} — ${resolution.replace("_", " ")}`, { type: "discrepancy", id: dsc.id });
        openDsc.splice(openDsc.indexOf(dsc), 1);
      }

      /* 07:15 — morning loadings */
      if (today) await scenario(d, "loadings");
      else for (const team of teams) {
        const lines: [string, number][] = [];
        for (const p of sampleWeighted(productList, int(6, 9), (x) => x.weight)) {
          const want = p.unit === "kg" ? pick([25, 50]) : Math.min(p.packSize, pick([6, 12, 12, 24]));
          const qty = Math.min(want, Math.floor((await whAvailable(p.id)) * 0.4));
          if (qty >= (p.unit === "kg" ? 5 : 2)) lines.push([p.sku, qty]);
        }
        if (lines.length) await loadVehicle(team, lines, at(d, 7, 15 + teams.indexOf(team) * 10), { decidedBy: pick(["indika", "kasun"]) });
      }

      /* 08:00 — price changes */
      for (const [sku, [changeDay, oldCost, oldPrice, , reason]] of Object.entries(PRICE_CHANGES)) {
        if (changeDay !== d) continue;
        const p = products[sku];
        await tx.insert(schema.productPriceHistory).values({ productId: p.id, costPrice: p.cost, sellingPrice: p.price, minSellingPrice: p.min, reason, changedById: admin.id, changedByName: admin.fullName, createdAt: at(d, 8) });
        log("admin", "product.price_change", at(d, 8), `${p.name}: price ${formatMoney(oldPrice)} → ${formatMoney(p.price)}, cost ${formatMoney(oldCost)} → ${formatMoney(p.cost)}`, { type: "product", id: p.id });
      }

      /* 09:00 — cheques and transfers due for checking today */
      for (const ch of toVerify.filter((x) => x.verifyOn === d)) {
        const when = at(d, 9, int(10, 50));
        if (ch.paymentId.startsWith("settle:")) {
          // The customer whose cheque bounced pays cash at the office.
          const docs = ch.docs.filter(({ doc }) => doc.due > 0.005).map(({ doc }) => ({ doc, amount: doc.due }));
          if (docs.length) await pay(customers[ch.customer], "cash", round2(docs.reduce((s, x) => s + x.amount, 0)), docs, { when: at(d, 11, 15), by: "nadeesha", source: "office", notes: `Settles the returned cheque ${ch.number}` });
        } else if (ch.bounce) {
          await tx.update(schema.payments).set({ status: "rejected", verifiedById: people.nadeesha.userId, verifiedByName: people.nadeesha.fullName, verifiedAt: when, verificationNote: "Cheque returned unpaid — insufficient funds" }).where(eq(schema.payments.id, ch.paymentId));
          for (const { doc, amount } of ch.docs) {
            doc.due = round2(doc.due + amount);
            if (!openDocs.includes(doc)) openDocs.push(doc);
          }
          await notify(tx, { type: "payment.rejected", title: `${ch.number} rejected — ${formatMoney(ch.amount)} cheque`, body: `${customers[ch.customer].label} · cheque returned unpaid`, href: `/payments/${ch.paymentId}`, to: { permission: "payments.manage" }, actor: actor("nadeesha") });
          await stamp(when);
          log("nadeesha", "payment.reject", when, `Rejected ${ch.number} — cheque returned unpaid (${customers[ch.customer].label})`, { type: "payment", id: ch.paymentId });
          const settleDay = workingDaysAfter(d, 3);
          if (settleDay >= HISTORY_TO) toVerify.push({ ...ch, paymentId: `settle:${ch.paymentId}`, verifyOn: settleDay, bounce: false });
        } else {
          await tx.update(schema.payments).set({ status: "confirmed", verifiedById: people.nadeesha.userId, verifiedByName: people.nadeesha.fullName, verifiedAt: when, verificationNote: pick(["Seen in the bank statement", "Cleared", "Cheque cleared", "Confirmed with the bank"]) }).where(eq(schema.payments.id, ch.paymentId));
          log("nadeesha", "payment.verify", when, `Verified ${ch.number} — ${formatMoney(ch.amount)} (${customers[ch.customer].label})`, { type: "payment", id: ch.paymentId });
        }
      }

      /* 09:00–13:00 — deliveries planned for today */
      let slot = 0;
      for (const s of schedule.get(d) ?? []) {
        const when = at(d, 9, slot * 20 + int(0, 12));
        slot++;
        const { order, team } = s;
        const delivery = s.delivery!;
        const c = order.customer;
        if (!lastDay && chance(0.06)) {
          const reason = pick(["customer_unavailable", "shop_closed", "shop_closed", "no_payment", "out_of_time", "wrong_address"]);
          await failDelivery(order, delivery, { by: team.leader, when, reason, note: reason === "shop_closed" ? "Shop closed for a family function" : undefined });
          const retry = nextWorkingDay(d);
          if (retry >= HISTORY_TO) {
            const again = await assign(order, team, at(d, 16, 40), "failed", dateIso(-retry));
            plan(retry, { order, team, from: "failed", delivery: again });
          }
          continue;
        }
        const short: Record<string, number> = {};
        if (chance(0.1)) {
          const line = pick(order.items);
          short[line.sku] = roundQty(Math.max(1, Math.floor(line.quantity * pick([0.25, 0.5]))));
        }
        const receiver = c.name.split(" ")[0];
        const value = await deliver(order, delivery, { by: team.leader, when, receiver, short });
        if (value <= 0) continue;
        const doc: OpenDoc = { kind: "order", id: order.id, number: order.number, customer: c.key, due: value, day: d };
        owe(doc);
        const collectAt = new Date(when.getTime() + 2 * 60 * 1000);
        if (c.pay === "cash" || (c.pay === "mixed" && chance(0.6))) {
          const amount = c.pay === "mixed" && chance(0.4) ? Math.min(value, round2(Math.round(value / 2 / 100) * 100)) : value;
          if (amount > 0) await pay(c, "cash", amount, [{ doc, amount }], { when: collectAt, by: team.leader, source: "delivery", team, notes: `Collected on delivery ${delivery.number}` });
          deliveredOrders.push({ order, value, day: d, paidCash: amount === value });
        } else if (c.pay === "cheque") {
          const bounce: boolean = !bounced && d <= 40 && !lastDay;
          bounced ||= bounce;
          await pay(c, "cheque", value, [{ doc, amount: value }], { when: collectAt, by: team.leader, source: "delivery", team, notes: `Collected on delivery ${delivery.number}`, bounce });
        }
        // Credit customers pay later by bank transfer.
      }
      await scenario(d, "deliveries");

      /* 10:00–16:30 — van sales */
      if (today) await scenario(d, "sales");
      else for (const team of teams) {
        const saleCount = int(3, 6);
        for (let n = 0; n < saleCount; n++) {
          const onBoard = await onBoardOf(team);
          if (!onBoard.length) break;
          const when = at(d, 10, Math.floor((n * 360) / saleCount) + int(0, 25));
          const local = customerList.filter((c) => team.areas.includes(c.area) && c.since > d && c.type === "retail");
          const c = chance(0.45) || !local.length ? null : pick(local);
          const lines: Line[] = [];
          for (const row of sampleWeighted(onBoard, int(1, 3), (r) => productById(r.productId).weight)) {
            const p = productById(row.productId);
            const qty = p.unit === "kg" ? Math.min(row.onHand, pick([5, 10, 10, 25])) : Math.min(row.onHand, pick([1, 2, 3, 6, 12]));
            if (qty <= 0) continue;
            const { price, min } = priceOn(p.sku, d);
            const discount = min != null && chance(0.18) ? round2(Math.min(qty * price * pick([0.02, 0.03, 0.05]), qty * (price - min))) : 0;
            lines.push({ sku: p.sku, qty, price, discount });
          }
          if (!lines.length) continue;
          const seller = chance(0.65) ? team.rep : team.leader;
          const method: "cash" | "card" | "credit" = !c ? (chance(0.85) ? "cash" : "card") : c.creditLimit > 0 && chance(0.3) ? "credit" : chance(0.85) ? "cash" : "card";
          const created = await sale(team, { seller, customer: c?.key, lines, method, paid: method === "credit" ? (chance(0.5) ? 0 : 1000) : undefined, when, daysAgo: d });
          // Now and then a sale is keyed wrongly and voided straight away (the team leader approves).
          if (voids < 3 && d % 19 === 7 && n === 0 && created.paymentId && method === "cash") {
            voids++;
            const vWhen = new Date(when.getTime() + 4 * 60 * 1000);
            await tx.update(schema.payments).set({ status: "voided", verificationNote: `Sale ${created.number} voided` }).where(eq(schema.payments.id, created.paymentId));
            for (const i of [...created.items].sort((a, b) => a.p.id.localeCompare(b.p.id))) {
              await postVehicleMovement(tx, { vehicleId: team.vehicleId, productId: i.p.id, type: "sale_void", quantity: i.quantity, reference: { type: "sale", id: created.id, number: created.number }, note: "Voided: wrong items keyed in", actor: actor(seller) });
            }
            await tx.update(schema.sales).set({ status: "voided", voidedAt: vWhen, voidedById: people[seller].userId, voidedByName: people[seller].fullName, voidReason: "Wrong items keyed in — customer bought something else", voidApprovedById: people[team.leader].userId, voidApprovedByName: people[team.leader].fullName }).where(eq(schema.sales.id, created.id));
            await stamp(vWhen);
            log(seller, "sale.void", vWhen, `Voided ${created.number} — wrong items keyed in (approved by ${people[team.leader].fullName})`, { type: "sale", id: created.id });
            const open = openDocs.findIndex((x) => x.id === created.id);
            if (open >= 0) openDocs.splice(open, 1);
          } else if (c && created.paid >= created.total) {
            salesForRefund.push({ sale: created, customer: c.key, day: d });
          }
        }
        // Now and then a bigger discount, approved by the team leader.
        if (d % 11 === 4) {
          const rows = (await onBoardOf(team, 5)).filter((r) => productById(r.productId).min != null);
          if (rows.length) {
            const p = productById(rows[0].productId);
            const qty = Math.min(rows[0].onHand, p.unit === "kg" ? 25 : 12);
            const { price, min } = priceOn(p.sku, d);
            const discount = round2(Math.min(qty * price * 0.07, qty * (price - (min ?? price))));
            const regular = customerList.find((x) => team.areas.includes(x.area) && x.since > d && x.type === "retail") ?? null;
            if (discount > 0) await sale(team, { seller: team.rep, customer: regular?.key, lines: [{ sku: p.sku, qty, price, discount }], method: "cash", when: at(d, 16, 25), daysAgo: d, approver: team.leader });
          }
        }
      }

      /* 14:00–17:00 — damage, adjustments, refunds, supplier deliveries */
      await scenario(d, "afternoon");
      if (d % 9 === 2) await recordDamage(pick(["COKE-1500", "SPR-1500", "EGB-1500", "MLP-200", "HLY-080", "PRM-1000"]), int(1, 3), pick(["Bottles cracked while unloading", "Packs torn in the store", "Expired before sale", "Crushed under a pallet"]), at(d, 14, 20));
      if (d === 38) {
        const candidate = deliveredOrders.find((x) => x.paidCash && x.day > d);
        if (candidate) {
          const item = candidate.order.items[0];
          const qty = Math.min(2, item.quantity);
          const value = round2((item.lineTotal / item.quantity) * qty);
          const number = await nextDocumentNumber(tx, "refund");
          const when = at(d, 14, 30);
          const [r] = await tx.insert(schema.refunds).values({ number, customerId: candidate.order.customer.id, orderId: candidate.order.id, returnedValue: value, refundAmount: value, refundMethod: "cash", reason: "Damaged in delivery — customer returned them", createdById: admin.id, createdByName: admin.fullName, createdAt: when }).returning({ id: schema.refunds.id });
          await tx.insert(schema.refundItems).values({ refundId: r.id, productId: item.productId, productName: item.productName, unit: item.unit, quantity: qty, value, damaged: true });
          await postMovement(tx, { productId: item.productId, type: "customer_return", quantity: 0, damagedQuantity: qty, reference: { type: "refund", id: r.id, number }, note: `${candidate.order.number} — ${candidate.order.customer.label} (damaged)`, actor: actor("admin") });
          await stamp(when);
          log("admin", "refund.create", when, `${number} on ${candidate.order.number}: 1 product returned worth ${formatMoney(value)}, ${formatMoney(value)} paid back (cash)`, { type: "refund", id: r.id });
        }
      }
      if (d === 22) {
        const s = salesForRefund.find((x) => x.day > d);
        if (s) {
          const item = s.sale.items[0];
          const value = round2(item.lineTotal / item.quantity);
          const number = await nextDocumentNumber(tx, "refund");
          const when = at(d, 15, 5);
          const [r] = await tx.insert(schema.refunds).values({ number, customerId: customers[s.customer].id, saleId: s.sale.id, returnedValue: value, refundAmount: value, refundMethod: "cash", reason: "Wrong flavour — returned unopened", createdById: admin.id, createdByName: admin.fullName, createdAt: when }).returning({ id: schema.refunds.id });
          await tx.insert(schema.refundItems).values({ refundId: r.id, productId: item.p.id, productName: item.p.name, unit: item.p.unit, quantity: 1, value, damaged: false });
          await postMovement(tx, { productId: item.p.id, type: "customer_return", quantity: 1, reference: { type: "refund", id: r.id, number }, note: `${s.sale.number} — ${customers[s.customer].label}`, actor: actor("admin") });
          await stamp(when);
          log("admin", "refund.create", when, `${number} on ${s.sale.number}: 1 product returned worth ${formatMoney(value)}, ${formatMoney(value)} paid back (cash)`, { type: "refund", id: r.id });
        }
      }
      // Saturday afternoon: suppliers top the warehouse up (a couple of lines are left to run down).
      if (wd === 6) {
        const bySupplier = new Map<string, { p: Product; qty: number; cost: number }[]>();
        for (const p of productList) {
          if (p.sku === "RTZ-100" && d < 30) continue; // the chocolate supplier stopped deliveries
          if (p.sku === "HLY-080" && d < 14) continue;
          const qty = roundQty(p.level - (await whOnHand(p.id)));
          if (qty < (p.unit === "kg" ? 25 : p.packSize)) continue;
          const rounded = p.unit === "kg" ? Math.ceil(qty / 25) * 25 : Math.ceil(qty / p.packSize) * p.packSize;
          bySupplier.set(p.supplier, [...(bySupplier.get(p.supplier) ?? []), { p, qty: rounded, cost: priceOn(p.sku, d).cost }]);
        }
        let minute = 0;
        for (const [supplier, lines] of bySupplier) {
          await receiveGoods(supplier, lines, at(d, 15, 10 + minute), pick(["indika", "kasun"]));
          minute += 7;
        }
      }

      // 16:45–17:10 — stock adjustments decided (after the supplier deliveries above).
      if (d === 46) await adjustment("count_correction", [{ sku: "SUN-110", change: -4 }, { sku: "RIN-250", change: 2 }], { requested: at(d, 15), decided: at(d, 17), approve: true, notes: "Monthly stock take — rack A", decisionNote: "Recounted together — OK" });
      if (d === 31) await adjustment("found", [{ sku: "DHAL-MYS", change: 10 }], { requested: at(d, 15), decided: at(d, 16, 50), approve: true, notes: "One 10 kg bag found behind the rice stack" });
      if (d === 18) await adjustment("lost", [{ sku: "MILO-400", change: -6 }], { requested: at(d, 15), decided: at(d, 16, 45), approve: false, notes: "Six tins can't be found", decisionNote: "Check the Malabe van return first — likely loaded by mistake" });
      if (d === 9) {
        const expired = Math.min(6, await whAvailable(products["HLY-080"].id));
        if (expired >= 1) await adjustment("expired", [{ sku: "HLY-080", change: -expired }], { requested: at(d, 14), decided: at(d, 17, 10), approve: true, notes: "Yoghurt past its date", by: "indika", approver: "admin" });
      }
      /* 17:30 — returns; 18:00 — cash hand-overs (today isn't over yet) */
      if (!today) for (const team of teams) {
        const skus = (await onBoardOf(team, 1)).map((r) => productById(r.productId).sku);
        // The last two days each leave one shortage open for the office to resolve.
        const forced = (d === 3 && team.key === "C") || (d === 1 && team.key === "A");
        const short = skus.length && (forced || chance(0.07)) ? pick(skus) : undefined;
        const damagedOptions = skus.filter((s) => s !== short);
        const damaged = damagedOptions.length && chance(0.05) ? pick(damagedOptions) : undefined;
        const dsc = await returnVehicle(team, at(d, 17, 30 + teams.indexOf(team) * 8), { short, damaged });
        for (const x of dsc ?? []) openDsc.push({ ...x, day: d, team });
      }
      if (!today) for (const team of teams) {
        for (const collector of [team.leader, team.rep]) {
          await handOver(collector, team, at(d, 18, 5 + teams.indexOf(team) * 5), { short: chance(0.05) ? pick([50, 100, 150, 200]) : 0 });
        }
      }

      /* Friday — credit customers pay by bank transfer; others settle old balances at the office */
      if (wd === 5) {
        for (const c of customerList) {
          const due = openDocs.filter((doc) => doc.customer === c.key && doc.day - d >= (c.slow ? 21 : c.pay === "credit" ? 4 : 6)).sort((a, b) => b.day - a.day);
          if (!due.length) continue;
          const docs = (c.slow ? due.slice(0, 1) : due).map((doc) => ({ doc, amount: doc.due }));
          const amount = round2(docs.reduce((s, x) => s + x.amount, 0));
          if (c.pay === "credit") await pay(c, "bank_transfer", amount, docs, { when: at(d, 11, int(0, 45)), by: pick(["sunil", "nadeesha"]), source: "office", notes: "Weekly settlement" });
          else if (chance(0.75)) await pay(c, "cash", amount, docs, { when: at(d, 12, int(0, 45)), by: "nadeesha", source: "office", notes: "Paid the old balance at the office" });
        }
      }

      /* 09:00–15:30 — orders taken today for the next working day (assigned at 16:30) */
      if (!lastDay) {
        const deliveryDay = nextWorkingDay(d);
        const orderCount = int(4, 7);
        let minute = 0;
        for (let n = 0; n < orderCount; n++) {
          const eligible = customerList.filter((c) => c.since > d && c.key !== "priyanka");
          const c = weighted(eligible, (x) => (x.type === "wholesale" ? 2.2 : 1));
          const lines: Line[] = [];
          for (const p of sampleWeighted(productList, c.type === "wholesale" ? int(3, 6) : int(2, 4), (x) => x.weight)) {
            let qty = p.unit === "kg" ? (c.type === "wholesale" ? pick([50, 75, 100, 150]) : pick([10, 15, 25, 50])) : c.type === "wholesale" ? p.packSize * int(1, 2) : Math.min(p.packSize, pick([3, 6, 12, 24]));
            qty = Math.min(qty, Math.floor((await whAvailable(p.id)) * 0.6));
            if (qty >= (p.unit === "kg" ? 5 : 1)) lines.push({ sku: p.sku, qty });
          }
          if (!lines.length) continue;
          minute += int(20, 60);
          const created = at(d, 9, minute);
          const cancel = chance(0.04);
          const order = await createOrder(c.key, lines, {
            created,
            deliveryDate: dateIso(-deliveryDay),
            status: cancel ? "cancelled" : "confirmed",
            taker: chance(0.7) ? "sunil" : "nadeesha",
            orderDiscount: c.type === "wholesale" && chance(0.4) ? 500 : 0,
            notes: chance(0.15) ? pick(["Deliver before noon", "Call before arriving", "Back entrance", "Leave with the cashier"]) : undefined,
            cancelReason: pick(["Customer changed their mind", "Duplicate order — taken twice", "Shop closing for renovation"]),
            daysAgo: d,
          });
          if (cancel) continue;
          const team = teamFor(c.area);
          const delivery = await assign(order, team, at(d, 16, 30 + n));
          plan(deliveryDay, { order, team, from: "confirmed", delivery });
        }
      }
      await scenario(d, "orders");
      await flushAudit();
    }

    /* ---------------- tidy up ---------------- */
    log("admin", "system.seed", new Date(now), "Loaded demo data (seed script)");
    await flushAudit();
    for (const [u, when] of Object.entries(lastLogin)) if (people[u].userId) await tx.update(schema.users).set({ lastLoginAt: when }).where(eq(schema.users.id, people[u].userId!));
    // Anything older than a day and a half has been read by everyone it was meant for.
    await tx.execute(sql`insert into notification_reads (notification_id, user_id, read_at)
      select n.id, u.id, n.created_at + interval '3 hours' from notifications n cross join users u
      where n.created_at < now() - interval '36 hours' on conflict do nothing`);
    // "Last movement" columns follow the back-dated ledgers.
    await tx.execute(sql`update warehouse_stock ws set last_movement_at = (select max(m.created_at) from stock_movements m where m.product_id = ws.product_id)`);
    await tx.execute(sql`update vehicle_stock vs set last_movement_at = (select max(m.created_at) from vehicle_stock_movements m where m.vehicle_id = vs.vehicle_id and m.product_id = vs.product_id)`);
    await tx.update(schema.vehicles).set({ updatedAt: at(0, 7) });

    // Row counts for the summary (the table names are fixed here, so inlining them is safe).
    const counts = async (table: string) => Number((await tx.execute<{ n: string }>(sql.raw(`select count(*)::text as n from ${table}`))).rows[0].n);
    return {
      products: productList.length + 1,
      categories: Object.keys(categories).length + 1,
      customers: customerList.length + 1,
      orders: await counts("orders"),
      deliveries: await counts("deliveries"),
      sales: invoiceCount,
      payments: await counts("payments"),
      handovers: await counts("cash_handovers"),
      loadings: await counts("stock_transfers"),
      returns: await counts("vehicle_returns"),
      receipts: await counts("stock_receipts"),
      movements: await counts("stock_movements"),
      audit: await counts("audit_logs"),
      notifications: await counts("notifications"),
    };
  });

  console.log(`\nDone in ${Math.round((Date.now() - startedAt) / 1000)} s:`);
  console.log(`  ${summary.products} products in ${summary.categories} categories, ${summary.customers} customers, 3 teams, 4 vehicles`);
  console.log(`  ${summary.orders} orders, ${summary.deliveries} deliveries, ${summary.sales} POS sales, ${summary.payments} payments, ${summary.handovers} cash hand-overs`);
  console.log(`  ${summary.loadings} loadings, ${summary.returns} vehicle returns, ${summary.receipts} goods received notes, ${summary.movements} stock movements`);
  console.log(`  ${summary.notifications} notifications, ${summary.audit} audit log entries`);
  console.log(`\nDemo logins (password ${DEMO_PASSWORD}${remote ? " — must be changed at first sign-in" : ""}):`);
  for (const [username, role] of [
    ["sunil", "Office (call center)"],
    ["nadeesha", "Office (accounts)"],
    ["indika", "Inventory manager"],
    ["kasun", "Inventory (store keeper)"],
    ["kamal", "Team leader — Malabe Route"],
    ["pradeep", "Team leader — Battaramulla Route"],
    ["lahiru", "Team leader — Kottawa Route"],
    ["nimal", "Sales rep — Malabe Route"],
    ["chaminda", "Sales rep — Battaramulla Route"],
    ["dilshan", "Sales rep — Kottawa Route"],
  ]) {
    console.log(`  ${username.padEnd(10)} ${role}`);
  }
  console.log("  admin      Admin (existing account, password unchanged)");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Seeding failed — nothing was saved.");
    console.error(error);
    process.exit(1);
  });
