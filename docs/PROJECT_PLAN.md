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

### 1.4 Scope ambiguity to confirm with the client — resolved

The line item **9. Payment Management** says *"Cash, bank transfer"*, but the features page says
*"Cash, bank, card, credit, partial payments and refunds"*. Decided on 14 Dec 2026: build the full
set (cash, bank transfer, card, cheque, credit/on account, partial payments, refunds) — done in
Part 8.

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
| 4 | Customers & Call-Center Orders | 3 (customers), 5 | 3 | ✅ Done |
| 5 | Delivery Teams & Vehicles | 6 | 1, 4 | ✅ Done |
| 6 | Vehicle Stock: Loading, Transfers & Returns | 7 | 3, 5 | ✅ Done |
| 7 | Field Sales POS | 8 | 6 | ✅ Done |
| 8 | Payment Management | 9 | 4, 7 | ✅ Done |
| 9 | Reports & Export | 10 | 2–8 | ✅ Done |
| 10 | Admin Dashboard, Notifications & Launch | 2, 11 | 2–9 | ✅ Done |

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

### Part 4 — Customers & Call-Center Orders ✅

**Status:** Done (13 Dec 2026)

**Delivers**
- **Customers (CUS-00001…):** contact name, shop/business name, mobile (unique; stored as
  `07XXXXXXXX` however it is typed — `+94 77…`, `077-…` all match), second phone, address,
  area, type (retail / wholesale), credit limit (enforced in Part 8), notes, active/inactive.
  Search by phone, name, shop or code. Profile with order history, open-order value, delivered
  value and credit limit (payments & outstanding balance arrive in Part 8).
- **Areas / routes:** create, rename, deactivate; used by customers and orders (and by delivery
  teams in Part 5).
- **Phone order entry** (`/orders/new`), built for a live call: type the caller's number → pick
  the customer (or add a new one without leaving the screen) → delivery details fill in →
  scan/search products showing **live available stock** → quantity, unit price, line discount,
  order discount → Confirm or Save as draft. Works on a phone.
- **Pricing rule:** a line can be re-priced or discounted down to the product's *lowest allowed
  price*; with no lowest price set, no discount. The order discount can't take the total below
  the sum of those floors. Checked live in the form and again on the server.
- **Unique order numbers** `ORD-2026-000001`, gap-free (a failed confirmation doesn't use up a
  number).
- **Statuses:** Draft → Confirmed (**stock reserved**) → Assigned → Out for delivery →
  Delivered / Partly delivered / Failed → Closed, or Cancelled (**stock released**). Part 4
  drives Draft / Confirmed / Cancelled; Parts 5 and 8 drive the rest.
- **Reservations:** confirming reserves stock in one transaction with row locks (products locked
  in a fixed order to avoid deadlocks); editing a confirmed order releases and re-reserves,
  re-checking availability; cancelling (reason required) releases. Inventory adjustments and
  damage records can't take stock that is reserved for orders.
- **Order page:** items, totals, delivery details, status timeline (who/when/note), confirm,
  edit, cancel, **print** confirmation and **share** (phone share sheet, or copy a text summary
  to paste into any messaging app).
- **Order list:** status tabs with counts (Open, Draft, Confirmed, … All), search by order
  number / customer / phone, area and delivery-date filters.
- Dashboard: Orders card (taken today, due today, waiting for a team, drafts, month value).
- **Visibility:** Office and Admin take and manage orders; Inventory views them; Team Leaders and
  Sales Reps will see only orders assigned to their team (assignment arrives in Part 5).

**Data:** `areas`, `customers`, `orders`, `order_items` (product name/SKU/unit snapshots,
`delivered_quantity` for Part 5), `order_status_history`; enums `order_status`,
`customer_type`; sequences `customer_code_seq`, `order_seq`. Migration `0003_orders`
(applied to Neon).
**Screens:** `/customers` (+ `new`, `[id]`, `[id]/edit`, `areas`), `/orders` (+ `new`, `[id]`,
`[id]/edit`).
**Permissions:** `customers.view/manage`, `orders.view/create/manage`.

**Verification (13 Dec 2026):** automated browser run on a throwaway local database — 41 of 41
checks passed, zero browser console errors. Covered phone normalisation and duplicates, the price
floor and discount rules, reserve/re-reserve/release with exact reserved quantities, blocked
over-ordering, drafts not reserving, quick customer creation, past delivery dates, adjustments
refused on reserved stock, gap-free numbering, Sales Rep restrictions and the phone layout.
(One earlier run ended because the local test server process exited without any error message;
it did not happen again on the clean re-run.)

**Implementation notes for later parts**
- Deliveries (Part 5) must post `order_delivery` movements with `consumesReservation: true` and
  release any undelivered remainder with `changeReservations(…, "release")`.
- Take document numbers only after the checks that can fail, or pre-check first — Postgres
  sequences don't roll back.
- `scopeFor(user)` in `lib/data/orders.ts` is where team-based visibility plugs in (Part 5).

---

### Part 5 — Delivery Teams & Vehicles ✅

**Status:** Done (13 Dec 2026) — migration `0004_delivery` must be applied to Neon with
`npm run db:migrate` before deploying.

**Delivers**
- **Vehicles:** registration no. (stored as `WP CAB-1234`; "wp cab 1234" and "WPCAB1234" count
  as the same plate), type, make/model, load capacity (kg), status (available / on trip /
  maintenance), insurance and revenue-licence expiry with "due soon" (30 days) and "expired"
  warnings, notes. Deactivated, never deleted. The office sets maintenance / available; "on
  trip" is set by the team starting its run and cleared when it ends the trip.
- **Teams:** name, one leader, members (sales rep / driver / helper — role guessed from the job
  title), one vehicle, areas covered, notes. An employee can be in one team; a vehicle belongs
  to one team. Deactivating a team (only when it has no open deliveries) releases its people and
  vehicle. Team page: people with login status, vehicle and documents, areas, last-30-day
  results (delivered, not delivered, success rate, value) and outcomes recorded per person.
- **Order assignment** (`/deliveries/assign`): pick a run date and area; confirmed orders due
  that day or earlier (overdue and failed ones included) are listed with the teams covering
  their area suggested; "Select its areas" ticks a team's orders; assign in bulk. Single orders
  can be assigned, moved to another team ("Change team") or taken back from the order or
  delivery page. Stock stays reserved throughout. Delivery numbers `DLV-00001`.
- **Today's run** (`/deliveries/today`, phone-first): the team's deliveries due today (plus
  overdue ones) with call buttons and progress; **Start run** puts them out for delivery and the
  vehicle on trip (refused if the vehicle is in maintenance); **End trip** frees the vehicle once
  every delivery has an outcome.
