# Chathuranga Marketing Service — Marketing & Distribution Management System

**Client:** Mr. Chathuranga, Chathuranga Marketing Service
**Vendor:** Heladigi Solutions (Malabe, Colombo)
**Source document:** Quotation HDS-Q-2026-023 (09 Dec 2026, valid until 08 Jan 2027)
**Contract value:** LKR 150,000.00 (50% advance, 50% on completion before handover)
**Estimated delivery:** 6–10 weeks from advance payment, with a progress demo after each milestone
**Product type:** Web application, fully mobile responsive (phone, tablet, desktop in a browser)

This file is the single source of truth for scope and progress. Each part below lists what it
delivers, the data it adds, the screens it adds, who can use them, and how we know it is done.
Update the **Status** line of a part when it changes.

---

## 1. Quotation analysis

### 1.1 What the quotation asks for (11 line items)

| # | Quotation item | Key requirements |
|---|---|---|
| 1 | Core Platform, User Roles & Security | Secure login, role-based access (Admin, Office, Inventory, Team Leader, Sales Rep), employee management, audit logs |
| 2 | Admin Dashboard & Analytics | Live business statistics, sales charts, team / vehicle performance, low-stock and pending-delivery lists |
| 3 | Product & Customer Management | Products, categories, SKU / barcode, images, pricing; customer database with order and payment history |
| 4 | Inventory Management | Main warehouse stock, stock receipts, adjustments, damaged stock, low-stock alerts, full stock movement history |
| 5 | Call Center Order Management | Phone order entry, live stock check, order confirmation, status tracking, cancellations and stock release |
| 6 | Delivery Team & Vehicle Management | Teams, leaders, members, areas, vehicles, order assignment, delivery status and confirmation |
| 7 | Vehicle Stock, Transfers & Returns | Warehouse-to-vehicle loading with approval, end-of-day returns, discrepancy handling, daily vehicle report |
| 8 | Field Sales POS (Mobile Responsive) | Barcode scan, discounts, invoices and receipts, automatic vehicle stock deduction |
| 9 | Payment Management | Cash, bank transfer |
| 10 | Reports & Export | Sales, inventory, delivery and financial reports with PDF, Excel and CSV export; profit estimation |
| 11 | Notifications & Alerts | Real-time in-app alerts for orders, deliveries, low stock, discrepancies and payments |

### 1.2 Business rules stated in the "Features Included" page

- Passwords are hashed; sessions are managed server-side.
- Every stock and financial transaction is written to an audit log.
- Products are **deactivated, never deleted**. Stock adjustments must be **authorized**.
- Orders get **unique order IDs**; cancelling an order **releases reserved stock**.
- Vehicles have a status: **available, on trip, maintenance**.
- Each delivery team has **separate stock and sales history**.
- POS sales are **limited to the assigned vehicle's stock** and stock can **never go negative**.
- Discounts must be **authorized**.
- Vehicle loading needs **Inventory Manager approval**; end-of-day returns create **discrepancy records**.
- Reports export to **PDF / Excel / CSV**; a **daily vehicle sales summary** and **profit estimation** are required.

### 1.3 Out of scope (from Terms & Conditions)

- Native Android / iOS apps (the web app works on phones instead).
- GPS tracking, WhatsApp / SMS integration, offline POS.
- Receipt printers and barcode reader hardware (priced separately). The software still supports
  them: USB/Bluetooth barcode readers act as keyboards, and receipts print through the browser.
- New features outside this scope are quoted separately. 2 rounds of design revision per module.
- 2 months of free bug-fix support after launch.

### 1.4 Scope ambiguity to confirm with the client

The line item **9. Payment Management** says *"Cash, bank transfer"*, but the features page says
*"Cash, bank, card, credit, partial payments and refunds"*. This plan builds the larger set
(cash, bank transfer, card, credit/outstanding balance, partial payments, refunds) because the
data model is the same and it avoids rework. Confirm with the client before Part 8.

---

## 2. Technical foundation

