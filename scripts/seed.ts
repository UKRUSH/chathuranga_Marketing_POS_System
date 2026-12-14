/**
 * Demo data for Chathuranga ERP — a realistic small distributor, ready to click through.
 *
 *   npm run db:seed              → the LOCAL database (.data/pglite, or PGLITE_DATA_DIR)
 *   npm run db:seed -- --remote  → the database in DATABASE_URL (e.g. Neon). Run db:migrate first.
 *
 * It only runs on an empty database (no products yet) and does everything in one transaction,
 * so it either seeds everything or nothing. Stock, reservations, vehicle stock and payments go
 * through the same functions the app uses, so ledgers, balances and numbers are consistent.
 *
 * Every demo login uses the password printed at the end. Locally they can sign in straight away;
 * on a remote database they must change it at first sign-in.
 * Stop `npm run dev` first if it uses the same local database (PGlite allows one process).
 */
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { count, eq, inArray, sql } from "drizzle-orm";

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
const round2 = (n: number) => Math.round(n * 100) / 100;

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
    .select({ id: schema.users.id, fullName: schema.employees.fullName })
    .from(schema.users)
    .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))
    .where(eq(schema.users.role, "admin"))
    .limit(1);
  if (!admin) throw new Error("No admin account found.");

  const now = Date.now();
  const dateIso = (daysFromToday: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date(now + daysFromToday * DAY));
  /** A Colombo clock time `daysAgo` days back. Times later than now are pulled back to just before now (order kept). */
  const at = (daysAgo: number, hour = 10, minute = 0) => {
    const minutes = hour * 60 + minute;
    const t = new Date(`${dateIso(-daysAgo)}T00:00:00+05:30`).getTime() + minutes * 60_000;
    return new Date(t <= now ? t : now - (24 * 60 - minutes) * 1000);
  };
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  const summary = await db.transaction(async (tx: Tx) => {
    const seq = async (name: string) => Number((await tx.execute<{ n: string }>(sql.raw(`select nextval('${name}')::text as n`))).rows[0].n);

    /* ---------------- people ---------------- */
    type Person = { employeeId: string; userId: string | null; fullName: string; username?: string; role?: string };
    const people: Record<string, Person> = {};
    const staff: { key: string; fullName: string; designation: string; phone: string; role?: "office" | "inventory" | "team_leader" | "sales_rep"; username?: string }[] = [
      { key: "sunil", fullName: "Sunil Fernando", designation: "Call Center Agent", phone: "0773334444", role: "office", username: "sunil" },
      { key: "nadeesha", fullName: "Nadeesha Jayawardena", designation: "Office Staff", phone: "0774445555", role: "office", username: "nadeesha" },
      { key: "indika", fullName: "Indika Bandara", designation: "Inventory Manager", phone: "0779998888", role: "inventory", username: "indika" },
      { key: "kamal", fullName: "Kamal Perera", designation: "Team Leader", phone: "0771112222", role: "team_leader", username: "kamal" },
      { key: "pradeep", fullName: "Pradeep Kumara", designation: "Team Leader", phone: "0765554444", role: "team_leader", username: "pradeep" },
      { key: "nimal", fullName: "Nimal Silva", designation: "Sales Representative", phone: "0712345678", role: "sales_rep", username: "nimal" },
      { key: "chaminda", fullName: "Chaminda Rathnayake", designation: "Sales Representative", phone: "0718765432", role: "sales_rep", username: "chaminda" },
      { key: "saman", fullName: "Saman Kumara", designation: "Driver", phone: "0751231234" },
      { key: "ajith", fullName: "Ajith Silva", designation: "Helper", phone: "0754564567" },
    ];
    for (const s of staff) {
      const [employee] = await tx
        .insert(schema.employees)
        .values({ code: await nextEmployeeCode(tx), fullName: s.fullName, phone: s.phone, designation: s.designation, joinedOn: dateIso(-400), createdById: admin.id })
        .returning({ id: schema.employees.id });
      let userId: string | null = null;
      if (s.role && s.username) {
        const [user] = await tx
          .insert(schema.users)
          .values({ employeeId: employee.id, username: s.username, passwordHash, role: s.role, mustChangePassword: remote })
          .returning({ id: schema.users.id });
        userId = user.id;
      }
      people[s.key] = { employeeId: employee.id, userId, fullName: s.fullName, username: s.username, role: s.role };
    }
    const actor = (key: string) => ({ id: people[key].userId!, fullName: people[key].fullName });

    /* ---------------- products ---------------- */
    const categoryNames = ["Beverages", "Dairy", "Biscuits & Snacks", "Rice & Grains", "Household", "Personal Care", "Spices"];
    const categories: Record<string, string> = {};
    for (const name of categoryNames) {
      const [c] = await tx.insert(schema.categories).values({ name }).returning({ id: schema.categories.id });
      categories[name] = c.id;
    }
    // name, sku, category, unit, pack, cost, price, lowest price, reorder level, opening stock
    const catalogue: [string, string, string, string, number, number, number, number | null, number, number][] = [
      ["Milo 400g Tin", "MILO-400", "Beverages", "pcs", 24, 1210, 1450, 1400, 10, 120],
      ["Nescafé Classic 50g", "NES-050", "Beverages", "pcs", 24, 640, 780, 750, 10, 40],
      ["Lipton Ceylonta Tea 200g", "LIP-200", "Beverages", "pack", 20, 455, 560, 530, 15, 80],
      ["Coca-Cola 1.5L", "COKE-1500", "Beverages", "bottle", 12, 330, 400, 380, 24, 96],
      ["Anchor Milk Powder 400g", "ANC-400", "Dairy", "pack", 24, 1080, 1290, 1250, 12, 60],
      ["Highland Yoghurt 80g", "HLY-080", "Dairy", "pcs", 48, 55, 70, null, 48, 8],
      ["Munchee Lemon Puff 200g", "MLP-200", "Biscuits & Snacks", "pack", 36, 215, 260, null, 20, 150],
      ["Maliban Cream Crackers 490g", "MAL-490", "Biscuits & Snacks", "pack", 18, 470, 560, 540, 12, 54],
      ["Ritzbury Chocolate 100g", "RTZ-100", "Biscuits & Snacks", "pcs", 48, 230, 290, 270, 24, 0],
      ["Samba Rice", "RICE-SMB", "Rice & Grains", "kg", 1, 220, 260, 250, 100, 500],
      ["Red Raw Rice", "RICE-RED", "Rice & Grains", "kg", 1, 190, 230, 220, 100, 300],
      ["Mysore Dhal", "DHAL-MYS", "Rice & Grains", "kg", 1, 300, 360, 345, 50, 150],
      ["Sunlight Soap 110g", "SUN-110", "Household", "pcs", 72, 78, 95, 90, 72, 360],
      ["Vim Dishwash Bar 300g", "VIM-300", "Household", "pcs", 36, 150, 185, 175, 36, 20],
      ["Signal Toothpaste 120g", "SIG-120", "Personal Care", "pcs", 48, 210, 255, 245, 24, 96],
      ["Baby Cheramy Soap 100g", "BCH-100", "Personal Care", "pcs", 72, 95, 120, 115, 48, 144],
      ["MD Chilli Powder 250g", "MDC-250", "Spices", "pack", 24, 330, 395, 380, 12, 40],
    ];
    type Product = { id: string; name: string; sku: string; unit: string; cost: number; price: number; min: number | null };
    const products: Record<string, Product> = {};
    for (const [name, sku, category, unit, packSize, cost, price, min, reorder] of catalogue) {
      const barcode = inStoreEan13(await seq("product_barcode_seq"));
      const [p] = await tx
        .insert(schema.products)
        .values({ name, sku, barcode, categoryId: categories[category], unit, packSize, costPrice: cost, sellingPrice: price, minSellingPrice: min, reorderLevel: reorder, createdById: admin.id })
        .returning({ id: schema.products.id });
      await tx.insert(schema.productPriceHistory).values({ productId: p.id, costPrice: cost, sellingPrice: price, minSellingPrice: min, reason: "Opening price", changedById: admin.id, changedByName: admin.fullName });
      products[sku] = { id: p.id, name, sku, unit, cost, price, min };
    }

    /* ---------------- stock received (GRNs) ---------------- */
    const grns: { supplier: string; ref: string; daysAgo: number; skus: string[] }[] = [
      { supplier: "Nestlé Lanka PLC", ref: "NL-INV-55120", daysAgo: 12, skus: ["MILO-400", "NES-050", "ANC-400", "HLY-080"] },
      { supplier: "Ceylon Biscuits Ltd", ref: "CBL-88213", daysAgo: 11, skus: ["MLP-200", "MAL-490", "LIP-200", "COKE-1500"] },
      { supplier: "Araliya Rice Mills", ref: "ARM-2290", daysAgo: 10, skus: ["RICE-SMB", "RICE-RED", "DHAL-MYS", "MDC-250"] },
      { supplier: "Unilever Sri Lanka", ref: "UL-77014", daysAgo: 9, skus: ["SUN-110", "VIM-300", "SIG-120", "BCH-100"] },
    ];
    for (const g of grns) {
      const number = await nextDocumentNumber(tx, "grn");
      const lines = g.skus.map((sku) => ({ p: products[sku], qty: catalogue.find((c) => c[1] === sku)![9] })).filter((l) => l.qty > 0);
      const total = round2(lines.reduce((s, l) => s + l.qty * l.p.cost, 0));
      const [r] = await tx
        .insert(schema.stockReceipts)
        .values({
          number,
          supplierName: g.supplier,
          supplierReference: g.ref,
          receivedOn: dateIso(-g.daysAgo),
          status: "posted",
          totalCost: total,
          createdById: people.indika.userId,
          createdByName: people.indika.fullName,
          createdAt: at(g.daysAgo, 9),
          postedById: people.indika.userId,
          postedByName: people.indika.fullName,
          postedAt: at(g.daysAgo, 11),
        })
        .returning({ id: schema.stockReceipts.id });
      await tx.insert(schema.stockReceiptItems).values(lines.map((l) => ({ receiptId: r.id, productId: l.p.id, quantity: l.qty, unitCost: l.p.cost, lineTotal: round2(l.qty * l.p.cost) })));
      for (const l of lines) {
        await postMovement(tx, { productId: l.p.id, type: "receipt", quantity: l.qty, unitCost: l.p.cost, reference: { type: "receipt", id: r.id, number }, note: g.supplier, actor: actor("indika") });
      }
    }

    // An adjustment waiting for approval and a damage record.
    {
      const number = await nextDocumentNumber(tx, "adjustment");
      const [adj] = await tx
        .insert(schema.stockAdjustments)
        .values({ number, reason: "expired", notes: "Found 3 tins past expiry at the back of rack B", status: "pending", createdById: people.indika.userId, createdByName: people.indika.fullName, createdAt: at(0, 9, 15) })
        .returning({ id: schema.stockAdjustments.id });
      await tx.insert(schema.stockAdjustmentItems).values({ adjustmentId: adj.id, productId: products["ANC-400"].id, quantityChange: -3, systemQuantity: 60 });
      await notify(tx, {
        type: "adjustment.pending",
        title: `Stock adjustment ${number} waiting for approval`,
        body: `Expired · 1 product · requested by ${people.indika.fullName}`,
        href: `/inventory/adjustments/${adj.id}`,
        to: { permission: "inventory.approve" },
        actor: actor("indika"),
      });
      const damage = await nextDocumentNumber(tx, "damage");
      const [dmg] = await tx
        .insert(schema.damagedStock)
        .values({ number: damage, productId: products["COKE-1500"].id, quantity: 2, reason: "Bottles cracked while unloading", createdById: people.indika.userId, createdByName: people.indika.fullName, createdAt: at(8, 15) })
        .returning({ id: schema.damagedStock.id });
      await postMovement(tx, { productId: products["COKE-1500"].id, type: "damage", quantity: -2, damagedQuantity: 2, reference: { type: "damage", id: dmg.id, number: damage }, note: "Bottles cracked while unloading", actor: actor("indika") });
    }

    /* ---------------- areas & customers ---------------- */
    const areaNames = ["Malabe", "Kaduwela", "Athurugiriya", "Battaramulla", "Kottawa"];
    const areas: Record<string, string> = {};
    for (const name of areaNames) {
      const [a] = await tx.insert(schema.areas).values({ name }).returning({ id: schema.areas.id });
      areas[name] = a.id;
    }
    type Cust = { id: string; name: string; label: string; phone: string; address: string; area: string };
    const customers: Record<string, Cust> = {};
    const customerRows: [string, string, string, string | null, string, string, "retail" | "wholesale", number][] = [
      ["ruwan", "0775551234", "Ruwan Jayasinghe", "Ruwan Stores", "12 Main Street, Malabe", "Malabe", "retail", 25000],
      ["kumari", "0712223333", "Kumari Perera", "Kumari Grocery", "45 Temple Road, Kaduwela", "Kaduwela", "retail", 15000],
      ["lanka", "0114567890", "Mahinda Gunasekara", "Lanka Wholesale Traders", "88 Kandy Road, Kaduwela", "Kaduwela", "wholesale", 150000],
      ["sameera", "0763456789", "Sameera Bandara", "Sameera Super", "7 Hospital Road, Battaramulla", "Battaramulla", "retail", 30000],
      ["rizwan", "0789876543", "Fathima Rizwan", "Rizwan Stores", "21 Pannipitiya Road, Kottawa", "Kottawa", "retail", 0],
      ["nuwan", "0701112233", "Nuwan Silva", "New Nuwan Mini Mart", "155 Athurugiriya Road, Athurugiriya", "Athurugiriya", "retail", 20000],
      ["kumar", "0752223344", "Dinesh Kumar", "Kumar Wholesale", "3 Pelawatta Road, Battaramulla", "Battaramulla", "wholesale", 100000],
      ["chathu", "0724445566", "Chathura Weerasinghe", "Chathu Grocery", "62 Pittugala Road, Malabe", "Malabe", "retail", 10000],
      ["priyanka", "0778889900", "Priyanka De Silva", null, "14/2 Station Road, Kottawa", "Kottawa", "retail", 0],
      ["herath", "0716667788", "Asanka Herath", "Herath Stores", "9 Thalahena Junction, Malabe", "Malabe", "retail", 15000],
    ];
    for (const [key, phone, name, business, address, area, type, creditLimit] of customerRows) {
      const code = `CUS-${String(await seq("customer_code_seq")).padStart(5, "0")}`;
      const [c] = await tx
        .insert(schema.customers)
        .values({ code, name, businessName: business, phone, address, areaId: areas[area], type, creditLimit, createdById: people.sunil.userId, createdAt: at(30 - Object.keys(customers).length, 11) })
        .returning({ id: schema.customers.id });
      customers[key] = { id: c.id, name, label: business ?? name, phone, address, area };
    }

    /* ---------------- vehicles & teams ---------------- */
    const [lorry] = await tx
      .insert(schema.vehicles)
      .values({ registrationNo: "WP CAB-1234", type: "lorry", makeModel: "Isuzu Elf 250", capacityKg: 2500, insuranceExpiry: dateIso(140), licenceExpiry: dateIso(210) })
      .returning({ id: schema.vehicles.id });
    const [van] = await tx
      .insert(schema.vehicles)
      .values({ registrationNo: "WP LK-5678", type: "van", makeModel: "Toyota Dyna", capacityKg: 1500, insuranceExpiry: dateIso(18), licenceExpiry: dateIso(95), notes: "Insurance renewal due this month" })
      .returning({ id: schema.vehicles.id });
    await tx.insert(schema.vehicles).values({ registrationNo: "WP BAA-4321", type: "motorcycle", makeModel: "Bajaj CT100", capacityKg: 120, status: "maintenance", insuranceExpiry: dateIso(60), licenceExpiry: dateIso(-5), notes: "Clutch repair — back next week" });

    const [teamA] = await tx.insert(schema.teams).values({ name: "Malabe Route", vehicleId: lorry.id }).returning({ id: schema.teams.id });
    const [teamB] = await tx.insert(schema.teams).values({ name: "Battaramulla Route", vehicleId: van.id }).returning({ id: schema.teams.id });
    await tx.insert(schema.teamMembers).values([
      { teamId: teamA.id, employeeId: people.kamal.employeeId, role: "leader" },
      { teamId: teamA.id, employeeId: people.nimal.employeeId, role: "sales_rep" },
      { teamId: teamA.id, employeeId: people.saman.employeeId, role: "driver" },
      { teamId: teamB.id, employeeId: people.pradeep.employeeId, role: "leader" },
      { teamId: teamB.id, employeeId: people.chaminda.employeeId, role: "sales_rep" },
      { teamId: teamB.id, employeeId: people.ajith.employeeId, role: "helper" },
    ]);
    await tx.insert(schema.teamAreas).values([
      { teamId: teamA.id, areaId: areas.Malabe },
      { teamId: teamA.id, areaId: areas.Kaduwela },
      { teamId: teamA.id, areaId: areas.Athurugiriya },
      { teamId: teamB.id, areaId: areas.Battaramulla },
      { teamId: teamB.id, areaId: areas.Kottawa },
    ]);

    /* ---------------- call-center orders ---------------- */
    type Line = { sku: string; qty: number; price?: number; discount?: number };
    const history = (orderId: string, from: string | null, to: string, by: string, when: Date, note?: string) =>
      tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: from as never, toStatus: to as never, note: note ?? null, byId: people[by].userId, byName: people[by].fullName, createdAt: when });

    async function order(key: string, lines: Line[], opts: { daysAgo: number; deliveryIn: number; status: "draft" | "confirmed" | "cancelled"; orderDiscount?: number; notes?: string }) {
      const c = customers[key];
      const items = lines.map((l) => {
        const p = products[l.sku];
        const unitPrice = l.price ?? p.price;
        const discount = l.discount ?? 0;
        return { p, quantity: l.qty, unitPrice, discount, lineTotal: round2(l.qty * unitPrice - discount) };
      });
      const subtotal = round2(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
      const lineDiscountTotal = round2(items.reduce((s, i) => s + i.discount, 0));
      const orderDiscount = opts.orderDiscount ?? 0;
      const total = round2(subtotal - lineDiscountTotal - orderDiscount);
      const created = at(opts.daysAgo, 9, 30);
      const confirmed = opts.status !== "draft";
      if (confirmed) await changeReservations(tx, items.map((i) => ({ productId: i.p.id, quantity: i.quantity })), "reserve");
      const number = `ORD-${dateIso(0).slice(0, 4)}-${String(await seq("order_seq")).padStart(6, "0")}`;
      const [o] = await tx
        .insert(schema.orders)
        .values({
          number,
          customerId: c.id,
          status: confirmed ? "confirmed" : "draft",
          deliveryDate: dateIso(-opts.daysAgo + opts.deliveryIn),
          deliveryAddress: c.address,
          areaId: areas[c.area],
          contactPhone: c.phone,
          notes: opts.notes ?? null,
          subtotal,
          lineDiscountTotal,
          orderDiscount,
          total,
          createdById: people.sunil.userId,
          createdByName: people.sunil.fullName,
          createdAt: created,
          updatedAt: created,
          confirmedAt: confirmed ? created : null,
        })
        .returning({ id: schema.orders.id });
      const inserted = await tx
        .insert(schema.orderItems)
        .values(items.map((i) => ({ orderId: o.id, productId: i.p.id, productName: i.p.name, sku: i.p.sku, unit: i.p.unit, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discount, lineTotal: i.lineTotal })))
        .returning();
      await history(o.id, null, confirmed ? "confirmed" : "draft", "sunil", created, confirmed ? "Stock reserved" : undefined);
      if (opts.status === "cancelled") {
        await changeReservations(tx, items.map((i) => ({ productId: i.p.id, quantity: i.quantity })), "release");
        await tx.update(schema.orders).set({ status: "cancelled", cancelReason: "Customer changed their mind", cancelledAt: at(opts.daysAgo, 15) }).where(eq(schema.orders.id, o.id));
        await history(o.id, "confirmed", "cancelled", "sunil", at(opts.daysAgo, 15), "Customer changed their mind");
      }
      return { id: o.id, number, total, subtotal, lineDiscountTotal, customer: c, items: inserted, deliveryDate: dateIso(-opts.daysAgo + opts.deliveryIn) };
    }
    type Order = Awaited<ReturnType<typeof order>>;

    async function assign(o: Order, teamId: string, vehicleId: string, when: Date) {
      const number = await nextDocumentNumber(tx, "delivery");
      const [d] = await tx
        .insert(schema.deliveries)
        .values({ number, orderId: o.id, teamId, vehicleId, deliveryDate: o.deliveryDate, assignedById: people.sunil.userId, assignedByName: people.sunil.fullName, assignedAt: when, createdAt: when })
        .returning({ id: schema.deliveries.id });
      const items = await tx
        .insert(schema.deliveryItems)
        .values(o.items.map((i) => ({ deliveryId: d.id, orderItemId: i.id, productId: i.productId, productName: i.productName, unit: i.unit, quantity: i.quantity })))
        .returning();
      await tx.update(schema.orders).set({ status: "assigned" }).where(eq(schema.orders.id, o.id));
      const team = teamId === teamA.id ? "Malabe Route" : "Battaramulla Route";
      await history(o.id, "confirmed", "assigned", "sunil", when, `Assigned to ${team} (${number})`);
      return { id: d.id, number, items };
    }

    /** Completes a delivery from the warehouse (like the app does for goods not loaded on a vehicle). */
    async function deliver(o: Order, d: Awaited<ReturnType<typeof assign>>, opts: { by: string; when: Date; receiver: string; short?: Record<string, number> }) {
      const lines = d.items.map((it) => {
        const oi = o.items.find((x) => x.id === it.orderItemId)!;
        const delivered = roundQty(it.quantity - (opts.short?.[oi.sku] ?? 0));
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
      await tx
        .update(schema.deliveries)
        .set({ status, receiverName: opts.receiver, deliveredValue: value, dispatchedAt: new Date(opts.when.getTime() - 2 * 60 * 60 * 1000), completedAt: opts.when, completedById: people[opts.by].userId, completedByName: people[opts.by].fullName })
        .where(eq(schema.deliveries.id, d.id));
      await tx.update(schema.orders).set({ status }).where(eq(schema.orders.id, o.id));
      await history(o.id, "assigned", "out_for_delivery", opts.by, new Date(opts.when.getTime() - 2 * 60 * 60 * 1000), "Run started");
      await history(o.id, "out_for_delivery", status, opts.by, opts.when, `Received by ${opts.receiver} (${d.number})${full ? "" : " — some items short, the rest returned to available stock"}`);
      return value;
    }

    // Delivered in the past few days, with different payment situations.
    const o1 = await order("ruwan", [{ sku: "MILO-400", qty: 6 }, { sku: "MLP-200", qty: 24 }, { sku: "SUN-110", qty: 36 }], { daysAgo: 4, deliveryIn: 1, status: "confirmed" });
    const d1 = await assign(o1, teamA.id, lorry.id, at(4, 14));
    const v1 = await deliver(o1, d1, { by: "kamal", when: at(3, 11, 20), receiver: "Ruwan" });
    const cash1 = await createPayment(tx, {
      customerId: o1.customer.id, method: "cash", amount: v1, source: "delivery", collector: actor("kamal"), teamId: teamA.id, vehicleId: lorry.id,
      notes: `Collected on delivery ${d1.number}`, receivedAt: at(3, 11, 20), allocations: [{ orderId: o1.id, amount: v1 }],
    });

    const o2 = await order("kumari", [{ sku: "RICE-SMB", qty: 25 }, { sku: "DHAL-MYS", qty: 10 }, { sku: "MDC-250", qty: 6 }], { daysAgo: 3, deliveryIn: 1, status: "confirmed" });
    const d2 = await assign(o2, teamA.id, lorry.id, at(3, 14));
    const v2 = await deliver(o2, d2, { by: "kamal", when: at(2, 13, 5), receiver: "Kumari", short: { "MDC-250": 2 } });
    await createPayment(tx, {
      customerId: o2.customer.id, method: "cheque", amount: v2, source: "delivery", collector: actor("kamal"), teamId: teamA.id, vehicleId: lorry.id,
      chequeNo: "004512", chequeDate: dateIso(3), bankName: "Bank of Ceylon", notes: `Collected on delivery ${d2.number}`, receivedAt: at(2, 13, 5), allocations: [{ orderId: o2.id, amount: v2 }],
    });

    const o3 = await order("lanka", [{ sku: "ANC-400", qty: 12 }, { sku: "LIP-200", qty: 20 }, { sku: "RICE-RED", qty: 100, price: 225 }, { sku: "MAL-490", qty: 18 }], { daysAgo: 3, deliveryIn: 2, status: "confirmed", orderDiscount: 500, notes: "Deliver before 10 am — back gate" });
    const d3 = await assign(o3, teamA.id, lorry.id, at(2, 16));
    await deliver(o3, d3, { by: "nimal", when: at(1, 9, 40), receiver: "Mahinda (owner)" });
    // Wholesale customer on credit; paid part by bank transfer the next day (verified).
    const transfer = await createPayment(tx, {
      customerId: o3.customer.id, method: "bank_transfer", amount: 30000, source: "office", collector: actor("sunil"),
      bankName: "Commercial Bank", referenceNo: "CB-TRX-920114", receivedAt: at(0, 9, 5), allocations: [{ orderId: o3.id, amount: 30000 }],
    });
    await tx.update(schema.payments).set({ status: "confirmed", verifiedById: people.nadeesha.userId, verifiedByName: people.nadeesha.fullName, verifiedAt: at(0, 9, 30), verificationNote: "Seen in the bank statement" }).where(eq(schema.payments.id, transfer.id));

    // Kamal's delivery cash was handed over and counted.
    {
      const number = await nextDocumentNumber(tx, "handover");
      const [h] = await tx
        .insert(schema.cashHandovers)
        .values({
          number, collectorId: people.kamal.userId!, collectorName: people.kamal.fullName, teamId: teamA.id, status: "confirmed", expectedAmount: v1, declaredAmount: v1, countedAmount: v1, difference: 0,
          createdAt: at(3, 17, 30), confirmedById: people.nadeesha.userId, confirmedByName: people.nadeesha.fullName, confirmedAt: at(3, 17, 45),
        })
        .returning({ id: schema.cashHandovers.id });
      await tx.update(schema.payments).set({ handoverId: h.id }).where(eq(schema.payments.id, cash1.id));
    }

    // Today's run for Malabe Route (assigned, not yet loaded).
    const o4 = await order("chathu", [{ sku: "MILO-400", qty: 4 }, { sku: "COKE-1500", qty: 12 }, { sku: "BCH-100", qty: 24 }], { daysAgo: 1, deliveryIn: 1, status: "confirmed" });
    await assign(o4, teamA.id, lorry.id, at(1, 16));
    const o5 = await order("herath", [{ sku: "RICE-SMB", qty: 50 }, { sku: "SIG-120", qty: 12 }, { sku: "VIM-300", qty: 6 }], { daysAgo: 1, deliveryIn: 1, status: "confirmed" });
    await assign(o5, teamA.id, lorry.id, at(1, 16, 5));
    const o6 = await order("nuwan", [{ sku: "LIP-200", qty: 10 }, { sku: "MLP-200", qty: 36 }], { daysAgo: 1, deliveryIn: 1, status: "confirmed" });
    await assign(o6, teamA.id, lorry.id, at(1, 16, 10));

    // Waiting for a team (one today, one tomorrow), a draft, and a cancelled order.
    const waiting = [
      await order("sameera", [{ sku: "NES-050", qty: 12 }, { sku: "ANC-400", qty: 6 }, { sku: "SUN-110", qty: 72 }], { daysAgo: 0, deliveryIn: 0, status: "confirmed" }),
      await order("kumar", [{ sku: "RICE-SMB", qty: 100, price: 255 }, { sku: "RICE-RED", qty: 100, price: 225 }, { sku: "DHAL-MYS", qty: 25 }], { daysAgo: 0, deliveryIn: 1, status: "confirmed", notes: "Wholesale — call before arriving" }),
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
    }
    await order("priyanka", [{ sku: "MILO-400", qty: 1 }, { sku: "HLY-080", qty: 6 }], { daysAgo: 0, deliveryIn: 2, status: "draft", notes: "Customer will call back to confirm" });
    await order("rizwan", [{ sku: "COKE-1500", qty: 6 }], { daysAgo: 2, deliveryIn: 1, status: "cancelled" });

    /* ---------------- Battaramulla Route: loading + POS sales today ---------------- */
    {
      const number = await nextDocumentNumber(tx, "loading");
      const extra: [string, number][] = [["MILO-400", 24], ["MLP-200", 36], ["ANC-400", 12], ["SUN-110", 72], ["COKE-1500", 24], ["RICE-SMB", 50]];
      const [t] = await tx
        .insert(schema.stockTransfers)
        .values({
          number, vehicleId: van.id, teamId: teamB.id, loadDate: dateIso(0), status: "posted", notes: "Shop sales on the Battaramulla route",
          requestedById: people.pradeep.userId, requestedByName: people.pradeep.fullName, createdAt: at(0, 6, 45),
          decidedById: people.indika.userId, decidedByName: people.indika.fullName, decidedAt: at(0, 7, 15),
        })
        .returning({ id: schema.stockTransfers.id });
      await tx.insert(schema.stockTransferItems).values(extra.map(([sku, q]) => ({ transferId: t.id, productId: products[sku].id, orderQuantity: 0, requestedExtra: q, approvedExtra: q })));
      for (const [sku, q] of [...extra].sort((a, b) => products[a[0]].id.localeCompare(products[b[0]].id))) {
        await postMovement(tx, { productId: products[sku].id, type: "transfer_out", quantity: -q, reference: { type: "transfer", id: t.id, number }, note: "Loaded on WP LK-5678", actor: actor("indika") });
        await postVehicleMovement(tx, { vehicleId: van.id, productId: products[sku].id, type: "load", quantity: q, reference: { type: "transfer", id: t.id, number }, actor: actor("indika") });
      }
    }
    await tx.update(schema.vehicles).set({ status: "on_trip" }).where(eq(schema.vehicles.id, van.id));

    async function sale(opts: { seller: string; customer?: string; lines: Line[]; method: "cash" | "card" | "credit"; paid?: number; cashGiven?: number; minute: number }) {
      const c = opts.customer ? customers[opts.customer] : null;
      const items = opts.lines.map((l) => {
        const p = products[l.sku];
        const unitPrice = l.price ?? p.price;
        const discount = l.discount ?? 0;
        return { p, quantity: l.qty, unitPrice, discount, lineTotal: round2(l.qty * unitPrice - discount) };
      });
      const subtotal = round2(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
      const lineDiscountTotal = round2(items.reduce((s, i) => s + i.discount, 0));
      const total = round2(subtotal - lineDiscountTotal);
      const listTotal = round2(items.reduce((s, i) => s + i.quantity * i.p.price, 0));
      const discountPercent = listTotal > 0 ? Math.round(((listTotal - total) / listTotal) * 10000) / 100 : 0;
      const paid = opts.method === "credit" ? (opts.paid ?? 0) : total;
      const cashGiven = opts.method === "cash" || (opts.method === "credit" && paid > 0) ? (opts.cashGiven ?? paid) : null;
      const when = at(0, 11, opts.minute);
      const number = `INV-${dateIso(0).slice(0, 4)}-${String(await seq("invoice_seq")).padStart(6, "0")}`;
      const [s] = await tx
        .insert(schema.sales)
        .values({
          number, vehicleId: van.id, teamId: teamB.id, sellerId: people[opts.seller].userId, sellerName: people[opts.seller].fullName,
          customerId: c?.id ?? null, customerName: c?.label ?? "Walk-in customer", customerPhone: c?.phone ?? null,
          paymentMethod: opts.method, subtotal, lineDiscountTotal, total, discountPercent,
          costTotal: round2(items.reduce((sum, i) => sum + i.quantity * i.p.cost, 0)),
          paidAtSale: paid, cashReceived: cashGiven, changeGiven: cashGiven != null ? round2(cashGiven - paid) : null,
          publicToken: randomBytes(18).toString("base64url"), createdAt: when,
        })
        .returning({ id: schema.sales.id });
      await tx.insert(schema.saleItems).values(items.map((i) => ({ saleId: s.id, productId: i.p.id, productName: i.p.name, sku: i.p.sku, unit: i.p.unit, quantity: i.quantity, unitPrice: i.unitPrice, discount: i.discount, lineTotal: i.lineTotal, unitCost: i.p.cost })));
      for (const i of [...items].sort((a, b) => a.p.id.localeCompare(b.p.id))) {
        await postVehicleMovement(tx, { vehicleId: van.id, productId: i.p.id, type: "sale", quantity: -i.quantity, reference: { type: "sale", id: s.id, number }, note: c?.label ?? null, actor: actor(opts.seller) });
      }
      if (paid > 0) {
        await createPayment(tx, {
          customerId: c?.id ?? null, method: opts.method === "card" ? "card" : "cash", amount: paid, source: "pos", collector: actor(opts.seller), teamId: teamB.id, vehicleId: van.id,
          referenceNo: opts.method === "card" ? "APP-552190" : null, receivedAt: when, allocations: [{ saleId: s.id, amount: paid }],
        });
      }
    }
    await sale({ seller: "chaminda", lines: [{ sku: "MILO-400", qty: 2 }, { sku: "MLP-200", qty: 3 }], method: "cash", cashGiven: 4000, minute: 5 });
    await sale({ seller: "chaminda", customer: "sameera", lines: [{ sku: "SUN-110", qty: 24 }, { sku: "ANC-400", qty: 4, price: 1260 }], method: "card", minute: 25 });
    await sale({ seller: "pradeep", customer: "kumar", lines: [{ sku: "RICE-SMB", qty: 25, price: 255 }, { sku: "COKE-1500", qty: 12 }], method: "credit", paid: 5000, minute: 50 });
    await sale({ seller: "chaminda", lines: [{ sku: "COKE-1500", qty: 2 }, { sku: "MLP-200", qty: 2 }], method: "cash", minute: 70 });

    // A bank transfer recorded at the office this morning, waiting for verification.
    await createPayment(tx, {
      customerId: customers.ruwan.id, method: "bank_transfer", amount: 5000, source: "office", collector: actor("sunil"),
      bankName: "Sampath Bank", referenceNo: "SB-447812", notes: "Advance for next week's order", receivedAt: at(0, 10, 15), allocations: [],
    });

    await tx.insert(schema.auditLogs).values({ userId: admin.id, actorName: "System", action: "system.seed", summary: "Loaded demo data (seed script)" });

    const [{ n: orderCount }] = await tx.select({ n: count() }).from(schema.orders);
    const [{ n: saleCount }] = await tx.select({ n: count() }).from(schema.sales);
    const [{ n: paymentCount }] = await tx.select({ n: count() }).from(schema.payments).where(inArray(schema.payments.status, ["pending", "confirmed"]));
    return { products: Object.keys(products).length, categories: categoryNames.length, customers: Object.keys(customers).length, orders: orderCount, sales: saleCount, payments: paymentCount };
  });

  console.log(
    `\nDone: ${summary.products} products in ${summary.categories} categories, ${summary.customers} customers, ${summary.orders} orders, ${summary.sales} POS sales, ${summary.payments} payments, 2 teams, 3 vehicles.`,
  );
  console.log(`\nDemo logins (password ${DEMO_PASSWORD}${remote ? " — must be changed at first sign-in" : ""}):`);
  for (const [username, role] of [
    ["sunil", "Office (call center)"],
    ["nadeesha", "Office"],
    ["indika", "Inventory"],
    ["kamal", "Team leader — Malabe Route"],
    ["pradeep", "Team leader — Battaramulla Route"],
    ["nimal", "Sales rep — Malabe Route"],
    ["chaminda", "Sales rep — Battaramulla Route"],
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