- **Recording the outcome** (`/deliveries/[id]`): quantity handed over per line (± buttons),
  receiver's name (required), note. All of it → Delivered; less → Partly delivered (the rest is
  released back to available, the order is finished); nothing → **Not delivered** with a reason
  (customer not available, shop closed, refused, couldn't pay, wrong address, ran out of time,
  vehicle breakdown, other). A failed order keeps its reservation and goes back on the assign
  board as a retry, or can be cancelled. Printable delivery note with signature lines; "Open in
  Maps" link for the address.
- **Stock:** a delivery posts `order_delivery` movements (linked to the order in the ledger),
  consuming the reservation; the delivered value (line prices less the share of the order
  discount) is stored on the delivery and drives team results and the customer's delivered value.
- **Visibility:** Team Leaders and Sales Reps see only their own team's deliveries, and only orders
  that were ever given to their team. Office/Admin manage everything; Inventory views. Office can
  also record an outcome phoned in by a team. Sales Reps can't open team management.
- Dashboard: deliveries today (to deliver / delivered / not delivered / value), vehicles on the
  road, in maintenance, documents expiring, and orders waiting for a team. Menu: new
  **Deliveries** item; Teams & Vehicles is live.
- Order screens: delivery history on the order page, Assign / Send again / Change team / Take
  back buttons, Failed and Partly delivered tabs; out-for-delivery orders can't be cancelled.

**Data:** `vehicles`, `teams`, `team_members`, `team_areas`, `deliveries`, `delivery_items`
(product name/unit snapshots); enums `vehicle_status`, `team_member_role`, `delivery_status`;
sequence `delivery_seq`. Partial unique indexes: one active delivery per order, one leader per
team, one team per employee and per vehicle. Migration `0004_delivery`.
**Screens:** `/teams` (+ `new`, `[id]`, `[id]/edit`), `/vehicles` (+ `new`, `[id]`,
`[id]/edit`), `/deliveries`, `/deliveries/today`, `/deliveries/assign`, `/deliveries/[id]`.
**Permissions:** `delivery.view`, `delivery.manage`, `delivery.update` (own team).

**Verification (13 Dec 2026):** automated browser run on a throwaway local database — 59 of 59
checks passed, zero browser console errors. Covered plate normalisation and duplicates, expiry
warnings, the one-team-per-person rule (including a forged form submission), bulk and single
assignment, take back, change team, team scoping for leaders and reps, start run / end trip and
vehicle status, partial delivery with exact stock and reservation numbers, failed delivery keeping
its reservation and being re-sent, the delivered value, team results, the phone layouts and the
audit log.

**Implementation notes for later parts**
- ~~Delivered stock leaves the warehouse~~ — done in Part 6: loaded deliveries now deduct the
  vehicle's stock; only deliveries that were never loaded still come from the warehouse.
- `RESERVING_STATUSES` now includes `out_for_delivery` and `failed`.
- Per-person results are "outcomes recorded by"; per-rep sales value comes from POS (Part 7).

---

### Part 6 — Vehicle Stock: Loading, Transfers & Returns ✅

**Status:** Done (13 Dec 2026) — migrations `0004_delivery` **and** `0005_vehicle_stock` must be
applied to Neon with `npm run db:migrate` before deploying.

**Delivers**
- **Vehicle stock** per vehicle (`vehicle_stock`) with its own ledger (`vehicle_stock_movements`:
  loaded, order delivered, sold, returned, returned damaged, count difference), the same
  lock-check-update-append design as the warehouse. The database refuses negative stock and
  "reserved > on hand". `/vehicles/[id]/stock` shows what's on board — on board, held for orders,
  free to sell, value — and every movement.
- **Order goods travel with their reservation.** Loading an order's goods releases its warehouse
  reservation and holds the same quantity as "for orders" on the vehicle, so POS (Part 7) can
  only sell the free part. Delivering a loaded order deducts the **vehicle** (fixing the
  double-count noted in Part 5); deliveries that were never loaded still come from the warehouse.
- **Loading request** (`/transfers/new`, phone-friendly): the team leader's assigned, unloaded
  deliveries for the day are added automatically (fixed quantities) plus extra stock to sell
  (scan/search, showing free warehouse stock). **Inventory approves** (`/transfers/[id]`) and can
  change the extra quantities (shortages against free warehouse stock are highlighted), add a
  note, or reject with a reason; the team can cancel while pending. Approval moves the stock
  warehouse → vehicle in one transaction (`transfer_out` / `load`), marks the deliveries
  "Loaded", and notes it on each order's timeline. Orders the office moved away meanwhile are
  left out. Printable loading sheet with a checked column and signatures. `LOAD-00001`.
- **End-of-day return** (`/returns/new`): only after every delivery has an outcome; everything on
  the vehicle comes back. The team declares good and damaged quantities per product (differences
  flagged live). **Inventory counts** (`/returns/[id]`): expected = what the system says is on
  the vehicle (loaded − delivered − sold), counted good + damaged, live difference, responsible
  person (defaults to the team leader). Posting empties the vehicle, puts good stock back in the
  warehouse and damaged stock into damaged stock, records each difference as a **discrepancy**,
  and re-reserves warehouse stock for failed orders whose goods were on board (partially, with a
  note, if goods went missing). One open return per vehicle. Printable return sheet. `RET-00001`.
- **Discrepancies** (`/returns/discrepancies`): open/resolved lists with the open shortage value;
  resolve a shortage as **written off** (reason required), **charged to employee**, or **found
  later** (stock goes back into the warehouse); a surplus as **accepted**. Value at average cost.
  `DSC-00001`.
- **Daily vehicle report** (`/vehicles/[id]/daily-report?date=`): per product opening, loaded,
  delivered, sold (POS, Part 7), returned, damaged, difference, closing; deliveries with outcomes
  and value; discrepancies; loadings and returns; shortage value; cash collected (Part 8).
  Printable.
- **Guards:** a loaded order can't be taken back, moved, re-sent or cancelled until its goods come
  back with the return; a vehicle with stock on board can't be deactivated, swapped out of its
  team, or have its team deactivated; a vehicle with a return waiting can't be loaded; a vehicle
  in maintenance can't be loaded.
- **Screens updated:** Today's run shows "Loaded" per delivery, prompts to request loading, links
  to stock on board and the end-of-day return; delivery, order, vehicle and team pages show the
  loaded state and link to vehicle stock; dashboard card for pending loadings, returns to check
  and open discrepancies. Menu: **Vehicle Stock** is live (Loading · Returns · Discrepancies).