| Area | Choice | Why |
|---|---|---|
| Framework | Next.js 16.5 (App Router, Cache Components, Partial Prefetching) | Server Components keep data on the server; static shell + streaming makes pages load instantly on slow mobile data |
| Language | TypeScript (strict) | Fewer runtime bugs in money and stock code |
| Styling | Tailwind CSS v4 + client colour palette + glass (frosted) effect | See section 3 |
| Database | PostgreSQL via Drizzle ORM | Real transactions and row locks for stock and money |
| Local database | PGlite (embedded PostgreSQL in WebAssembly) | Zero setup: `npm run dev` creates the database automatically in `.data/pglite` |
| Production database | **Neon PostgreSQL** (Singapore region, `ap-southeast-1`) via `DATABASE_URL`; any PostgreSQL works | Same schema and migrations as local |
| Validation | Zod | Every form is validated again on the server |
| Auth | Custom, database-backed sessions | Admin can revoke sessions instantly (e.g. when a rep leaves) |
| Password hashing | Node `crypto.scrypt` (N=16384, r=8, p=1, 64-byte key, random salt) | Memory-hard, no native build step on Windows |
| Icons / toasts | lucide-react, sonner | |

### 2.1 Folder layout

```
app/
  (auth)/            login, forced password change (no app chrome)
  (app)/             everything behind login, shares the sidebar shell
  globals.css        palette + glass utilities
components/
  ui/                buttons, inputs, cards, tables… (glass design system)
  layout/            sidebar, top bar, mobile drawer, user menu
  theme/             light/dark/system theme switching
lib/
  auth/              permissions, sessions, password hashing, data access layer
  db/                Drizzle schema + connection + bootstrap
  data/              read queries per module
  audit.ts           audit log writer
drizzle/             generated SQL migrations (committed)
docs/                this plan
proxy.ts             optimistic auth redirect + security headers
```

### 2.2 Security model (applies to every part)

1. **Proxy** (`proxy.ts`) does a fast cookie-presence check and redirects anonymous users to
   `/login`. It is only an optimisation, never the real check.
2. **Data Access Layer** (`lib/auth/dal.ts`): every page section and every Server Action calls
   `requireUser()` / `authorize(permission)` which validates the session **in the database**.
3. **Permissions, not roles, in code.** Code checks `employees.manage`, never `role === 'admin'`.
   The role → permission matrix lives in one file (`lib/auth/permissions.ts`).
4. **Audit log** for every login, logout, failed login, account change and (from Part 3 on)
   every stock and financial transaction.
5. **No hard deletes** of business records — deactivate instead.

### 2.3 Roles and permission matrix

Legend: ✅ full · 👁 view only · 🔸 own team / own records only · — none

| Permission area | Admin | Office | Inventory | Team Leader | Sales Rep |
|---|---|---|---|---|---|
| Dashboard | ✅ | ✅ | ✅ | 🔸 | 🔸 |
| Employees | ✅ | 👁 | — | — | — |
| User accounts & roles | ✅ | — | — | — | — |
| Audit logs | ✅ | — | — | — | — |
| Products & categories | ✅ | 👁 | ✅ | 👁 | 👁 |
| Warehouse inventory | ✅ | 👁 | ✅ | — | — |
| Stock adjustments (authorize) | ✅ | — | ✅ | — | — |
| Customers | ✅ | ✅ | — | 👁 | 👁 |
| Call-center orders | ✅ | ✅ | 👁 | 🔸 | 🔸 |
| Delivery teams & vehicles | ✅ | ✅ (assign orders) | 👁 | 🔸 | — |
| Vehicle loading request | ✅ | — | — | ✅ | — |
| Vehicle loading approval / returns check | ✅ | — | ✅ | — | — |
| Field Sales POS | ✅ | — | — | ✅ | ✅ |
| Authorize discounts | ✅ | — | — | ✅ | — |
| Payments | ✅ | ✅ | — | 🔸 (collect) | 🔸 (collect) |
| Refunds | ✅ | — | — | — | — |
| Reports (sales / inventory / delivery) | ✅ | ✅ | ✅ (inventory) | 🔸 | — |
| Financial reports & profit | ✅ | — | — | — | — |

