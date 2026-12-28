# Chathuranga ERP — Deployment, Launch & Handover

For the person who deploys and looks after the system. Staff instructions are in
[USER_GUIDE.md](USER_GUIDE.md); scope and build history are in [PROJECT_PLAN.md](PROJECT_PLAN.md).

---

## 1. What runs where

| Piece | Production | Local development |
|---|---|---|
| App | Next.js 16 (Node.js 20+) — `npm run build` then `npm start` | `npm run dev` |
| Database | PostgreSQL — **Neon** (set `DATABASE_URL`) | Embedded PGlite in `.data/pglite` (no setup) |
| Files (product photos, bank slips) | Stored **inside the database** (`files` table) | same |
| Live notifications | Server-Sent Events from `/api/notifications/stream` | same |

There is no other service to run: no Redis, no file bucket, no email server. Backing up the
database backs up everything.

**Hosting.** Any host that runs a Node.js server works (a small VPS, Render, Railway, or
Vercel). Notes:
- Live updates keep one connection open per visible browser tab (a tab in the background for a
  minute disconnects and catches up when shown). The server closes each connection after 14
  minutes and the browser reconnects at once.
- **No polling.** Pages update only when data changes: every Server Action that changes data
  pushes a `change` event to open tabs, and the dashboard re-renders then (from the cache). An
  idle app sends the database no queries at all, so Neon can scale to zero and stop billing
  compute.
- Run **one** server instance. With several, set `LIVE_POLL_SECONDS=30` so notifications from
  another instance arrive (one small query every 30 s while tabs are open); data changes made on
  another instance show at the next page load.
- PGlite is for development only. Production must have `DATABASE_URL`.

---

## 2. Environment variables

Set these on the host (and in `.env.local` on the machine you run migrations from — that file
is git-ignored and must never be committed).

| Variable | Required | Value |
|---|---|---|
| `DATABASE_URL` | **yes** | Neon connection string, e.g. `postgresql://USER:PASSWORD@HOST/neondb?sslmode=verify-full&channel_binding=require` |
| `INITIAL_ADMIN_USERNAME` | first start only | Login name of the first administrator (default `admin`) |
| `INITIAL_ADMIN_PASSWORD` | first start only | A strong temporary password. The admin must change it at first sign-in. Remove it after launch. |
| `NODE_ENV` | set by the host | `production` (turns on secure cookies and HSTS) |
| `LIVE_POLL_SECONDS` | no | Only with several server instances: how often (seconds, ≥ 5) to check for notifications made on another instance. Default off. |

The first administrator is created automatically only when the database has **no users at
all**. In production, if `INITIAL_ADMIN_PASSWORD` is empty, no account is created and the log
says so.

---

## 3. Production database (Neon)

1. Create a Neon project in the region closest to Sri Lanka (Singapore, `ap-southeast-1`).
2. Copy the connection string into `DATABASE_URL`.
3. From a computer with the code, apply every migration:

   ```bash
   npm install
   npm run db:migrate      # reads DATABASE_URL from .env.local
   ```

   Migrations are applied in order; running it again is safe (already-applied migrations are
   skipped). **The app also does this by itself:** the first time a server process connects, it
   applies any migration the database hasn't recorded (one transaction, under an advisory lock, so
   several instances starting together are fine). Set `AUTO_MIGRATE=false` to turn that off and use
   only `npm run db:migrate`.

   Each migration is checked by its own timestamp (`lib/db/migrate.ts`), not drizzle's "newest
   recorded" rule — so a newer migration recorded by another project sharing the database can't
   make this app skip its own. To see what is applied: `npx tsx scripts/db-status.ts` (read-only).

   | Migration | Part | Adds |
   |---|---|---|
   | 0000_init | 1 | employees, logins, sessions, audit log, files |
   | 0001_products | 2 | categories, products, prices |
   | 0002_inventory | 3 | warehouse stock, receipts, adjustments, damage |
   | 0003_orders | 4 | areas, customers, orders |
   | 0004_delivery | 5 | vehicles, teams, deliveries |
   | 0005_vehicle_stock | 6 | loadings, vehicle stock, returns, discrepancies |
   | 0006_pos | 7 | POS sales, discount approvals, settings |
   | 0007_payments | 8 | payments, allocations, refunds, cash hand-overs (back-fills POS cash payments) |
   | 0008_notifications | 10 | notifications, notification reads |

4. `npm run db:seed` only creates the first admin account (no demo data). The app does the same on
   first start, so production doesn't need it; with `--remote` it requires `INITIAL_ADMIN_PASSWORD`.

---

## 4. Deploying

```bash
npm ci
npm run build
npm start              # listens on port 3000 (PORT=xxxx to change)
```

**Railway (Docker).** The repo has a `Dockerfile` and `railway.json`, so Railway builds the
container by itself:
1. New project → Deploy from GitHub repo → pick this repository (and the branch to deploy).
2. Service → Variables: `DATABASE_URL` (Neon), and for the first start `INITIAL_ADMIN_USERNAME` /
   `INITIAL_ADMIN_PASSWORD`. Optional: `NEXT_PUBLIC_BUSINESS_ADDRESS` / `_PHONE` / `_EMAIL` (baked in
   at build time — redeploy after changing them). Don't set `PORT`; Railway provides it.
3. Settings → Networking → Generate Domain (HTTPS is included).
Railway checks `/api/health` before switching traffic to a new deploy. Migrations run on the first
connection. Keep **one replica**: the app's cache is per process (see section 1).
The image build never connects to `DATABASE_URL`; to try it locally:
`docker build -t chathuranga-erp . && docker run -p 3000:3000 -e DATABASE_URL=... chathuranga-erp`.