**Data:** `vehicle_stock`, `vehicle_stock_movements`, `stock_transfers`, `stock_transfer_items`
(order quantity, requested extra, approved extra), `stock_transfer_deliveries`,
`vehicle_returns`, `vehicle_return_items` (expected / declared / counted, good and damaged),
`stock_discrepancies`; `deliveries.on_vehicle` and `deliveries.loading_id`; enums
`vehicle_movement_type`, `discrepancy_resolution`; sequences `loading_seq`,
`vehicle_return_seq`, `discrepancy_seq`. Migration `0005_vehicle_stock`.
**Screens:** `/transfers`, `/transfers/new`, `/transfers/[id]`, `/returns`, `/returns/new`,
`/returns/[id]`, `/returns/discrepancies`, `/vehicles/[id]/stock`, `/vehicles/[id]/daily-report`.
**Permissions:** `transfers.request` (team leader, own team), `transfers.approve` and
`returns.manage` (Inventory, Admin). Sales reps can view their own vehicle's stock and report.

**Verification (13 Dec 2026):** automated browser run on a throwaway local database — 41 of 41
checks passed, zero browser console errors: request from a phone with the orders' quantities
prefilled, approval with a changed quantity, exact warehouse and vehicle balances after loading,
delivering, a partial delivery and a failed delivery (no double deduction), the guards, a
return with a damaged item and two shortages, warehouse/damaged/re-reserved balances after
posting, re-sending the failed order, resolving discrepancies (found later puts stock back),
the daily report figures, permissions for office / team leader / sales rep, and the audit log.
The Part 5 suite was re-run afterwards: 59 of 59 still pass.

**Implementation notes for later parts**
- POS sales (Part 7) must call `postVehicleMovement` (`lib/vehicle-stock.ts`) with type `sale`
  and a negative quantity; it already refuses to sell stock held for orders. Voids use
  `sale_void`. The daily report already has a Sold column fed by these movements.
- "Charged to employee" discrepancies record the person and value only; collecting the money
  belongs to Part 8 (cash hand-over).

---

### Part 7 — Field Sales POS (mobile responsive) ✅

**Status:** Done (13 Dec 2026) — migration `0006_pos` must be applied to Neon with
`npm run db:migrate` (after `0004` and `0005`) before deploying.

**Delivers**
- **Till** (`/pos`): phone-first — product tiles (photo, price, free quantity on the vehicle),
  search, and a cart bar at the bottom that opens the cart full screen; on tablets/desktops the
  cart sits beside the products. Sells from the user's team vehicle (an Admin who isn't in a
  team can pick any team's vehicle). The cart survives a reload or a locked screen (kept on the
  device per vehicle).
- **Barcode scanning:** hardware scanners type into the search box (Enter adds the item);
  **camera scanning** uses the browser's BarcodeDetector (Chrome/Android) with ZXing
  (`@zxing/browser` 0.2.1, loaded only when needed) for iPhone Safari; it stays open for several
  scans and ignores the same code for 1.5 s.
- **Cart & pricing:** quantity (±), unit price, line discount, sale discount. Same floor rule as
  orders — never below the product's lowest allowed price (no discount when none is set); the
  sale discount can't break the floor. Checked live and again on the server.
- **Authorised discounts:** the discount % is measured against the list price (so re-pricing
  counts). Above the **sales rep limit** (default 5%, Admin sets it at `/sales/settings`) the
  **team leader approves on the spot** by entering their own username and password on the
  rep's phone; wrong passwords count towards the normal sign-in lockout and are audited.
  Team leaders and admins approve their own. Each approval is stored (`discount_approvals`).
- **Stock:** only the vehicle's **free** stock can be sold (never what is held for orders); the
  sale locks the vehicle's product rows, re-checks, and posts `sale` movements in one
  transaction. Stock can't go negative. Selling stops while the vehicle's end-of-day return is
  being checked. Cost of goods (average cost) is stored per line for profit reports.
- **Customer & payment:** walk-in (optional name) or a registered customer (search by phone,
  name, shop); **cash** (cash received, quick amounts, change) or **on credit** (registered
  customer only — payments, credit limits and more methods arrive in Part 8).
- **Invoice & receipt:** gap-free `INV-2026-000001`; receipt screen with **58 mm / 80 mm
  thermal** and **A4** layouts (choice remembered on the device), print via the browser (or save
  as PDF), and **share** — the phone share sheet or a copied link to the customer's copy at
  `/r/<random token>`, which opens without signing in. Voided receipts are stamped VOID.
- **Void** (`/sales/[id]`): same day only, reason required, team leader approval (or self for a
  team leader/admin); the goods go back on the vehicle (`sale_void`). Not possible once the
  vehicle's return has been counted (that becomes a customer return in Part 8).
- **Sales** (`/sales`): filter by date (today by default), team, status, search; totals. Reps see
  their own sales, team leaders their team's, Office/Admin everything. Sale page: lines,
  discounts, payment, approval, cost and estimated profit (for those who may see costs), receipt
  link.
- **Elsewhere:** daily vehicle report shows POS sales (cash / credit) and the Sold column;
  team page shows POS sales per person (30 days); customer page lists their POS invoices;
  vehicle stock ledger links each sale; dashboard "Field sales" card. Menu: Field POS and
  **Sales** are live.

**Data:** `sales`, `sale_items`, `discount_approvals`, `app_settings`; enums `sale_status`,
`sale_payment_method`; sequence `invoice_seq`. Migration `0006_pos`.
**Screens:** `/pos`, `/pos/receipt/[id]`, `/sales`, `/sales/[id]`, `/sales/settings`, public
`/r/[token]`.
**Permissions:** `pos.use`, `discounts.authorize`, `sales.view`; discount limit: `users.manage`.

**Verification (13 Dec 2026):** automated browser run on a throwaway local database — 36 of 36
checks passed, zero browser console errors: only free vehicle stock offered, cart kept after a
reload, quantity / price-floor / no-discount / sale-discount rules, cash change, receipt numbers
and 58 mm print, exact vehicle balances after sale and void (warehouse untouched), the discount
limit setting, approval refused with a wrong password and granted by the team leader, credit
sale to a customer, the public receipt link without sign-in, rep vs team-leader voiding, sales
scoping, the daily report, customer page, dashboard and audit log. The Part 5 (59/59) and
Part 6 (41/41) suites were re-run afterwards and still pass.
Two bugs found and fixed along the way: the cart was rendered twice (duplicate inputs/ids), and
a modal left open on a page Next.js keeps mounted in the background blocked the next page —
fixed for every dialog in `components/ui/dialog.tsx`.