---

## 3. Design system — palette + glass effect

The client palette (light and dark) is used **unchanged** as CSS variables in `app/globals.css`:
primary `oklch(0.6723 0.1606 244.9955)` (sky blue), secondary near-black, five chart colours,
sidebar tokens, `--radius: 1.3rem`, Open Sans.

The glass (frosted) layer is added **on top** of the palette, never replacing it:

| Token / utility | Light | Dark | Used for |
|---|---|---|---|
| `--glass-bg` | `card` at 55% | `card` at 45% | `.glass` cards, panels |
| `--glass-bg-strong` | `background` at 75% | `card` at 70% | sidebar, top bar, dialogs, menus |
| `--glass-border` | white 60% | white 8% | 1px hairline that catches light |
| `--glass-highlight` | inset top white line | subtle inset line | the "lit edge" of glass |
| `--glass-shadow` | primary-tinted soft shadow | black soft shadow | depth |
| `.glass` / `.glass-strong` / `.glass-subtle` | `backdrop-filter: blur() saturate()` | same | three glass strengths |
| `.app-backdrop` | colour orbs from `primary`, `chart-2`, `chart-3`, `chart-5` behind everything | dimmer orbs | gives the glass something to blur |

Rules: text always sits on a glass surface (never directly on the orbs); contrast is checked in
both themes; `prefers-reduced-transparency` falls back to solid `card` colour; theme is
light / dark / system, stored on the device, applied before first paint (no flash).

---

## 4. The 10 build parts

The 11 quotation items are grouped into 10 parts in dependency order. The admin dashboard is
built last because it summarises data from every other module. Each part ends with a demo.

| Part | Name | Quotation items | Depends on | Status |
|---|---|---|---|---|
| 1 | Core Platform, User Roles & Security | 1 | — | ✅ Done |
| 2 | Product & Category Management | 3 (products) | 1 | ✅ Done |
| 3 | Warehouse Inventory Management | 4 | 2 | ✅ Done |
| 4 | Customers & Call-Center Orders | 3 (customers), 5 | 3 | ⏳ Next |
| 5 | Delivery Teams & Vehicles | 6 | 1, 4 | Planned |
| 6 | Vehicle Stock: Loading, Transfers & Returns | 7 | 3, 5 | Planned |
| 7 | Field Sales POS | 8 | 6 | Planned |
| 8 | Payment Management | 9 | 4, 7 | Planned |
| 9 | Reports & Export | 10 | 2–8 | Planned |
| 10 | Admin Dashboard, Notifications & Launch | 2, 11 | 2–9 | Planned |

---

### Part 1 — Core Platform, User Roles & Security ✅

**Status:** Done (13 Dec 2026)

**Delivers**
- Project foundation: Next.js 16 app, database layer with migrations, glass design system on the
  client palette, light/dark/system theme, responsive app shell (sidebar on desktop, drawer on
  mobile), toasts, loading skeletons, error and not-found pages.
- **Secure login** with username + password; passwords hashed with scrypt + per-user salt;
  timing-safe comparison; same error for wrong username or password (no user enumeration).
- **Brute-force protection:** 5 failed attempts lock the account for 15 minutes; admin can unlock.
- **Session management:** random 256-bit token in an `HttpOnly`, `SameSite=Lax`, `Secure` (in
  production) cookie; only a SHA-256 hash is stored in the database; 7-day sliding expiry;
  every user can see and sign out their devices; admin can sign out all devices of any user;
  deactivating a user or resetting their password signs them out everywhere.
- **Forced password change** on first login and after an admin password reset.
- **Role-based access** for Admin, Office, Inventory, Team Leader, Sales Rep using a central
  permission matrix (covers all 10 parts already). Navigation only shows what the user can open;
  every page and action re-checks permission on the server.
