# Chathuranga ERP — User Guide

A short guide for everyone who uses the system, for the training session and to keep at
hand afterwards. Each person only sees the menu items for their own job, so you can skip the
sections that aren't yours.

- [1. Everyone](#1-everyone)
- [2. Office (call center, payments)](#2-office-call-center-payments)
- [3. Inventory](#3-inventory)
- [4. Team leader](#4-team-leader)
- [5. Sales rep](#5-sales-rep)
- [6. Admin](#6-admin)
- [7. The daily routine at a glance](#7-the-daily-routine-at-a-glance)
- [8. Questions people ask](#8-questions-people-ask)

---

## 1. Everyone

### Signing in
- Open the system's web address on a computer or phone and sign in with the username and
  temporary password you were given.
- The first time, you must choose your own password (at least 8 characters, with at least
  one letter and one number). Nobody else — not even the admin — can see it.
- After 5 wrong passwords the account locks for 15 minutes. Ask the admin if you forgot your
  password; they give you a new temporary one.
- **My profile & security** (top-right menu) shows where you are signed in. Sign out a lost
  phone from there.

### The dashboard
The first page after signing in. It shows what matters for **your** job and updates by
itself — no need to refresh:
- **Figures** at the top (sales, money collected, stock, deliveries left…). Click one to see
  the details.
- **Waiting for you** — approvals, checks and money that need your action. Each line opens the
  right screen. "All clear" means nothing is waiting.
- **Pending deliveries**, **charts** (sales of the last 30 days, top products, teams and
  vehicles) and your recent activity.

### Notifications (the bell 🔔)
- The bell at the top shows how many new notifications you have. New ones also pop up in the
  corner while you work — for example *"New order — assign a team"*, *"Order assigned to your
  team"*, *"Loading request"*, *"Cheque to verify"*, *"Red Raw Rice is running low"*.
- Click a notification to go straight to it; it is then marked as read. **Mark all read**
  clears the count.
- **Notifications** in the menu lists everything from the last 90 days, with filters (Unread,
  Orders, Deliveries, Stock, Vehicle stock, Payments).
- You only receive what concerns your job or your team, and never about something you did
  yourself.

### Good habits
- Use your own login only. Everything is recorded under your name in the audit log.
- Don't share passwords or leave a signed-in computer unattended — sign out from the top-right
  menu.

---

## 2. Office (call center, payments)

### Take a phone order
1. **Orders → Take an order** (or **New order**). Search the customer by phone number —
   however it is typed. New caller? Add them from the same screen.
2. Add products (search by name, code or barcode), quantities and any discount within the
   allowed price.
3. Choose the delivery date and check the address.
4. **Confirm order** reserves the stock. If you aren't sure yet, save it as a **draft** (no
   stock reserved) and confirm later.

The people who assign teams get a notification for every confirmed order.

### Assign orders to a delivery team
1. **Deliveries → Assign orders**. All confirmed orders waiting for a team are listed.
2. Choose the team and the day. *Select its areas* ticks the orders in that team's areas.
3. **Assign**. The team leader and the team's reps are notified on their phones.

If a delivery fails, you get a notification with the reason. Open the order and send it again
with a team, or cancel it.

### Customers
- **Customers → New customer**: phone number (must be unique), shop name, area, type
  (retail/wholesale) and **credit limit** — 0 means cash only.
- The customer page shows what they owe, their credit left, unpaid invoices and orders, and
  **Statement of account** (printable).

### Payments
- **Payments → Record payment** for money received at the office or by bank: choose the
  customer, method (cash, bank transfer, card, cheque), amount and — for transfers and
  cheques — bank, reference/cheque number and a photo of the slip. Allocate it to the oldest
  invoices (suggested automatically); anything left stays as an advance.
- **Bank transfers and cheques must be verified**. When a notification says *"… to verify"*,
  check it against the bank statement, then open it and **Confirm** — or **Reject** with the
  reason (for example a bounced cheque). Until confirmed, it doesn't reduce what the customer
  owes.
- **Cash hand-overs**: field staff hand over the cash they collected. Count it, enter the amount
  and confirm. If it doesn't match, write a note — the difference is recorded. You can't
  confirm your own hand-over.

### Reports
**Reports** → choose a report → pick the dates (or *Today*, *This month*…) → **Show**.
Download as **Excel, CSV or PDF**.

---

## 3. Inventory

### Receive goods from a supplier
**Inventory → Goods received → Receive goods**: supplier, invoice number, products, quantities
and purchase costs. **Post** to add the stock (the average cost is updated).

### Correct the stock
- **Adjustments** for lost, expired or found items (approved by Inventory/Admin before stock
  changes). The approvers get a notification.
- **Damaged** to move stock to the damaged shelf, then dispose of it or restore it.
- **Stock take** to count everything and correct the differences in one go.

### Low stock
Each product has an **alert level**. When available stock drops to it — or runs out — you
get a notification, the Inventory menu shows a red count, and the dashboard lists the
products. Reorder before it runs out.

### Vehicle loading (morning)
1. A team leader's **loading request** arrives as a notification: *"… asks to load …"*.
2. Open it from **Vehicle Stock → Loading**. Check the quantities (you can reduce extras),
   then **approve** — the stock moves from the warehouse onto the vehicle and the team is
   notified. Or **reject** with a reason.

### Vehicle returns (evening)
1. The team declares what it brings back: notification *"… returned its vehicle stock — count
   and check"*.
2. **Vehicle Stock → Returns** → open it, **count** good and damaged items and post. The stock
   goes back to the warehouse.
3. Any difference becomes a **discrepancy** (with its value) for the person responsible; Admin
   is notified and decides how to settle it under **Discrepancies**.

---

## 4. Team leader

Works best on a phone. The menu (☰) is at the top left.

### Morning
1. Notification: *"Orders assigned to your team"*. **Deliveries → Today's run** shows them.
2. **Vehicle Stock → Request loading**: the orders' goods are added automatically; add extra
   stock to sell from the van. Inventory is notified; you're notified when it's approved.
3. **Start run** when you leave.

### At each customer
- Open the delivery → enter what was handed over → the receiver's name → how they paid (cash,
  card, cheque, or nothing / on account) → **Confirm delivered** (or **Confirm partial
  delivery**). The system tells you the minimum to collect if the customer is near their
  credit limit.
- Couldn't deliver? **Not delivered** with the reason. The goods stay on the van.

### Selling from the van — Field POS
1. **Field POS** → search or scan products (camera barcode scanner) → choose the customer, or
   *Sell to a walk-in customer*.
2. **Charge**: cash (change is calculated), card, or on account — or part now, the rest on
   account. A rep's discount above the limit needs your approval on the spot (your password
   on their phone).
3. Print the receipt or share the receipt link with the customer.

### End of the day
1. **End-of-day return**: declare the good and damaged stock you bring back. Inventory counts it.
2. **Payments → Cash hand-overs → My cash in hand**: hand over the cash you collected. The
   office counts it; you're notified when it's received and whether it matched.

---

## 5. Sales rep

Same phone screens as the team leader, for your own work:
- **Field POS** to sell from the van (discounts above your limit need the team leader).
- **Deliveries → Today's run** for your team's deliveries.
- **Payments → Record payment** for money collected in the field, and **Cash hand-overs → My
  cash in hand** at the end of the day.
- Your dashboard shows **your** sales today and this month, deliveries left, and the cash you
  still hold.

---

## 6. Admin

Everything above, plus:
- **Employees**: add people (or **Import** a spreadsheet), then **Create login** on each
  person's page to give system access with a role. **Reset password**, **Unlock**, **Disable
  login** when someone leaves (never delete — their history stays).
- **Roles & Access**: what each role may do.
- **Audit Log**: every sign-in and every change — who, what, when, from which device.
- **Returns & refunds** (under Payments): goods returned by customers, money paid back.
- **Financial reports**: collections, receivables aging, refunds, cash hand-over differences,
  profit estimate.
- **Discrepancies**: decide how vehicle stock differences are settled.
- **Imports** for the first setup: **Products → Import**, **Customers → Import**, **Employees →
  Import**. Download the template, fill it in Excel, save as CSV, upload. Every row is
  checked first; rows with problems are shown and skipped.

---

## 7. The daily routine at a glance

| When | Who | What |
|---|---|---|
| All day | Office | Take orders, confirm them |
| Afternoon / evening | Office | Assign tomorrow's orders to teams |
| Morning | Team leaders | Request loading |
| Morning | Inventory | Approve loadings |
| During the day | Teams | Deliver, sell on the POS, collect money |
| During the day | Office | Verify bank transfers and cheques |
| Evening | Teams | End-of-day return, hand over cash |
| Evening | Inventory | Count and check returns |
| Evening | Office | Count and confirm cash hand-overs |
| Any time | Admin | Dashboard, reports, discrepancies |

---

## 8. Questions people ask

**I didn't get a notification.** Notifications go to the people whose job it concerns, never
to the person who did the action. Check **Notifications** in the menu. If the bell shows
nothing for a long time, refresh the page — it reconnects by itself, but a refresh never hurts.

**Can I use it on my phone?** Yes — every screen works on a phone. Add it to the home screen
from the browser menu for quick access.

**The system says "not enough stock".** Someone else's order or a loading already reserved it.
Check the product in Inventory; reduce the quantity or ask Inventory.

**The customer is over their credit limit.** They must pay at least the amount shown, or the
admin raises the limit on the customer page.

**I made a mistake on a sale or payment.** Sales and payments can be voided by the right
person (it's recorded in the audit log); returned goods go through **Returns & refunds**. Ask
the admin.

**Where do I get help?** Contact HelaDigi Solutions — bug fixes are included for two months
after go-live.
