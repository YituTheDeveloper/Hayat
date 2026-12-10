# Hayat Hospital People Operations

Annual leave, professional credentials, account access and employee data management for Hayat Hospital.

## Workspace

- `apps/web` — Next.js employee and HR portal
- `apps/api` — NestJS REST API, authentication, business rules and RBAC
- `apps/worker` — separate `pg-boss` process for accrual, leave deductions and expiration jobs
- `packages/database` — PostgreSQL schema and Drizzle migrations
- `packages/ethiopian-calendar` — shared Ethiopian/Gregorian conversion and date rules
- `packages/shared` — shared roles, policy types and leave calculations

The worker uses Neon PostgreSQL for its queue and scheduled work. No Docker or Redis service is used. Certificate PDFs and images (up to 10 MB each) are stored as private binary data in Neon by default and downloaded through authenticated API routes. Cloudflare R2 is also supported by setting `CERTIFICATE_STORAGE_BACKEND=R2` and supplying valid R2 credentials; R2 downloads use short-lived signed URLs.

## Local setup

1. Use Node.js `26.14.0` (the repository pins it in `.nvmrc`) and pnpm `11.25.0`.
2. Copy `.env.example` to `.env`; fill in the Neon direct and pooled URLs. R2 credentials are only required if `CERTIFICATE_STORAGE_BACKEND=R2`. Keep `.env` private.
3. Install packages with `pnpm install`.
4. Apply database migrations with `pnpm db:migrate`.
5. Set `INITIAL_SUPER_ADMIN_ID` (e.g. `HH/SUPER/001`) and a six-digit numeric `INITIAL_SUPER_ADMIN_PASSWORD`, then run `pnpm db:seed`. Admin passwords are exactly six digits. The seed never changes an existing account’s password.
6. Start the portal, API and worker together with `pnpm dev`.

To wipe all application data and reseed with the current ID scheme, run `pnpm db:reset` (refuses to run in production), then `pnpm db:seed` and optionally `pnpm db:seed:demo`.

For additional synthetic employee scenarios, set `SEED_SCENARIO_DATA=YES` and run `pnpm db:seed:scenarios` against a non-production database. The script adds historical service lengths, employment statuses, leave allocations, test credentials, and employee/department-head accounts. New test accounts use password `246810`; the script prints the login IDs it creates. It is idempotent and refuses to run when `NODE_ENV` or `APP_ENV` is `production`.

## IDs and logins

Every person has one immutable `HH/<ROLE>/<number>` identifier: employees get `HH/EMP/001`, `HH/EMP/002`… assigned automatically and sequentially at registration or import; administrator accounts use `HH/HR/…` and `HH/SUPER/…` prefixes suggested by the system. Employee and department-head accounts sign in with their employee ID; administrators sign in with their assigned Login ID.

The API runs at `http://localhost:4000`, the portal at `http://localhost:3000`, and API documentation at `http://localhost:4000/api/v1/docs`.

## Initial policy defaults

The seed activates the progressive annual entitlement schedule (16 days after year 1, 17 after year 2, 18 after year 3, then one more per completed year), a three-Ethiopian-year inclusive expiration period, Saturday and Sunday rest days, and Department → HR → Final approval. A Super Admin can change configurable settings after the hospital confirms its policy. Confirm the entitlement schedule, expiration framework, rest days, holidays and approval stages with hospital managers before production use.

The employee import preview supports `.xlsx` and `.csv`. Import Employees first; then preview and reconcile Historical Allocations by `employee_id` and service year. Invalid rows block commits, duplicate records are rejected, and imports never overwrite employee data.