- **Employee management:** auto employee code (EMP-0001…), full name, NIC, phone, email,
  address, designation, join date, notes, active/inactive (no deletes); search, filter, paging;
  mobile card view.
- **User account management** (per employee): create login, change role, activate/deactivate,
  reset password (temporary password), unlock, sign out all devices. Safeguards: an admin cannot
  deactivate or demote themselves, and the last active admin can never be removed.
- **Roles page:** read-only permission matrix with the number of users in each role.
- **Audit log:** login success/failure, lockouts, logout, password changes, session revokes,
  employee create/update/status, account create/role/status/reset/unlock — with who, when, IP,
  device, and before/after details. Filter by action group, user, date range and text; paged.
- **My profile:** own details, change password (requires current password), list of active
  sessions with "sign out" per device and "sign out all other devices".
- First-run bootstrap: creates the first Admin account (from env vars; dev default `admin` /
  `Admin@12345`, must change at first login).

**Database tables:** `employees`, `users`, `sessions`, `audit_logs`; enums `user_role`,
`employee_status`; sequence `employee_code_seq`.

**Screens:** `/login`, `/change-password`, `/dashboard` (starter version), `/employees`,
`/employees/new`, `/employees/[id]`, `/employees/[id]/edit`, `/roles`, `/audit-logs`, `/profile`.

**Acceptance criteria**
- [x] Anonymous visitors are redirected to `/login` for every app page.
- [x] Wrong password 5× locks the account; the lock is visible to admin and can be cleared.
- [x] A Sales Rep cannot open `/employees`, `/roles` or `/audit-logs` (navigation hides them and
      the server shows "Access denied" if the URL is typed).
- [x] Deactivating a user signs them out on all devices at once.
- [x] Every security event appears in the audit log with IP and device.
- [x] Works at 360 px phone width and on desktop, in light and dark themes.
- [x] `npm run build`, `npm run lint` and `tsc --noEmit` pass.

**Verification (13 Dec 2026)**
- Automated browser walkthrough (Chrome, desktop 1366 px + phone 390 px / 360 px, light and dark):
  35 of 35 checks passed with zero browser console errors — covering redirects, forced password
  change, form validation, duplicate NIC, login creation with one-time temporary password, role
  restrictions for a Sales Rep, 5-attempt lockout + admin unlock, disabling a login signing the
  user out on their next click, sign-out, and no horizontal scroll at 360 px.
- Neon: migration `0000_init` applied; first admin bootstrapped; sign-in reaches the forced
  password screen. The full test suite ran against a throwaway local database so no test data
  was written to Neon.

**Implementation notes for later parts**
- Session checks call `await io()` after reading the cookie (`lib/auth/dal.ts`). With Partial
  Prefetching, `cookies()` can resolve during a runtime prefetch; reading the clock/DB after it
  without `io()` raises a "Date.now() while prerendering" error.
- Use `requestTime()` (`lib/now.ts`) instead of `Date.now()` in Server Components.
- New audit action keys must be added to `AUDIT_ACTION_GROUPS` in `lib/audit.ts` so the audit
  screen can label and filter them.
- When a part goes live, bump `LIVE_PART` in `lib/navigation.ts` to unlock its menu items.

---

### Part 2 — Product & Category Management ✅

**Status:** Done (13 Dec 2026)

**Delivers**
- **Categories:** name (unique, case-insensitive), optional parent (one level of sub-categories),
  description, active/inactive. A top-level category filter includes its sub-categories.
  Rules: can't deactivate a category with active sub-categories; a category with children
  stays top-level; inactive categories aren't offered for new products.
- **Products:** name, SKU (auto `PRD-00001…` when left empty, stored upper-case, unique),
  barcode (unique; 8/12/13-digit codes must pass the GS1 check digit — catches typos and
  mis-scans; anything else is accepted as Code 128), category, selling unit (pcs, box, pack,
  dozen, bottle, bag, kg, g, l, ml), units per pack, cost price, selling price, lowest allowed
  price (discount floor for the POS), VAT flag, low-stock alert level, description,
  active/inactive (deactivate, never delete).
