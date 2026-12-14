# Restaurant OS

A restaurant platform for the US market: an SEO-friendly customer website, a Shopify-style admin, and live kitchen and pickup screens. The demo restaurant is the fictional **Lumen Kitchen** in Austin, TX.

> **Status: Phases 1–2 of 6 are done** (staff auth + menu management; customer website + online pickup ordering).
> The KDS, live order updates, reservations, QR ordering and reports are **not built yet**. See [docs/01-architecture.md](docs/01-architecture.md) §5 for the phase plan and [docs/02-design-direction.md](docs/02-design-direction.md) for the design.

## What Phase 1 includes

| Area | Built |
|---|---|
| Database | Supabase Postgres schema for locations, hours, closures, staff, the full menu (categories, items, modifier groups, combos, time-based prices), audit log and rate limits. Row-level security on every table |
| Auth | Invite-only staff accounts (Supabase Auth). Roles: Owner, Manager, Chef, Waiter, Cashier. **TOTP two-step verification is required for Owner and Manager**, enforced in the database. Password reset. Deactivated staff are locked out at once |
| Menu admin | Item list with search and filters, inline sold-out toggle, **bulk actions** (availability, move, % price change with rounding, delete), drag-to-reorder. Item editor with photo upload, allergens (9 major US allergens), dietary tags, calories, prep station, tax-exempt flag, and an ordered list of modifier groups. Categories (reorder, hide, daily time windows). Modifier groups and options. Happy-hour / time-based prices. **CSV export and import** (dry run first, then one transaction) |
| Staff admin | Invite by email, change roles, remove or restore access |
| Tests (Phase 1) | 28 unit tests (money, slugs, schedules incl. DST and overnight windows, pricing, CSV, redirect guard) and 26 database tests (RLS role matrix, MFA rule, constraints, every RPC, audit trail) |

## What Phase 2 includes