**Implementation notes for later parts**
- Part 8: cash sales already store `cash_received` / `change_given`; create the matching
  payment records (or treat `payment_method = 'cash'` sales as paid) and add credit-sale
  balances to the customer's outstanding amount and credit-limit check. Customer returns of
  older sales (not voidable) belong there too.
- Part 9: `sale_items.unit_cost` and `sales.cost_total` give profit per product/team/period.

---

### Part 8 — Payment Management ✅

**Status:** Done (14 Dec 2026) — migration `0007_payments` must be applied to Neon with
`npm run db:migrate` (after `0004`–`0006`). It also back-fills a payment record for every cash POS
sale made before Part 8.

**Delivers**
- **Methods:** cash, bank transfer, card, cheque, and on account (credit). Cash and card are
  confirmed at once; **bank transfers and cheques wait for the office to verify** them (confirm
  or reject with a reason). Bank, reference, cheque number/date and a **photo of the slip /
  cheque** (resized on the phone) are kept with the payment. `PAY-00001`.
- **Customer balance** = POS invoices + value handed over on deliveries − goods returned −
  confirmed payments + money refunded (worked out from the documents, never stored). Unverified
  payments are shown separately and don't count until confirmed.
- **Allocations & partial payments:** each payment is allocated to invoices / delivered orders
  (oldest first, editable); anything not allocated stays as an **advance** that the office can
  allocate later or refund. Each invoice and order shows Paid / Partly paid / Unpaid /
  Awaiting verification, its payments and returns.
- **Credit limit enforced:** POS — anything put on account must keep the customer within their
  limit (cash-only customers must pay in full); the till shows what the customer owes and how
  much credit is left. Delivery — the team records what was collected (cash / card / cheque /
  nothing); the screen shows the minimum to collect and the server refuses less. The customer
  row is locked while checking so two sales can't both slip under the limit.
- **POS:** Cash (change), Card (amount + approval code) or On account, and part payment with
  "put the rest on the account"; receipts show what was paid and what went on account. Voiding a
  sale voids its till payment — refused once that cash has been handed over or if later payments
  exist (refund instead).
- **Record payment** (`/payments/new`): office (at the office) or a collector (in the field);
  customer search, open documents with what is due, method details, slip photo, allocation.
  **Payment page:** verify / reject, allocate the advance, refund the advance, void (Admin, for
  mistakes — not once its cash was received in a hand-over), printable payment receipt.
- **Cash hand-over** (`/cash-handovers`): every cash payment taken outside the office stays "in
  hand" with its collector until handed over. The collector hands over (amount, note); the office
  counts and confirms — the **difference** is recorded and needs a note; nobody confirms their own.
  The office sees who still holds field cash and since when. Printable. `HND-00001`.
- **Returns & refunds** (Admin, `/refunds`): from an invoice or delivered order — quantities back
  (never more than bought minus earlier returns), valued at the net price actually charged, back
  into the warehouse as sellable or **damaged** stock (`customer_return`); money paid back (cash /
  bank transfer) up to what the customer then overpaid, the rest reduces what they owe. From a
  payment — refund an unused advance. `RFD-00001`.
- **Customer statement** (`/customers/[id]/statement`): opening balance, every invoice, delivery,
  payment, return and refund with a running balance, closing balance (CR when in credit), payments
  awaiting verification listed separately; printable A4.
- **Elsewhere:** customer page account card (owes / in credit, limit, credit available, awaiting
  verification, unpaid documents, record payment, statement); payment panel on invoices and
  orders; daily vehicle report shows cash and other money collected; dashboard Payments card
  (received today, to verify, hand-overs to count, cash still in the field, total owed by
  customers). Menu: **Payments** is live (Payments · Cash hand-overs · Returns & refunds).

**Data:** `payments`, `payment_allocations`, `refunds`, `refund_items`, `cash_handovers`;
`sales.paid_at_sale` and `card` added to `sale_payment_method`; enums `payment_method`,
`payment_status`, `payment_source`, `handover_status`; sequences `payment_seq`, `refund_seq`,
`handover_seq`. Migration `0007_payments` (with back-fill).
**Screens:** `/payments`, `/payments/new`, `/payments/[id]`, `/cash-handovers`,
`/cash-handovers/[id]`, `/refunds`, `/refunds/new`, `/customers/[id]/statement`.
**Permissions:** `payments.view` (office/admin: everything), `payments.collect` (team leader /
rep: their own collections; team leaders also their team's), `payments.manage` (record at the
office, verify, allocate, confirm hand-overs), `refunds.manage` (Admin: returns, refunds, void).

**Verification (14 Dec 2026):** automated browser run on a throwaway local database — 32 of 32
checks passed, zero browser console errors: walk-in cash sale with payment, cash-only customer
refused on account, part cash + rest on account, credit-limit minimum at delivery, cheque
collected on delivery and verified, bank transfer requiring bank + reference, oldest-first
allocation with an advance, balances (owes → in credit → 0), invoice Paid state, statement lines,
order and closing balance, cash hand-over short by Rs 20 with a required note, void refused after
hand-over, return of a dented tin with the overpaid refund and stock back, advance refund capped at
the unused amount, permissions, dashboard, daily report and audit log. Parts 5 (59/59), 6 (41/41)
and 7 (36/36) were re-run afterwards and still pass.

**Bugs found and fixed:** Drizzle drops table names from columns written directly inside a
sub-select in a single-table query, so they silently bound to the wrong table. Fixed with
`col()` (`lib/db/sql.ts`) — this also fixed three earlier screens that always showed 0: customers
per area (Areas), lines per goods-received note and lines per adjustment. Use `col()` for every
column inside a sub-select from now on.

**Implementation notes for later parts**
- Part 9: receivables aging can use `customerDocuments()` (oldest-first, with due amounts);
  collections by method from `payments`; refunds and hand-over differences from their tables;
  profit = sales `total − cost_total` and deliveries' delivered value against average cost.
- Part 10 notifications: payment awaiting verification, cash hand-over waiting, credit limit
  refusals are natural alert sources.

#### Change request — Installment plans ✅

**Status:** Done (21 Dec 2026) — migration `0009_installments` must be applied to Neon with
`npm run db:migrate`.