- **In-store barcodes:** "Generate" assigns the next free EAN-13 in the GS1 in-store range
  (`200…`) for products without a manufacturer barcode.
- **Photos:** up to 8 per product, first one is the cover; taken with the phone camera or chosen
  from the gallery, resized in the browser to ≤1600 px WebP (≈100–400 KB) before upload, stored
  in PostgreSQL, served only to signed-in users; file type is checked from the file's bytes.
- **Price history:** every price ever set (initial, edits, imports) with who, when and an
  optional reason; increases/decreases marked. Price changes are also in the audit log.
- **Product list:** grid (photos) and table views, search by name/SKU/barcode, category and
  status filters, paging. **Scanner box**: a USB/Bluetooth scanner types the code + Enter and the
  product opens; unknown codes offer "Add as new product" with the barcode pre-filled.
- **Barcode labels:** choose products and quantities, A4 sheets 3×8 / 3×7 / 4×10, show/hide
  name and price, skip already-used labels on a part-used sheet; prints from any printer.
  Products without a barcode print their SKU as Code 128 (the scanner box finds those too).
- **CSV import:** template download, flexible header names, every row validated before saving
  (unit, VAT, prices, check digits, duplicate SKU/barcode in the file and in the database),
  new category names are created, valid rows imported in one transaction, one audit entry.
- **Who sees what:** cost price and margin only for roles with `products.manage` or
  `reports.financial` (Admin, Inventory); others view products and selling prices only.
- Dashboard gains a "Product catalogue" card.

**Data:** `categories`, `products`, `product_images`, `product_price_history`, `files`;
sequences `product_sku_seq`, `product_barcode_seq`. Migration `0001_products`.
**Screens:** `/products`, `/products/new`, `/products/[id]`, `/products/[id]/edit`,
`/products/lookup`, `/products/labels`, `/products/import`, `/categories`; `GET /api/files/[id]`.
**Permissions:** `products.view`, `products.manage`.

**Verification (13 Dec 2026):** automated browser run on a throwaway local database —
46 of 46 checks passed (two confirmed by a follow-up check after a test-timing issue), zero
browser console errors; the label print output is exactly one A4 page per sheet (no blank
pages). Migration applied to Neon.

**Implementation notes for later parts**
- Forms that echo values after an error use `useFormAction` (`lib/use-form-action.ts`), which
  remounts the form so dropdowns and checkboxes keep their values.
- Never export plain objects from a `"use client"` file for Server Components to use (they
  arrive as client references) — put shared values in a plain module (e.g. `form-values.ts`).
- Printable pages render into a body-level `.print-root` portal (see `globals.css`); reuse
  this for invoices and receipts in Parts 7–8.
- Money columns are `numeric(14,2)` returned as JS numbers; format with `formatMoney`.

---

### Part 3 — Warehouse Inventory Management ✅

**Status:** Done (13 Dec 2026)

**Delivers**
- **Warehouse stock per product:** on hand, reserved for orders (filled by Part 4), available
  (= on hand − reserved), damaged, weighted average cost and stock value. Overview with
  in-stock / low / out-of-stock / awaiting-approval / value tiles; most urgent products first.
- **Stock ledger (`stock_movements`):** every change is a row with the running balance; rows are
  never edited or deleted. One posting function (`lib/inventory.ts → postMovement`) locks the
  product's stock row (`SELECT … FOR UPDATE`) inside the document's transaction. The database
  also has CHECK constraints, so stock can never go negative even if code had a bug. Outbound
  movements can't eat stock reserved for confirmed orders.
- **Goods received notes (GRN-00001…):** supplier, invoice/delivery no., date, product lines
  with quantity and unit cost (scan or search to add). Save as draft (editable, cancellable) or
  save & post; posting adds stock and updates the weighted average cost. Printable GRN with
  signature lines. Posted GRNs are final (corrections go through adjustments).
