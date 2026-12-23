# Himalaya Cold Storage ERP

A complete potato cold storage management system for Indian cold storage businesses. It covers farmers, digital potato bonds, truck loading, releases, gate movements, sheds and chambers, packet-level inventory, billing, receipts, farmer loans, finance, seasons, workforce, users and reports.

![Operations dashboard](docs/screenshots/dashboard.png)

The app runs locally with an embedded PostgreSQL database (PGlite). You can switch to a hosted Neon PostgreSQL database later by setting one environment variable.

## Quick start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

On the first run the app creates `.data/pglite`, applies the migrations in `drizzle/` and loads realistic demo data. This takes about 20–30 seconds. Data stays on disk between restarts.

### Demo accounts

All demo accounts use the password `Admin@123`.

| Role | Email |
| --- | --- |
| Super Admin | `admin@himalayacold.in` |
| Administrator | `administrator@himalayacold.in` |
| Manager | `manager@himalayacold.in` |
| Accountant | `accounts@himalayacold.in` |
| Gate Operator | `gate@himalayacold.in` |
| Warehouse Supervisor | `supervisor@himalayacold.in` |
| Loading Operator | `loading@himalayacold.in` |
| Unloading Operator | `unloading@himalayacold.in` |

Set `SEED_ADMIN_PASSWORD` before the first run to use a different password for the seeded accounts. On the login page you can click a role button to fill the demo credentials.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server on `0.0.0.0:3000`. |
| `npm run build` | Create a production build. |
| `npm run start` | Start the production server. |
| `npm run typecheck` | Run the TypeScript compiler without emitting files. |
| `npm run db:generate` | Generate a new Drizzle migration from `src/db/schema.ts`. |
| `npm run db:migrate` | Apply migrations to the database in `DATABASE_URL` (Neon). |
| `npm run db:seed` | Seed the database. Safe to run on an empty database. |
| `npm run db:reset` | Delete the local `.data/pglite` database. The next start reseeds it. |
| `npm run cf:build` | Build the Cloudflare Worker bundle with OpenNext. |
| `npm run cf:preview` | Preview the Worker build locally. |
| `npm run cf:deploy` | Deploy the Worker build to Cloudflare. |

## Environment variables

Copy `.env.example` to `.env.local` only if you need to change defaults.

| Variable | When it is needed | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Production / cloud database | Leave empty for local PGlite. Set a Neon PostgreSQL connection string to use Neon. Run `npm run db:migrate` once before the first start. |
| `AUTH_SECRET` | Production | Long random string for Auth.js session encryption. A local development fallback is used when it is empty. |
| `AUTH_TRUST_HOST` | Production behind HTTPS | Set to `true`. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Production uploads | When set, uploads go to Cloudinary. Without them, files are saved under `public/uploads` (local use only). |
| `SEED_ADMIN_PASSWORD` | Optional | Password for seeded demo users. Default is `Admin@123`. |

## Modules

- **Dashboard** — live storage occupancy, today's loading and unloading, collections, dues, loan portfolio, six-month and 14-day charts, shed utilisation and recent activity tables. All figures come from the database.
- **Farmers** — registration, profile, address and bank details, bonds, invoices, payments, loans, ledger, storage locations and activity history.
- **Potato bonds** — season-wise bond numbering, QR code, advance payments, automatic invoice and deposit receipt, edit and cancel rules, printable bond PDF.
- **Loading** — truck loads into sheds, chambers and floor locations. Each packet gets a unique code and QR code. Loading and labour charges are added to the invoice.
- **Unloading and release** — partial or full release of packets in loading order. Bond status changes automatically; the bond closes when stock reaches zero.
- **Gate and trucks** — entry, exit and gate pass register with printable gate passes and an automatic truck register.
- **Sheds and chambers** — shed, chamber and floor/row locations with live packet and weight occupancy. Capacity limits are enforced on the server.
- **Packet inventory** — packet register, QR verification, movement history, transfers and damaged/missing marking.
- **Billing and payments** — invoices, extra charges, payments against invoices or on account, numbering, receipts, thermal and A4 PDFs.
- **Receipts** — every deposit, payment, advance and loan receipt in one list with reprints.
- **Farmer loans** — simple, compound monthly and flat interest; repayments, waivers and automatic closure. Interest accrues from the disbursement date.
- **Finance** — income and expenses, category breakdown, collections by method and net position. Payments, salaries and paid labour wages post automatically.
- **Reports** — 15 reports with date and season filters, on-screen view, Excel export and A4 landscape PDF export.
- **Workforce** — employees, daily attendance, monthly salary payments, labourers, work records and wage payments.
- **Users and roles** — eight roles, permission matrix and audit log. Permissions are checked against the database on every API request.
- **Settings** — company profile, GSTIN, PAN, default tax rate and bond terms used on printed documents.

