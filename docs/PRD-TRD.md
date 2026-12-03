# MORIHIX HMS — Product & Technical Reference Document (PRD & TRD)

**Platform Owner:** MORIHIX PRIVATE LIMITED  
**Domain Architecture:** `hms.morix.com` / `hms.morihix.com` (Client tenant subdomains: `<slug>.hms.morix.com` & path `/<slug>`)

## 1. Tech Stack
- **Frontend:** Next.js (App Router), React, TypeScript, Tailwind CSS, TanStack Query, Socket.IO Client, PWA (`manifest.json` + `/sw.js`), WebUSB ESC/POS client (`lib/local-printer.ts`).
- **Backend:** NestJS, TypeScript, Prisma ORM, PostgreSQL, Socket.IO WebSockets, Helmet, Throttler (`AppThrottlerGuard`), Zod / class-validator DTOs.
- **Shared:** `@restrocore/types` (business types, module permissions, tax regimes, RBAC defaults).

## 2. Multi-Tenant SaaS & Subdomain Architecture
- Each property (`Restaurant`) has a unique `slug`, `businessType` (`HOTEL`, `RESORT`, `CAFE`, `RESTAURANT`, `HOTEL_RESTAURANT`, `HOTEL_CAFE_RESTAURANT`), and `enabledModules`.
- `frontend/middleware.ts` rewrites `<slug>.hms.morix.com` and `<slug>.hms.morihix.com` root/login requests to `/<slug>` while isolating tenant data via `restaurantId` + `branchId` scoped JWTs and `BranchAccessGuard`.

## 3. RBAC & Security
- **Stateless Authentication:** JWT + HttpOnly `restrocore_session` cookie (no in-memory session lock-in; horizontally scalable across multiple API instances).
- **Role-Based Access Control:** `Users`, `Roles`, `Permissions`, `RolePermission` tables.
  - `OWNER` / `SUPERADMIN`: full property access, bill deletion (`orders.delete`), staff/role management.
  - `RECEPTIONIST`: Front Desk, Room Allotment, Guest ID/Documents, Check-in/Check-out, Billing.
  - `WAITER`: Tables, POS Order Entry, Guest Requests (2-step Approve -> Resolve with 10s/25s/30s SLA).
  - `KITCHEN`: KDS Ticket Queue, KOT status updates.
  - `CASHIER`: Billing, Payments, Day-End Cash/Ledger.
  - `HOUSEKEEPING`: Room Cleaning & Maintenance statuses.
- **Security Controls:**
  - `Helmet` security headers + strict CORS allowlist (`common/cors.ts`).
  - `AppThrottlerGuard` (300 req/min/IP; per-account login throttling with `trust proxy` enabled).
  - Parameterized Prisma queries (SQLi-safe), HTML-escaped receipt/KOT templates (XSS-safe), strict Zod validation.
  - No secrets in Git; CI enforces secret-file rejection on every push to `main`.

## 4. Database Reliability, Transactions & Backups
- Critical mutations (order creation, KOT claiming, payments, inventory deductions, loyalty redemptions) use Prisma `$transaction` and atomic conditional updates (`updateMany` with `printedCount: 0` / status guards) plus idempotency keys.
- **Backups:** Automated and on-demand encrypted backups via `BackupModule` (`Settings -> Backup`) and `pg_dump` cron on the database host.

## 5. Scalability & Cost Optimization
- TanStack Query `staleTime` caching on frontend + bounded `TtlCache` on backend hot reads.
- `app.enableShutdownHooks()` ensures graceful Prisma & WebSocket teardown during zero-downtime deploys.