- **Adjustments (ADJ-00001…):** reasons opening stock, count correction, expired, lost, found,
  other (notes required for lost/other). **Two-person rule:** the requester can't approve their
  own adjustment (Admins excepted for very small teams). Approval re-checks stock at that moment
  and is refused if it would go negative; the approver is warned when stock moved since the
  request. Rejection needs a reason. Value impact shown to cost viewers.
- **Damaged stock (DMG-00001…):** record damage with reason and optional photo (resized on the
  phone) → moves sellable to damaged. Approvers write off (destroyed / returned to supplier) or
  restore to sellable. Damage register with photos.
- **Low-stock alerts:** available ≤ the product's alert level; red count badge on the
  Inventory menu item, alerts card on the dashboard, filter on the stock list
  (notifications come in Part 10).
- **Stock card per product** (`/inventory/[productId]`): position + full movement history with
  running balance, filter by movement type and date range. Global ledger at
  `/inventory/movements` with search by product, document number or note.
- **Stock take:** per category or all; printable count sheet; enter counted quantities, see
  differences live; submits one adjustment (count correction or **opening stock**) for the
  products that differ, which then goes for approval. This is how opening stock is entered.
- **Quantities:** whole numbers, except kg and l products (up to 3 decimals).
- **Valuation:** stock added without a purchase cost (opening stock, found items) is valued at
  the product's cost price, so averages aren't distorted.
- Product page now shows live warehouse stock; Office/others see availability, inventory roles
  see the full position and a link to the stock card.

**Data:** `warehouse_stock`, `stock_movements`, `stock_receipts`, `stock_receipt_items`,
`stock_adjustments`, `stock_adjustment_items`, `damaged_stock`; enums `stock_movement_type`
(already includes vehicle transfer, delivery, sale, return types for Parts 4–8),
`adjustment_reason`, `document_status`; sequences `grn_seq`, `adjustment_seq`, `damage_seq`.
Migration `0002_inventory` (applied to Neon).
**Screens:** `/inventory`, `/inventory/[productId]`, `/inventory/receipts` (+ `new`, `[id]`,
`[id]/edit`), `/inventory/adjustments` (+ `new`, `[id]`), `/inventory/damaged`,
`/inventory/stock-take`, `/inventory/movements`.
**Permissions:** `inventory.view` (Admin, Office, Inventory), `inventory.manage` and
`inventory.approve` (Admin, Inventory).

**Verification (13 Dec 2026):** automated browser run on a throwaway local database — 45 of 45
checks passed, zero browser console errors, no server errors. Covered: opening stock with the
two-person rule, GRN posting and weighted average (40 × 1,210 + 24 × 1,250 → 1,225), draft
edit/post/cancel, adjustment approve/reject, an approval refused because it would go negative,
damage → write-off → restore, the ledger's running balances, menu badge, Office restrictions,
single-page GRN printout and print isolation between pages.

**Implementation notes for later parts**
- Every stock change must go through `postMovement(tx, …)` inside the document's transaction;
  catch `StockError` to show its message. Use `consumesReservation: true` for deliveries of
  reserved order stock (Part 4/5).
- Line editors that must survive form errors sit outside the remounting form and join it with
  the `form` attribute (see `LineItemsEditor`).
- Printable content goes in `<PrintPortal>` (`components/print-portal.tsx`); it detaches itself
  when its page is hidden, so other pages never leak into a printout.
- Client components that read the URL (`usePathname`) must sit inside `<Suspense>` on dynamic
  routes, or the build fails with Cache Components.

---

### Part 4 — Customers & Call-Center Orders

**Delivers**
- **Customers:** name, shop/business name, phone (unique, primary search key), second phone,
  address, area/route, customer type (retail/wholesale), credit limit, notes, active flag.
  Customer profile shows order history, payment history and outstanding balance.
- **Phone order entry** built for speed: search customer by phone (create inline if new), add
  products with **live warehouse availability**, quantities, unit price, line/overall discount,
  delivery date, delivery address/area, notes.