Put it behind HTTPS (the host's certificate, or a reverse proxy such as Caddy/Nginx). If a
reverse proxy is used, disable response buffering for `/api/notifications/stream`
(Nginx: `proxy_buffering off;` — the app also sends `X-Accel-Buffering: no`).

**Health check:** `GET /api/health` → `200 {"status":"ok","database":"ok"}` when the app can
reach the database, `503` when it can't. Railway uses it only while deploying. It needs no login
and reveals nothing else. Each call runs one database query, so an outside uptime monitor keeps
Neon awake: if you add one, check every 30–60 minutes, not every 5.

---

## 5. Backups and restore

Everything — records and uploaded photos — is in the PostgreSQL database.

1. **Neon point-in-time restore (automatic).** Neon keeps a history of every change and can
   restore the database to any moment within the plan's history window (check the window on
   the Neon plan in use; paid plans keep 7 days or more). Restore = create a branch at a past
   time in the Neon console, check it, then make it the main branch or point `DATABASE_URL`
   at it.
2. **Weekly offline copy (recommended).** Install the PostgreSQL client tools on an office
   computer (the same major version as the Neon database, or newer — shown in the Neon
   console) and run, once a week:

   ```bash
   pg_dump "<DATABASE_URL>" --format=custom --no-owner --file chathuranga-YYYY-MM-DD.dump
   ```

   Keep the last 8 copies somewhere other than that computer (e.g. Google Drive). Each copy is
   a complete backup.
3. **Restoring a dump** into an empty database:

   ```bash
   pg_restore --no-owner --dbname "<NEW_DATABASE_URL>" chathuranga-YYYY-MM-DD.dump
   ```

   Then point `DATABASE_URL` at it and restart the app.
4. **Test a restore once a month** into a spare Neon branch, and sign in to it: a backup that
   has never been restored is not yet a backup.

---

## 6. Launch checklist

Do these in order on launch day.

1. **Database & app**
   - [ ] Neon project created, `DATABASE_URL` set on the host.
   - [ ] `npm run db:migrate` applied (0000–0008).
   - [ ] App deployed over HTTPS; `/api/health` returns `ok`.
   - [ ] First admin signs in with `INITIAL_ADMIN_PASSWORD`, sets a new password, then
         `INITIAL_ADMIN_PASSWORD` is removed from the host.
2. **Settings and master data** (signed in as Admin)
   - [ ] POS discount limit (`Sales → Discount limit`): how much a sales rep may discount
         without the team leader's approval.
   - [ ] **Products**: `Products → Import` from the client's price list (categories are created
         from the file). Check prices, alert levels and barcodes.
   - [ ] **Opening stock**: `Inventory → Stock take` (count what is on the shelves) or
         `Inventory → Goods received → Receive goods` (with purchase costs), so stock and
         average cost start correct.
   - [ ] **Customers**: `Customers → Import` (areas are created from the file). Set credit
         limits — 0 means cash only.
   - [ ] **Employees**: `Employees → Import`.
   - [ ] **Logins**: open each employee who uses the system → *Create login* → choose the role.
         Hand each person their temporary password privately; they set their own at first
         sign-in.
   - [ ] **Vehicles and teams**: `Teams & Vehicles` — add vehicles (insurance and licence
         expiry dates), create the teams with leader, reps and their areas.
3. **Dry run** (one morning, real staff, real devices)
   - [ ] Office takes an order by phone → assigns a team → the team leader gets the
         notification on their phone.
   - [ ] Team leader requests loading → Inventory approves → van is loaded.
   - [ ] Team delivers, sells on the POS, collects cash and a cheque.
   - [ ] End of day: vehicle return checked, cash handed over and counted, cheque verified.
   - [ ] Admin checks the dashboard and downloads the day's reports.
4. **After go-live**
   - [ ] Uptime monitor on `/api/health`.
   - [ ] First weekly backup taken and stored off-site.
   - [ ] Bug-fix support period (2 months) starts on the go-live date.

---

## 7. Security notes

- Every page and action checks the signed-in user's permission on the server; the menu only
  hides what a role can't use. Roles and their permissions are in `lib/auth/permissions.ts`
  and visible to admins under *Roles & Access*.
- Passwords are hashed (scrypt); an account locks for 15 minutes after 5 failed sign-ins;
  a session ends after 7 days without use and can be signed out per device.
- Every change to stock, money, users and settings is in the **audit log** with who, when and
  from which device; report downloads are logged too.
- Security headers (HSTS, frame denial, no-sniff, referrer policy) are sent on every page.
- Deactivate (don't delete) people who leave: *Employees → the person → Disable login* (or
  *Deactivate* the employee). Their history stays intact and they are signed out everywhere.

---

## 8. Day-to-day maintenance

| Task | How |
|---|---|
| Update the app | `git pull`, `npm ci`, `npm run build`, restart (new migrations apply on start; or run `npm run db:migrate` first) |
| Check it's healthy | `/api/health`; the host's logs |
| Old notifications | Removed automatically after 90 days |
| Someone forgot their password | Admin → Employees → the person → *Reset password* (gives a one-time temporary password) |
| Locked account | Unlocks by itself after 15 minutes, or Admin → *Unlock* |
| Wrong stock count | Inventory → *Stock adjustment* (needs approval) — never edit the database by hand |

---

## 9. Handover contents

- Source code (this repository) and its history.
- `docs/PROJECT_PLAN.md` — scope, every part's features, data and verification.
- `docs/DEPLOYMENT.md` — this document.
- `docs/USER_GUIDE.md` — training guide for each role.
- Database migrations in `drizzle/`; first-admin seed `scripts/seed.ts`.
- Accounts to hand over: Neon project, hosting account, domain — owned by the client, with the
  developer added as a member during the support period.