**Delivers**
- **Set up a plan** (Office / Admin, `payments.manage`) from the invoice or delivered-order page
  ("Pay in installments"): number of installments (2–36), weekly / every 2 weeks / monthly, first
  due date → an equal split (whole rupees, the last one takes the remainder) that can be edited
  date by date and amount by amount. The installments must add up to exactly what is still due
  (unverified bank transfers / cheques are left out). One running plan per document. `INS-00001`.
- **Credit limit unchanged:** the debt already passed the credit-limit check when the goods went
  out (POS on account / delivery), so a plan doesn't change the customer's balance or limit.
- **Progress is worked out, never stored:** paid off = plan amount − (still due + awaiting
  verification) on the document, so every confirmed payment (and goods returned) ticks the
  installments off in order. Each installment shows Paid / Partly paid / Due today / Overdue /
  Upcoming; the plan is On track / Overdue / Completed / Cancelled.
- **Invoice / order page:** plan card with paid, still to pay, next installment or overdue amount,
  progress bar and schedule; **Pay installment** opens Record payment with the amount due now
  filled in; Cancel plan (reason required — payments made stay). The Payment card now numbers the
  payments made and shows the balance left after each one.
- **Record payment:** each document with a plan shows "Installments 1/4 paid · Next: #2 …" or
  the overdue amount.
- **`/payments/installments`** (new tab under Payments): running / overdue / completed / cancelled
  / all, search, tiles (running plans, overdue value, still to collect, completed).
- **Customer page:** the Account card lists running plans; **dashboard** Payments card links to
  overdue plans.

**Data:** `installment_plans`, `installment_plan_items`; enums `installment_frequency`,
`installment_plan_status`; sequence `installment_plan_seq`. Audit actions `installment.create`,
`installment.cancel`.

**Verification (21 Dec 2026):** browser run on a throwaway seeded local database — 26 of 26
checks passed, zero console errors: schedule generation and editing, wrong total refused, plan
created, Pay installment pre-fills the amount, installment 1 marked paid after the payment,
balance-left list, list page and tabs, customer page, cancel and set up again, phone layout.
(The demo seed fails when run on a Monday — its story assumes Monday's delivery is in the past;
seed with the clock on another weekday.)

#### Change request — Vehicle loading summary report ✅

**Status:** Done (21 Dec 2026) — no migration.

- New report **Vehicle loading summary** (`/reports/vehicle-loading`, Sales section, next to the
  daily vehicle summary): every product loaded onto the vehicles on approved loadings in the
  chosen period (default today) — item, SKU, unit, for orders, extra stock, **quantity, unit price,
  total price** — and the loadings it includes. **No customer breakdown.** Filters: date range,
  vehicle, category. PDF / Excel / CSV export as every report.
- Value = quantity × the selling price when the vehicle was loaded (price history), before any
  customer discount.
- **Who sees it:** Admin, Office (all vehicles), Inventory, Team Leaders and the delivery team
  (sales reps) — the last two only their own team's loadings. Sales reps now get the Reports menu
  item (`delivery.update`); this is the only report their role opens.
- Verified in a browser on a seeded local database: 19 of 19 checks (office / team leader / sales
  rep scope, totals, vehicle filter, CSV and PDF export, other reports still refused for reps,
  phone width, no console errors).

---

### Part 9 — Reports & Export ✅

**Status:** Done (14 Dec 2026) — no new migration (reports read the existing tables). Neon still
needs `0004`–`0007` applied with `npm run db:migrate` if not done yet. New dependency: `pdfkit`.

**Delivers** — 17 reports at `/reports`, grouped Sales · Inventory · Delivery · Financial:
- **Sales:** *Sales summary* (POS vs delivered orders by day/week/month, discounts),
  *Sales by product* (or by category), *Sales by customer*, *Sales by team* (or by rep / area),
  *Daily vehicle summary* (per vehicle per day: POS sales, cash/other collected, deliveries).
- **Inventory:** *Stock on hand & value* (filter low / out of stock / damaged; cost columns only
  for users who may see cost), *Stock movements* (opening, in/out by type, closing),
  *Damaged stock* (damaged write-offs and damaged customer returns), *Slow-moving stock*
  (nothing sold in 30/60/90/180 days).
- **Delivery:** *Delivery performance* (per team or per day: delivered, partly, failed, still
  open, success rate, average time, value), *Failed deliveries* (by reason + list),
  *Orders by status*.
- **Financial:** *Collections* (by day/week/month, method or collector), *Receivables aging*
  (current / 1–30 / 31–60 / 61–90 / 90+ days, plus money awaiting verification), *Returns &
  refunds*, *Cash hand-overs* (differences), *Profit estimate* (revenue − cost − returns, by
  period, product, category or team).
- **Every report:** date range with quick presets (Today, 7 days, 30 days, this/last month, this
  year), report-specific filters (team, area, category, vehicle…), headline figures, a chart,
  the table(s) with totals, notes on how figures are worked out, and **Excel (.xlsx), CSV and
  PDF** downloads of exactly what is on screen. Works on a phone (tables scroll inside their card).
- **Sales figures** combine POS invoices (completed) and delivered orders (at the value handed
  over, on the delivery date). Revenue is after line and invoice/order discounts. Cost: POS uses
  the cost saved on the sale; deliveries use the product's average cost.

**Files:** `lib/reports/` (`core.ts` shared SQL and date helpers, `sales.ts`, `inventory.ts`,
`delivery.ts`, `financial.ts`, `index.ts` registry), `lib/reports/export/` (`xlsx.ts` — own
small writer, `csv.ts`, `pdf.ts` — A4 landscape), `components/report-chart.tsx`.
**Screens:** `/reports` hub, `/reports/[slug]`; downloads `/api/reports/[slug]?format=xlsx|csv|pdf`.
**Permissions:** `reports.view` plus the module permission (sales / inventory / delivery) decides
which reports a user sees; `reports.financial` (Admin) for the Financial section and Profit.
Team leaders only ever see their own team (the team filter is fixed for them). Sales reps have no
reports. Every download is written to the audit log (`report.export`).

**Verification (14 Dec 2026):** automated browser run on a throwaway local database with the
demo seed — 22 of 22 checks passed, zero browser console errors: all 17 reports render and
download in all three formats (51 files; every .xlsx is a valid workbook that openpyxl
opens), figures match the seed (sales 112,295 = POS 23,495 + delivered 88,800; receivables
46,615; collections 65,680, cash 28,360), filters, an empty range shows zeros, Office sees 12
reports and is refused Profit (page and download), Inventory sees 8, the team leader sees only
Malabe Route (screen and CSV agree), sales rep refused, logged-out download refused (401),
downloads audited. All 17 report pages checked at 390 px phone width with no sideways scrolling.