- **Unique order IDs** (e.g. `ORD-2026-000123`), order confirmation screen + printable/shareable
  confirmation.
- Order statuses: Draft → Confirmed (stock **reserved**) → Assigned → Out for delivery →
  Delivered / Partially delivered / Failed → Closed; or Cancelled (stock **released**).
- Status timeline per order (who/when), cancellation with reason, editing confirmed orders
  re-checks stock.
- Order list with filters (status, date, area, team, customer) and search by order ID/phone.

**Data:** `customers`, `areas`, `orders`, `order_items`, `order_status_history`.
**Screens:** `/customers`, `/customers/[id]`, `/orders`, `/orders/new`, `/orders/[id]`.
**Permissions:** `customers.view/manage`, `orders.view/create/manage`.

---

### Part 5 — Delivery Teams & Vehicles

**Delivers**
- **Vehicles:** registration no., type, capacity, assigned team, status (available / on trip /
  maintenance), insurance & revenue licence expiry dates, notes.
- **Teams:** name, team leader (employee), members (employees: sales reps, drivers, helpers),
  areas/routes covered, assigned vehicle.
- **Order assignment:** office assigns confirmed orders to a team (bulk assign by area/date).
- **Delivery workflow** (mobile-first for team leaders): today's delivery list, mark delivered /
  partially delivered (qty per line) / failed (reason), capture receiver name, delivery
  confirmation.
- Separate stock and sales history per team (views fed by Parts 6–8).
- Team and employee performance (orders delivered, success rate, sales value) — base queries.

**Data:** `vehicles`, `teams`, `team_members`, `team_areas`, `deliveries`, `delivery_items`.
**Screens:** `/teams`, `/teams/[id]`, `/vehicles`, `/vehicles/[id]`, `/deliveries`,
`/deliveries/today` (mobile).
**Permissions:** `delivery.view`, `delivery.manage`, `delivery.update` (own team).

---

### Part 6 — Vehicle Stock: Loading, Transfers & Returns

**Delivers**
- **Vehicle stock** ledger (same design as warehouse) per vehicle.
- **Loading request:** team leader requests products/qty for the day (prefilled from assigned
  orders + extra sales stock) → **Inventory Manager approves** (can edit qty) → posting moves
  stock warehouse → vehicle in one transaction. Printable loading sheet.
- **End-of-day return:** team declares remaining qty; inventory counts physically; system
  compares *expected = loaded − sold − delivered* vs *counted*; **discrepancy records** with
  reason, responsible person and resolution (write-off, charge to employee, found later).
- Damaged-in-vehicle returns go to damaged stock.
- **Daily vehicle report:** opening, loaded, sold (POS), delivered (orders), returned, damaged,
  discrepancies, cash collected — printable.

**Data:** `vehicle_stock`, `vehicle_stock_movements`, `stock_transfers`, `stock_transfer_items`,
`vehicle_returns`, `vehicle_return_items`, `stock_discrepancies`.
**Screens:** `/transfers`, `/transfers/new`, `/transfers/[id]`, `/returns`, `/returns/[id]`,
`/vehicles/[id]/stock`, `/vehicles/[id]/daily-report`.
**Permissions:** `transfers.request`, `transfers.approve`, `returns.manage`.

---

### Part 7 — Field Sales POS (mobile responsive)

**Delivers**
- Full-screen, thumb-friendly POS for phones/tablets.
- Product search + **barcode scan** (camera via browser BarcodeDetector/ZXing fallback, and
  hardware scanners as keyboard input).
- Cart: qty, unit price, line discount; **authorized discounts** (rep limit %, above limit needs
  team-leader PIN/approval; never below minimum selling price).
- **Sales limited to the assigned vehicle's stock**; automatic vehicle stock deduction inside a
  transaction; **no negative stock** (server re-checks with row locks).
