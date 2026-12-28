# Chathuranga Marketing & Distribution ERP

Web system for a distribution business: products and warehouse stock, call-center orders,
delivery teams and vehicles, vehicle loading and returns, mobile field-sales POS, payments
and cash hand-overs, reports (Excel / CSV / PDF), a live dashboard and in-app notifications.

Next.js 16 · PostgreSQL (Neon in production, embedded PGlite for development) · Drizzle ORM.

## Start locally

```bash
npm install
npm run dev            # http://localhost:3000 — creates the local database on first request
npm run db:seed        # optional: create the first admin in the LOCAL database without opening the app
```

Sign in as `admin` / `Admin@12345` and choose a new password.

## Documents

| Document | For |
|---|---|
| [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) | Scope, the 10 build parts, data, permissions and how each part was verified |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Production setup, environment, migrations, backups, launch checklist, handover |
| [docs/USER_GUIDE.md](docs/USER_GUIDE.md) | Staff training guide by role |

## Scripts

| Command | Does |
|---|---|
| `npm run dev` / `npm run build` / `npm start` | Develop / build / run in production |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` (or the local database) |
| `npm run db:generate` | Create a migration after changing `lib/db/schema.ts` |
| `npm run db:seed` | First admin account only, no demo data (local database only unless `--remote`) |
| `npm run lint` | ESLint |