**Bugs found and fixed while testing:** totals rows crashed date columns (label moved);
receivables missed a customer whose only payment was an unverified cheque (now counted with an
"awaiting verification" column); PDF page footer created an empty extra page; Excel warned about
a missing default style; discount note was misleading; chart axis label overlapped the title;
the sales-summary page and its chart were wider than a phone screen.

**Implementation notes for Part 10**
- The dashboard can reuse `FACTS`/`factsWhere`, `period()` and the report queries in
  `lib/reports/*` for today / this-month sales, top products, team and vehicle performance,
  and `ReportChart` for its charts.

---

### Part 10 — Admin Dashboard, Notifications & Launch ✅

**Status:** Done (14 Dec 2026) — migration `0008_notifications` must be applied to Neon with
`npm run db:migrate` (together with `0004`–`0007` if they aren't applied yet). Launch steps are
in [DEPLOYMENT.md](DEPLOYMENT.md); staff training in [USER_GUIDE.md](USER_GUIDE.md).

**Delivers**
- **Live dashboard** for every role, built from what the person is responsible for (by
  permission, not role name), refreshing itself when a notification arrives and every minute:
  - **Figures:** sales today / this month (everyone's, the team's for a team leader, own for a
    rep — POS invoices plus delivered orders, the same numbers as the reports), collected today
    and this month, what customers owe; for Inventory: stock value, low and out of stock, items
    waiting for them; for teams: deliveries left today and cash to hand over.
  - **Charts:** sales over the last 30 days (POS vs delivered orders), orders by status, top
    products this month, team performance this month, vehicle performance this month (with
    money collected and today's sales).
  - **Waiting for you:** one list of everything that needs the person — adjustments, loading
    requests, returns to check, discrepancies, payments to verify, hand-overs to count, cash
    still in the field, orders waiting for a team, drafts to finish.
  - **Pending deliveries** (today's and overdue, the team's own for team members), low-stock
    list, and the existing module cards, recent activity and access summary.
- **Notifications (real-time, in-app):** new confirmed order (→ office/admin), orders assigned
  (→ the team's members), delivered / not delivered (→ office), low stock and out of stock
  (→ Inventory/Admin, when available stock crosses the alert level), stock adjustment to approve,
  loading requested (→ Inventory) / approved / rejected (→ the team), vehicle return to check,
  stock discrepancy (→ Admin and the team), payment collected in the field or awaiting
  verification (→ office), payment verified / rejected (→ the collector), cash hand-over
  submitted (→ office) / received (→ the collector).
  - Created in the same transaction as the event; targeted by role (via permission), user or
    team; never sent to the person who caused it; new accounts don't inherit old ones.
  - **Bell** in the header with unread count, the latest 15, mark all read; a toast pops up for
    each new one. **Notification centre** (`/notifications`): unread / group filters, mark read,
    pages; kept 90 days.
  - Delivered over **Server-Sent Events** (`/api/notifications/stream`): woken instantly in the
    same server process, re-checked every 30 s (multi-instance hosting), heartbeat every 20 s,
    reconnects every 5 minutes.
- **Launch:** customer and employee **spreadsheet import** (template, every row checked, problems
  shown and skipped, new areas created, Excel's dropped leading zeros fixed, day-first dates);
  public **health check** `/api/health`; deployment, backup/restore and go-live checklist
  ([DEPLOYMENT.md](DEPLOYMENT.md)); user guide by role ([USER_GUIDE.md](USER_GUIDE.md)); README.
  The demo seed now also creates realistic notifications.

**Data:** `notifications` (type, title, body, link, roles, user ids, team, actor), 
`notification_reads`. Migration `0008_notifications`.
**Screens:** `/dashboard` (full), `/notifications`, `/customers/import`, `/employees/import`;
`/api/notifications/stream`, `/api/health`.
**Permissions:** notifications follow existing permissions (no new ones); imports need
`customers.manage` / `employees.manage`.

**Verification (14 Dec 2026):** automated browser run on a throwaway local database with the
demo seed — 43 of 43 checks passed, zero browser console errors: dashboards for Admin, Office,
Inventory, Team leader and Sales rep show the right figures (sales Rs 112,295.00 this month =
the reports), charts and lists; the bell connects live; an order confirmed by the office pops
up on the admin's screen and the admin's dashboard updates without reloading; the person who
acted is not notified; an order assigned to Malabe Route reaches its team leader and sales rep
live but not the other team; opening a notification marks it read; Inventory sees low stock
but not payments; unread and group filters; mark all read; customer import (2 imported, a
repeated phone and a wrong type skipped, 2 areas created, leading zero restored) and employee
import (repeated NIC and bad phone skipped, 15/06/2025 read as 15 Jun 2025), both audited;
Office may import customers but not employees; health check public and ok; the stream refuses
signed-out users; dashboard, bell panel and notification centre fit a 390 px phone. Parts 5
(59/59), 6 (41/41), 7 (36/36), 8 (32/32) and 9 (22/22) were re-run afterwards and still pass.

**Fixed along the way:** the public receipt page (`/r/[token]`) logged a "current time during
prerender" error on the local database; it now reads at request time.

---

### Add-on — Vehicle loadings and returns retired ✅

**Status:** Done (27 Dec 2026). Migration `0021_retire_vehicle_stock` (one-time cleanup).

- `/transfers…`, `/returns…` and `/returns/discrepancies` redirect to `/vehicles`; "Vehicle Stock"
  left the menu, and loading / return links left the dashboard, Today's run and vehicle stock
  pages. Crews deliver ordered goods straight from the warehouse (deliveries already supported
  `onVehicle = false`). `transfers/stock-ui.tsx` stays (shared tiles/tabs used by other pages).
- The migration cancelled pending loadings and returns, moved stock still on vehicles (and any
  reservation held there) back to the warehouse with ledger rows on both sides, set
  `deliveries.on_vehicle = false`, wrote off open discrepancies, and logged it in the audit log.

### Add-on — No field POS; delivery bills (Total / Paid / Remaining) ✅

**Status:** Done (27 Dec 2026). Migration `0020_delivery_collected` (`deliveries.collected_amount`,
backfilled from the delivery payments).

- `/pos` redirects to `/deliveries/today`; "Field POS" left the menu, dashboard and Sales page.
  Old POS invoices/receipts stay under Sales.
- Recording a delivery stores what was paid then; the form shows Total / Paid now / Remaining and
  then opens `/deliveries/[id]/bill` — a 58 mm / 80 mm / A4 bill (`components/delivery-bill.tsx`,
  `lib/data/delivery-bill.ts`): lines × net price, order discount, TOTAL, Paid now (method),
  REMAINING, the customer's total balance.
- Shown everywhere it matters: delivery page (totals + Print bill), delivery lists (paid · left),
  trip report (deliveries Total/Paid/Remaining + totals; income shows paid vs on account),
  customers list (remaining with billed · paid), customer page (billed / paid to date, Delivery
  bills list linking to each bill).
- Fixed: the credit-limit check at delivery counted the delivery twice (it is marked delivered
  before the check) — `assertCreditLimit(…, alreadyCounted)`.

### Add-on — Trip report: crew, products, income & expenses ✅

**Status:** Done (26 Dec 2026). Migration `0019_trip_expenses`.

- `trip_expenses` (vehicle, expense_date, category food|fuel|other, description — required for
  other, amount > 0, who). Added by the vehicle's crew leader for today/yesterday
  (`canRecordTripExpenses`) or by delivery.manage for any past day; removed by the same people.
  Audit `trip.expense` / `trip.expense_delete`.
- Trip report (`/vehicles/[id]/daily-report?date=`): crew that day (`tripCrew` — crew joined by
  then or who sold that day, with roles), Products table (`tripProductSales`: sold = POS lines +
  delivered order lines incl. warehouse deliveries; price = actual average; total row), Income
  (POS sales + delivered value, after discounts), Expenses (by type, total), Total = income −
  expenses. Print (A4) has the same. Since 27 Dec 2026 the report is deliveries-only: no POS figures
  (income = delivered orders; products "sold" = delivered lines; crew counts deliveries recorded),
  no stock-movement table, and the top tiles are Route, Deliveries, Total, Paid, Remaining,
  Expenses, Total (income − expenses) and — only when there are any — Shortages.

### Add-on — Vehicles replace Teams (crews, route days, trips) ✅

**Status:** Done (26 Dec 2026). Migration `0018_vehicle_crews` (every vehicle without a team gets one,
named after its plate).

- The Teams page is gone: `/teams…` redirect to `/vehicles` (a team link opens its vehicle's crew);
  menu item "Vehicles". The `teams` table stays: each vehicle has exactly one team = its **crew**
  (`lib/crew.ts` `ensureVehicleTeam`, created with the vehicle; deactivating a vehicle frees its
  crew). So POS, stock requests, returns, payments and team-scoped logins work unchanged.
- Vehicle page: Crew card (`addCrewMember` / `setCrewRole` / `removeCrewMember`, one leader — a new
  leader demotes the old one), Route plan (route days from today, `removeRouteFromVehicle`), Trips
  (`vehicleTrips`: one row per working day — route, loaded qty, deliveries done/failed, delivered
  value, POS sales, collected, return status; links to the daily report, now titled "Trip" and
  showing the route).
- `assignRouteToVehicle(vehicle, route, date)` (routes.manage or delivery.manage): adds the day to
  the route if needed, replaces the route's vehicle that day, moves the vehicle off another route.
- Vehicles list: table by default, `?view=grid` cards; filters q / type / route=today|none / status.

### Add-on — Backorders (orders without enough stock) ✅

**Status:** Done (26 Dec 2026). Migration `0017_backorders`.

- `order_items.reserved_quantity`: what the warehouse holds for the line. Confirming reserves what is
  free (`reserveOrderLines`); `quantity − reserved_quantity` of a *confirmed* order is still to fill.
  Existing reserving orders were backfilled as fully reserved.
- Stock in: `postMovement` with a positive quantity calls `fillBackorders` (oldest confirmed order
  first, history note per order). Vehicle-return checks pass `fillBackorders: false` so the vehicle's
  undelivered orders get their goods back first, then fill. Cancel / edit release only what the
  order holds (`releaseOrderLines`) and hand freed stock to waiting orders.
- A confirmed order with anything to fill can't be assigned (server check + disabled on the board),
  so delivery/loading code still sees fully reserved orders only.
- UI: order page banner + "To fill" column; "Waiting for stock" badge in order lists; inventory page
  section, column and filter; report `backorders` (by product, by order). `invalidate("stock")`
  also expires `orders`.

### Add-on — Sales routes ✅

**Status:** Done (26 Dec 2026). Migration `0011_routes`.

**Delivers**
- **Routes section** (`/routes`, in the menu under Operations): every route as a card with its
  next visit and number of planned visits, team and leader, customer count and, for money roles,
  what its customers owe. Tiles: routes, running today, active customers on / not on a route (the
  latter links to `/customers?route=none`). A **route calendar** (month grid, `?month=YYYY-MM`)
  shows which routes run each day, with the month's visits listed below.
- **Route number** (change request 26 Dec 2026, migration `0013_route_numbers`): every route has a
  unique number (`routes.code`, case-insensitive) next to its name — suggested as the next `RT-###`,
  editable; existing routes were numbered RT-001… by age. Shown on cards, the route page, the
  calendar, the customer profile/list and pickers. In the New route form the visit calendar is
  optional: hidden behind **Add visit dates** (open automatically when editing a route that has visits).
- **Vehicle per route day** (change request 26 Dec 2026, migration `0015_route_visit_vehicles`):
  `route_visits.vehicle_id` (→ vehicles, set null). Picked per visit (today or later) in the visits
  list under the routes calendar and beside each upcoming visit on the route page; saves at once
  (`setVisitVehicle`). One route per vehicle per day: taken vehicles are disabled in the list, the
  action refuses, and a partial unique index (vehicle, date) backs it up. Cards show the next visit's
  vehicle. Visits keep their vehicle when the route's dates are edited; removing a day removes it.
- **Route vehicle** (change request 26 Dec 2026, migration `0016_route_vehicle`): `routes.vehicle_id`.
  Set from the route card or route page (`setRouteVehicle`); it is written into the route's visit days
  from today on that are empty or had the previous route vehicle (`applyRouteVehicle`), and new days
  start with it (`vehicleForNewDays`). Days where the vehicle is on another route stay empty, are
  named in the message and counted on the card; days set by hand are kept.
- **Visit dates on a calendar** (change request 26 Dec 2026, replaces weekdays): the route form has
  a month calendar to click the days a route runs; the route page has a **visit calendar** where
  managers click a day to add/remove a visit (saves at once, optimistic). Days before today are
  history: shown, never changed — the form only replaces visits from today on.
- **Add / edit / delete routes** (permission `routes.manage`, Admin only by default; grantable on
  Roles & Access): number, name (unique, any case), description, visit dates. No team field (removed
  26 Dec 2026; `routes.team_id` is left in the table unused). Deleting
  a route keeps its customers — they just become "not on a route".
- **Route page** (`/routes/<id>`): the stops in visiting order with phone, address, area, type,
  last order and balance. **New customer** opens the customer form with the route pre-selected and
  returns to the route; **Add existing customers** searches all customers (default: active ones on
  no route), ticks several, and appends them in tick order — customers on another route are moved
  and that route's stops close up. Move up/down, remove from route.
- **Customer profile** shows the route (link), stop "n of m", visit days and team, plus type &
  credit, who added the customer, code and order counts. The customer form has a **Sales route**
  field for `routes.manage` users; other users' edits never change a customer's route.
- **Customer list**: route filter (incl. "No route") and the route under each customer's area.

**Data:** `routes` (name, description, team → `teams` set null, created by); `route_visits`
(route → cascade, `visit_date`, PK route + date; migration `0012_route_visit_dates`, which turned
any saved weekdays into dates for the next 8 weeks and dropped `routes.visit_days`; max 730 dates
per route);
`customers.route_id` (→ routes, on delete set null) and `customers.route_stop` (1 = first).
One route per customer. Stop numbering locks the route row (`lib/routes.ts`: `lockRoute`,
`nextStop`, `renumberStops`). Areas are unchanged — orders and team coverage still use areas.
**Code:** `lib/data/routes.ts`, `app/(app)/routes/*`, `lib/route-labels.ts`. Audit actions
`route.create/update/delete/assign/remove` (calendar clicks log as `route.update`).

**Verification (26 Dec 2026):** typecheck, lint, production build; headless browser on a fresh
seeded local database (not Neon): create, duplicate-name refusal, assign 4 in order, reorder,
remove + renumber, new customer from route, profile, edit off route, list filter, rename, phone
width (390 px, no overflow), delete keeps customers — 20/20 checks passed. Re-run after the
calendar change: pick dates, past days locked, click-to-add on the route page persists, edit keeps
visits, route calendar + "running today" on the list — 27/27 passed; migration 0012 checked on a
copy of a 0011 database (Mon/Thu → 16 dates).

### Add-on — Unit barcodes & restocking ✅

**Status:** Done (25 Dec 2026). Migration `0010_unit_barcodes`.

**Delivers**
- **One barcode per stock unit.** Whenever countable stock enters the warehouse, the next free
  block of serial numbers is reserved for it (100 units → e.g. `000001 – 000100`). Serials come
  from one counter for the whole business, so blocks never overlap between products. Each serial
  prints as an EAN-13 in the GS1 in-store range: `21` + 10-digit serial + check digit
  (product in-store barcodes use `200…`; product barcodes in the `21…` range are refused).
  Measured units (kg, g, l, ml) get no unit barcodes.
- **Opening stock on `/products/new`** (roles with `inventory.manage`): quantity + optional unit
  cost. Saved as a posted GRN "Opening stock" in the same transaction, so it has a ledger row and
  its block of unit barcodes like any delivery.
- **Restocking = posting a goods receipt.** "Restock" on the product page opens
  `/inventory/receipts/new?product=<id>` with the product on it. Posting adds the stock (on hand
  and average cost update automatically) and gives each line a new block; earlier blocks are never
  changed. Drafts make no barcodes. Posted receipts show each line's range and print buttons, and
  the printed GRN lists the unit barcode numbers.
- **Restock history** on the product page: every posted receipt (date, GRN, supplier, quantity,
  unit cost for cost viewers) with its barcode range, newest first.
- **Label stock on hand:** for stock that arrived before unit barcodes (or by an adjustment) —
  capped at on hand and at stock that came in without codes, so codes never outnumber real units.
- **Printing:** `/products/labels?batch=<id>[,<id>…]&from=&to=` prints one unique label per unit
  (name, barcode, price, "No. 000042"); narrow the numbers to reprint some, or one. At most 1,000
  unit labels per print run.
- **Scanning:** a unit barcode finds its product in the scanner box, the product search, the
  inventory and order line pickers, and the POS (the till receives each product's ranges).

**Data:** `unit_barcode_batches` (product, first/last serial, quantity, source receipt / existing
stock, receipt + receipt line, who/when). Never updated or deleted. Allocation takes a table lock
(`lockUnitBarcodes`, always before stock-row locks) and the database refuses overlapping ranges
(exclusion constraint) and a second block for the same receipt line.
**Code:** `lib/unit-barcodes.ts` (format), `lib/receipts.ts` (posting), `allocateUnitBarcodes` in
`lib/inventory.ts`, `lib/data/unit-barcodes.ts`.

**Not tracked (by design, for now):** which individual unit was sold. Stock quantities stay on
the ledger as before; a unit barcode identifies the product and the delivery it came in.

**Verification (25 Dec 2026):** production build, headless browser on a throwaway local database:
opening stock 100 → `000001–000100`; a kg product gets none; next product `000101–000120`; restock
of 50 via GRN → `000121–000170` and on hand 150; lookups by unit code open the right product;
labelling more than the uncoded stock is refused; 50 labels with 50 different codes; single-label
reprint; audit entries; zero browser console errors.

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

Production deployment, backups and the launch checklist: see [DEPLOYMENT.md](DEPLOYMENT.md).

Database scripts: `npm run db:generate` (create a migration after editing `lib/db/schema.ts`),
`npm run db:migrate` (apply migrations to `DATABASE_URL`), `npm run db:seed` (demo data, see
below), `npm run db:studio`.

**Demo data:** `npm run db:seed` fills an **empty** database with a realistic demo: 17 products in
7 categories with stock received, 5 areas, 10 customers (with credit limits), 9 staff (7 logins,
password `Demo@12345`), 2 teams with vehicles plus a bike in maintenance, orders in every state
(delivered, partly delivered, today's run, waiting for a team, draft, cancelled), a loaded van
with POS sales (cash, card, part paid on account), payments (cash handed over, a cheque and a bank
transfer awaiting verification), a pending stock adjustment and a damage record.
- By default it seeds the **local** database (`.data/pglite`, or `PGLITE_DATA_DIR`) and ignores
  `DATABASE_URL`, so it can't touch Neon by accident.
- `npm run db:seed -- --remote` seeds the database in `DATABASE_URL` (run `db:migrate` first);
  remote logins must change the password at first sign-in.
- It refuses to run when products already exist, and runs in one transaction (all or nothing).
  To start over locally: stop the app, delete the local database folder, run `db:seed` again.

Local PGlite note: only one process can open the local database folder at a time. Stop
`npm run dev` before running `db:migrate` / `db:studio` against the local database.