- Customer selection (existing or walk-in) and payment (hands over to Part 8 methods).
- **Invoice & receipt:** unique invoice no. (`INV-…`), printable 58/80 mm thermal layout and A4
  layout via browser print; share as PDF / link.
- Void invoice (same day, with reason, team leader approval) returns stock to the vehicle.

**Data:** `sales`, `sale_items`, `discount_approvals`.
**Screens:** `/pos`, `/pos/receipt/[id]`, `/sales`, `/sales/[id]`.
**Permissions:** `pos.use`, `discounts.authorize`, `sales.view`.

---

### Part 8 — Payment Management

**Delivers**
- Payment methods: **cash, bank transfer** (as quoted) plus card, cheque and credit (see 1.4).
- Payments against POS invoices and delivered orders; **partial payments** and customer
  **outstanding balance / credit** with credit limit check.
- Bank transfer details: bank, reference no., slip image upload, verification by office.
- **Refunds** (admin) with reason, linked to the original payment; returned items back to stock.
- Daily cash collection per rep/team, cash hand-over to office with confirmation and difference.
- Customer statement (invoices, payments, balance) printable.

**Data:** `payments`, `payment_allocations`, `refunds`, `cash_handovers`.
**Screens:** `/payments`, `/payments/new`, `/payments/[id]`, `/customers/[id]/statement`,
`/cash-handovers`.
**Permissions:** `payments.view`, `payments.manage`, `payments.collect`, `refunds.manage`.

---

### Part 9 — Reports & Export

**Delivers**
- **Sales:** by day/week/month, product, category, customer, team, rep, area; POS vs orders.
- **Inventory:** stock on hand & value, movement summary, low stock, damaged, slow-moving.
- **Delivery:** orders by status, success rate, average delivery time, failed reasons, by team.
- **Financial:** collections by method, outstanding receivables (aging), refunds, cash
  hand-over differences.
- **Profit estimation:** revenue − cost of goods (average cost) − discounts, by product/team/period.
- **Daily vehicle sales summary.**
- Every report: date-range filter, on-screen table + chart, export **PDF, Excel (.xlsx), CSV**.

**Screens:** `/reports` hub + one page per report.
**Permissions:** `reports.view`, `reports.financial`.

---

### Part 10 — Admin Dashboard, Notifications & Launch

**Delivers**
- **Admin dashboard:** today / this month sales, orders by status, collections, live charts
  (sales trend, top products, team performance, vehicle performance), low-stock list,
  pending-delivery list, pending approvals. Role-specific dashboards for Office, Inventory,
  Team Leader and Sales Rep.
- **Notifications & alerts (real-time in-app):** new order, order assigned, delivery
  completed/failed, low stock, loading request awaiting approval, discrepancy recorded, payment
  received / bank slip awaiting verification. Bell with unread count, notification centre,
  mark read, per-role targeting; delivered via Server-Sent Events.
- Launch: production database, backups, environment setup, data import (products, customers,
  employees), user training session, handover documentation, 2 months bug-fix support begins.

**Data:** `notifications`, `notification_reads`.
**Screens:** `/dashboard` (full), `/notifications`.

---

## 5. Running the project

```bash
npm install
npm run dev          # creates the local database on first request
# open http://localhost:3000 → login admin / Admin@12345 (or INITIAL_ADMIN_PASSWORD)
# → you must set a new password before continuing
```

Environment variables (`.env.local`, see `.env.example`):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (Neon: use `sslmode=verify-full&channel_binding=require`). Leave empty to use the local PGlite database |
| `PGLITE_DATA_DIR` | Where the local database lives (default `.data/pglite`) |
| `INITIAL_ADMIN_USERNAME` / `INITIAL_ADMIN_PASSWORD` | First admin account (required in production) |

Database scripts: `npm run db:generate` (create a migration after editing `lib/db/schema.ts`),
`npm run db:migrate` (apply migrations to `DATABASE_URL`), `npm run db:studio`.

Local PGlite note: only one process can open the local database folder at a time. Stop
`npm run dev` before running `db:migrate` / `db:studio` against the local database.