| Area | Built |
|---|---|
| Customer site | Home (hero, favorites, happy hour, hours, directions), full menu with sticky category bar, one page per dish, live "Open now" status. GSAP motion (off with reduced motion). Cached pages refreshed instantly by admin edits |
| SEO | JSON-LD `Restaurant`, `Menu`/`MenuSection`/`MenuItem` with offers, `BreadcrumbList`; per-page metadata and canonicals; `sitemap.xml`, `robots.txt` |
| Ordering | Bag (stored in the browser), item sheet with modifiers and required choices, checkout with ASAP or scheduled pickup inside opening hours, US sales tax, optional service charge, tips (card only) |
| Payments | Stripe Payment Element (card, Apple Pay, Google Pay) or pay at the counter. Webhook is the source of truth for "paid", idempotent by event id. Works without Stripe keys (counter only) |
| After ordering | Daily order numbers (#1, #2…), confirmation email via Resend (logged when not configured), private tracking page that refreshes itself |
| Security | Server recomputes every price from the database; orders can only be inserted by the server (service-role function); the browser's total must match or checkout stops; tracking tokens are 128-bit with only a hash stored; checkout is rate-limited |
| Tests | +21 unit tests (tax, tips, happy-hour pricing, selection errors, opening hours, overnight shifts, pickup slots) and +8 database tests (order numbers, permissions, totals checks, paid-once, webhook dedupe, tracking privacy) |

### Payments setup (optional)

1. In the Stripe dashboard (test mode), copy the publishable and secret keys into `.env.local`.
2. Locally: `stripe listen --forward-to localhost:3000/api/stripe/webhook` and copy the `whsec_…` it prints into `STRIPE_WEBHOOK_SECRET`. (Even without it, the order page confirms the payment with Stripe when the guest returns.)
3. In production: add a webhook endpoint `https://YOUR-SITE/api/stripe/webhook` for `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`.
4. Test card: `4242 4242 4242 4242`, any future date, any CVC.

Online ordering settings live in the location's `settings` JSON: `onlineOrdering` (true/false), `pickupLeadMinutes` (default 20), `slotIntervalMinutes` (15), `pickupHorizonHours` (24). An admin screen for these comes in Phase 6.

## Stack

Next.js 16 (App Router, Cache Components, Server Actions), React 19, TypeScript, Tailwind CSS 4, Supabase (Postgres, Auth, Storage; Realtime in Phase 3), Zod 4, dnd-kit, Vitest. GSAP, Stripe and Resend are installed for Phases 2-3.

## Setup

Requirements: Node 22.12+ and a free [Supabase](https://supabase.com) project. **Docker is not needed.**

### 1. Install

```bash
npm install
cp .env.example .env.local
```

### 2. Create the Supabase project

1. Create a project on supabase.com (Free plan). Pick a US region close to the restaurant.
2. Fill in `.env.local` from **Project Settings → API Keys**: the project URL, the **publishable** key, and the **secret** key.
3. Link the CLI and apply the schema and demo data:

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase db push --include-seed
```

4. Push the auth settings in `supabase/config.jsonc` (sign-ups off, TOTP MFA on, 12-character passwords). Before you run this, set `site_url` and `additional_redirect_urls` in that file to your real URLs:

```bash
npx supabase config push
```

   Or set the same things by hand under **Authentication → Sign In / Providers** and **Authentication → Multi-Factor**.

5. Under **Authentication → Emails**, point the **Invite user** and **Reset password** templates at the confirm route:

```
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/auth/set-password
{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/auth/set-password
```

### 3. Create the first owner

```bash
npm run seed:staff -- --email you@example.com --name "Your Name" --role owner
# or one demo account per role (fictional .test emails):
npm run seed:staff -- --demo
```

Passwords are generated and printed **once**. The first time an owner or manager signs in, they scan a QR code with an authenticator app.

### 4. Run

```bash
npm run dev        # http://localhost:3000 → "Staff sign in" → /admin
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | All tests (unit + database) |
| `npm run test:unit` | Pure TypeScript domain tests |
| `npm run test:db` | Starts a throwaway PostgreSQL (`embedded-postgres`, no Docker), applies a small Supabase shim + every migration + seed, then tests RLS and SQL functions |
| `npm run typecheck` / `lint` | TypeScript and ESLint |
| `npm run seed:staff` | Create staff logins (see above) |
| `npm run db:push` | Apply migrations to the linked project |
| `npm run db:types` | Regenerate `src/types/database.ts` from the linked project |

## Project layout

```
supabase/migrations/    SQL: schema, RLS, RPCs (source of truth for rules that must hold under concurrency)
supabase/seed.sql       Fictional demo restaurant + menu
src/domain/             Pure TS business logic (money, pricing, schedules, CSV); no I/O, fully unit-tested
src/server/             server-only: auth guard (DAL), Server Actions, queries, rate limiting
src/lib/                Supabase clients, env validation, Zod schemas shared by client and server
src/app/admin/(shell)/  Admin pages (menu, staff, overview)
src/app/login, auth/    Sign-in, email link confirmation, set password; admin/mfa = TOTP
src/proxy.ts            Next 16 proxy: refreshes the session, sends signed-out /admin visits to /login
tests/unit, tests/db    Vitest projects
```

## Security notes

- **Authorization lives in the database.** Every table has RLS. `app.can(location, roles…)` checks the *live* staff row (so deactivation takes effect immediately) and requires `aal2` (MFA) for owners and managers. Server Actions check roles too, but RLS is the final guard.
- **Validation** runs twice with the same Zod schemas (form, then server), and DB check constraints back it up. Raw database errors are never shown to users.
- **Secret key** (`SUPABASE_SECRET_KEY`) is used server-side only, for invites, rate limits and the seed script. It is never sent to the browser.
- **Rate limits**: Supabase Auth limits sign-in per IP. Sign-in calls Supabase from the browser so it sees the real IP. Invites are limited to 20 per owner per hour (Postgres-backed, no extra service).
- **CSV**: imports are size-capped, fully validated and atomic. Exports neutralize formula cells (`=`, `+`, `-`, `@`) against spreadsheet injection.
- **Redirects**: post-login `next=` only accepts same-site paths.
- **Audit log**: menu, staff and location changes record who changed what, with before and after values.
- **Payments** (Phase 2): Stripe Payment Element only. Card data never touches this app.

## Free-tier notes

See [docs/01-architecture.md §8](docs/01-architecture.md). The important ones:

- **Vercel Hobby is for non-commercial use only.** Use it for development and demos. A live restaurant needs Pro or another host.
- **Supabase Free pauses a project after about a week of inactivity and has no backups.** A backup job is planned. Use Pro for production.
- **Images are resized in the browser** to 640 px and 1600 px WebP before upload, so no paid image transformation is needed.
- `NEXT_PUBLIC_*` variables are inlined at **build** time. Set them before `npm run build`.

## Known limitations (Phase 1)

- Photos uploaded and then discarded without saving the item stay in Storage (small cost, no harm). A cleanup job is planned.
- Combos are items with "choose a side / drink" modifier groups. There is no separate combo pricing engine yet.
- `src/types/database.ts` is hand-written in the generated format until a project is linked (`npm run db:types`).
- Card orders whose payment is abandoned stay "pending" (never shown to the kitchen); a cleanup job comes with Phase 3.
- The tracking page refreshes every 15 seconds; push updates via Supabase Realtime come in Phase 3.
- Seeded dishes have no photos; upload them in the admin and the site picks them up.
- Security headers (CSP, HSTS) are planned for Phase 6.