## Business rules enforced by the server

- Every stock movement runs in a database transaction with row locks. Packet records, the inventory movement ledger, bond counters and shed occupancy update together.
- Loading cannot exceed the bond quantity or shed/chamber capacity.
- Releases take the oldest stored packets first. The bond becomes `partially_released` or `fully_released` automatically.
- Damaged or missing packets leave stock and reduce the bond balance.
- Bond cancellation is blocked after loading or after any payment is received.
- A season with packets still in storage cannot be closed.
- Payments update the invoice, farmer ledger, income records and receipt together.
- One salary payment is allowed per employee per month. Every salary and paid labour wage creates an expense voucher.
- Loan interest is computed from transactions. A fully settled loan closes automatically.
- The last active Super Admin cannot be deactivated or demoted.
- Sign-in attempts are rate limited. Passwords are stored as bcrypt hashes.
- All important create, update, payment, release, cancellation and user actions are written to the audit log.

## Architecture

- **Framework:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Shadcn-style components built on Radix UI, Recharts, TanStack Table, React Hook Form and Zod.
- **Data:** Drizzle ORM with 35 normalized tables. Local mode uses PGlite in `.data/pglite`. Cloud mode uses Neon serverless PostgreSQL.
- **Auth:** Auth.js v5 credentials provider with JWT sessions. Role permissions are loaded fresh from the database for each API call.
- **API:** one authenticated REST router at `src/app/api/[...path]/route.ts` that dispatches to route modules under `src/server/routes/`.
- **Documents:** `pdf-lib` for bond, invoice, receipt (A4 and thermal), gate pass and report PDFs. `exceljs` for Excel reports. `qrcode` for bond and packet QR images.
- **Theme:** light and dark modes, desktop sidebar, mobile drawer, global search and in-app notifications.

Key folders:

```
src/app/(erp)/          Module pages
src/app/login/          Sign-in screen
src/components/         UI, shared and layout components
src/db/                 Schema, connection, migrations, seed
src/server/routes/      REST handlers
src/server/services/    Transactional business logic
src/server/queries/     Dashboard and report queries
src/server/exports/     PDF and Excel builders
drizzle/                SQL migrations
```

## Data storage: local and cloud

### Local (default)

Leave `DATABASE_URL` empty. The app uses embedded PostgreSQL at `.data/pglite`. No database account or internet connection is needed. Back up the `.data` folder to keep your data.

### Neon PostgreSQL

1. Create a Neon project and copy its pooled connection string.
2. Set `DATABASE_URL` in `.env.local` or in your hosting environment.
3. Run `npm run db:migrate` once to create the tables.
4. Start the app. If the database is empty, the seed runs automatically.

## Deployment

### Cloudflare Workers (OpenNext)

`wrangler.jsonc` and `open-next.config.ts` are included.

1. Set Worker secrets: `AUTH_SECRET`, `DATABASE_URL` (Neon), and Cloudinary keys if needed. You can use `npx wrangler secret put <NAME>`.
2. Run `npm run cf:build`.
3. Run `npx wrangler deploy` or `npm run cf:deploy`.

PGlite uses the local file system and does not persist on Workers. Use Neon PostgreSQL for any deployed environment.

### GitHub Actions

`.github/workflows/ci.yml` runs on pushes and pull requests to `main`:

- **Typecheck and build** — installs from the lockfile, runs `npm run typecheck` and `npm run build`.
- **Deploy to Cloudflare Workers** — runs on pushes to `main`. It applies database migrations, builds with OpenNext and deploys the Worker. It is skipped when `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` or `DATABASE_URL` (Neon connection string for migrations) repository secrets are not set.

Add those repository secrets to enable the deploy job. Also set `AUTH_SECRET`, `DATABASE_URL` and any Cloudinary keys as Worker secrets in Cloudflare, because the Worker reads its own environment at runtime.

## Notes

- PDFs use the standard Helvetica font, so the rupee sign is printed as `Rs.` on PDF documents. Screens use the rupee symbol.
- Dates and times are shown in India Standard Time (`Asia/Kolkata`).
- Uploaded files use Cloudinary when credentials exist. Otherwise they are stored in `public/uploads`. On Workers, configure Cloudinary because the local file system is not persistent.
