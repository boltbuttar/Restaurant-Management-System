# Restaurant OS

A restaurant platform for the US market: an SEO-friendly customer website, a Shopify-style admin, and live kitchen and pickup screens. The demo restaurant is the fictional **Lumen Kitchen** in Austin, TX.

> **Status: all 6 phases are built, and a demo runs at https://lumen-kitchen.vercel.app** (Vercel + Supabase through the Vercel Marketplace). Stripe and Resend are not connected there yet: do a test card order and a test email after adding their keys.
> See [docs/01-architecture.md](docs/01-architecture.md) for how it fits together and [docs/02-design-direction.md](docs/02-design-direction.md) for the design.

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
| After ordering | Daily order numbers (#1, #2…), confirmation email via Resend (logged when not configured), private tracking page |
| Security | Server recomputes every price from the database; orders can only be inserted by the server (service-role function); the browser's total must match or checkout stops; tracking tokens are 128-bit with only a hash stored; checkout is rate-limited |
| Tests | +21 unit tests (tax, tips, happy-hour pricing, selection errors, opening hours, overnight shifts, pickup slots) and +8 database tests (order numbers, permissions, totals checks, paid-once, webhook dedupe, tracking privacy) |

### Payments setup (optional)

1. In the Stripe dashboard (test mode), copy the publishable and secret keys into `.env.local`.
2. Locally: `stripe listen --forward-to localhost:3000/api/stripe/webhook` and copy the `whsec_…` it prints into `STRIPE_WEBHOOK_SECRET`. (Even without it, the order page confirms the payment with Stripe when the guest returns.)
3. In production: add a webhook endpoint `https://YOUR-SITE/api/stripe/webhook` for `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`.
4. Test card: `4242 4242 4242 4242`, any future date, any CVC.

Pickup times, tax and the on/off switch are under **Admin → Settings → Orders & tax**.

## What Phase 3 includes

| Area | Built |
|---|---|
| Order lifecycle | New → Accepted → Preparing → Ready → Picked up / Served, plus Cancelled and a kitchen "recall". Enforced in Postgres (`transition_order`) with role, payment and state checks under a row lock; every step is logged with who did it |
| Kitchen screen `/kitchen` | Staff only. Tickets by stage, per-item check-off, station filter, timers that turn amber then red at `lateOrderMinutes`, scheduled orders held until it's time to cook, optional chime, screen stays awake, clear warning when the connection drops |
| Pickup board `/board` | Public TV view: order numbers only, never names. Numbers slide from Preparing to Ready (no motion with reduced motion) |
| Live updates | Supabase Realtime Broadcast from database triggers. Staff channel is private (RLS); guests get an unguessable per-order topic. Messages only say "something changed"; screens refetch from Postgres, with timed polling as a fallback |
| Orders admin `/admin/orders` | Search, views, take payment, move forward, cancel with a reason. Cancelling a paid card order refunds it in full through Stripe |
| Email | "Your order is ready", at most once per order |
| Cleanup job | Cancels card orders left unpaid for an hour (cancels the Stripe payment first) |

Who can do what: **kitchen** (chef) accepts, starts, finishes and recalls; **front** (waiter, cashier) accepts, takes payment, hands over, and can cancel unpaid orders before cooking starts; **managers and owners** can do everything.

### Phase 3 setup

1. Apply the new migration: `npx supabase db push`.
2. In Supabase, open **Realtime → Settings** and leave **Allow public access** on: the pickup board and guest tracking use public channels.
3. Stripe webhook: add the `charge.refunded` event.
4. Set `CRON_SECRET` to a long random string. `vercel.json` runs the cleanup once a day (the most Vercel Hobby allows). To run it every 15 minutes for free, enable the `pg_cron` and `pg_net` extensions in Supabase, then run this in the SQL editor:

```sql
select vault.create_secret('YOUR-CRON-SECRET', 'cron_secret');
select cron.schedule('cleanup-orders', '*/15 * * * *', $$
  select net.http_get(
    url := 'https://YOUR-SITE/api/cron/cleanup',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')))
$$);
```

## What Phase 4 includes

| Area | Built |
|---|---|
| Booking page `/reserve` | Party size, day and live free times (refreshed every 30 seconds). Static, indexable page with `ReserveAction` structured data |
| No double booking | Postgres refuses overlapping bookings on a table (`EXCLUDE` constraint). Booking also runs under a lock that picks the smallest table that fits. Tested with 12 simultaneous requests |
| Choose a table | After picking a time, guests see your real floor plan as a dining room and tap the table they want, or let the app choose. Only free tables of the right size can be picked. Staff see "guest's choice" on the booking |
| Rules | Opening hours, closures, notice, how far ahead, turn time by party size, guests per time slot, last seating before closing. Larger parties (over 6) hold a table but wait for staff approval |
| Guest link `/reservation/[token]` | Change or cancel without an account. Only a hash of the link is stored |
| Email | Requested, confirmed, changed, cancelled, declined, and a reminder the day before (once, in daytime). SMS is off because no provider is free |
| Admin `/admin/reservations` | Week strip, day list, timeline by table, approve or decline, phone bookings, edit, join several tables for one party |
| Floor `/admin/floor` | Live map: Available, Reserved (from 60 minutes before a booking), Occupied, Needs cleaning. Seat guests, finish, undo, no-show |
| Layout editor `/admin/floor/edit` | Owners and managers. Drag or use arrow keys; a table with upcoming bookings can't be removed |

Owners, managers, waiters and cashiers can use reservations and the floor. Chefs can't see guest contact details.

### Phase 4 setup

1. Apply the new migration: `npx supabase db push`.
2. Reservations are **off** until you switch them on. New projects get demo tables and settings from `supabase/seed.sql`. In an existing project, add your tables under **Floor → Edit layout**, then switch them on under **Settings → Reservations**.
3. Reminders use the same daily job as the Phase 3 cleanup, now at 16:00 UTC (10 or 11 AM in Austin). Pick another hour in `vercel.json` if your restaurant is in another time zone: reminders only go out between 9 AM and 9 PM local time.

## What Phase 5 includes

| Area | Built |
|---|---|
| Walk-ins | Seat a party at any free table from the floor, join tables, and see how long they have before the table's next booking. Uses the same double-booking protection as reservations |
| Table QR codes `/admin/floor/qr` | One permanent code per table to print. Owners and managers can replace a code; the old one stops working at once |
| Ordering at the table `/t/[token]` | Guests see the menu, order as often as they like and follow each order live. Orders are only accepted while a party is seated, and all go on one bill. With Stripe set up, guests can also pay an order by card straight away |
| Staff orders | "Take order" on a seated table opens the same menu full screen. The order is recorded under the staff member's name |
| The bill `/admin/floor/visit/[id]` | All orders of the party, one payment for the whole table (re-checked, in case guests just ordered more). Guests can't be checked out while something is unpaid or still cooking |
| Order ahead | Guests with a confirmed reservation can add food from their reservation link. The kitchen sees it under "Scheduled" and starts when the guests are seated. It is cancelled with the reservation |
| Waitlist | Staff add parties on the floor screen, or guests join at `/waitlist` while you're open and watch their place live. Gives an estimated wait from table turn times and upcoming bookings |

### Phase 5 setup

1. Apply the new migration: `npx supabase db push`.
2. Set `NEXT_PUBLIC_SITE_URL` to your **final address** before printing QR codes: the address is part of the code.
3. Ordering at the table and joining the waitlist online are **on** by default. Switch them off under **Settings** (Orders & tax, and Reservations).

## What Phase 6 includes

| Area | Built |
|---|---|
| Overview `/admin` | Today's sales and paid orders next to yesterday's, active orders, reservations, top sellers, things that need attention. Updates live. Sales are for owners and managers only |
| Reports `/admin/reports` | Any range up to a year, compared with the period before: net sales by day or week, popular items, peak hours, tax, tips, refunds, order types, kitchen times, guests and no-shows. **CSV export** of days, items and every order (no contact details) |
| Settings `/admin/settings` | Owner: name, address, website text, tax and service charge, ordering, reservations. Owner and manager: opening hours (several per day, past midnight), holidays, and the wording of all nine emails, with a preview and a test to yourself |
| Customers `/admin/customers` | Search by name, email or phone; orders, spend, visits and no-shows per guest. Not visible to chefs |
| Website `/admin/website` | Blog with drafts, scheduling and photos, plus guest testimonials |
| Public pages | About, Contact (hours, map, directions), Order online, one page per menu category, Blog. Page transitions through the browser's View Transitions |
| SEO | Share cards (Open Graph and X) on every public page, with the dish's or post's photo when there is one; `BlogPosting` data; sitemap with every page. The restaurant's name, cuisine, price range and social links come from Settings |
| Security headers | Content Security Policy, HSTS, no framing, and more (`next.config.ts`) |
| Accessibility and speed | axe finds no WCAG 2.1 A/AA problems on the checked public, report and settings pages, at phone and desktop widths. On a throttled phone profile the largest element paints in 1.1 to 1.4 s with almost no layout shift. This was a local lab test without photos: measure again on your own domain |

**How sales are counted:** an order counts once it is paid and not cancelled, on its pickup or serving day. Net sales are items minus discounts, before tax, tips, service charge and refunds. Days follow the calendar in the restaurant's time zone, so an order at 00:30 belongs to the new day.

### Phase 6 setup

1. Apply the new migration: `npx supabase db push`.
2. Go through **Settings → General** and replace the demo name, address and texts. Delete the two sample posts under **Website**.
3. Optional map on the Contact page: create a Google Cloud API key, enable only the **Maps Embed API** (free), restrict the key to your website's address, and set it as `NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY` before building. Without it the page links to Google Maps.
4. Optional, **development projects only**: run `supabase/demo-orders.sql` in the SQL editor to fill the reports with invented orders.

## Stack

Next.js 16 (App Router, Cache Components, Server Actions), React 19, TypeScript, Tailwind CSS 4, Supabase (Postgres, Auth, Storage, Realtime), Stripe, Resend, GSAP, Zod 4, dnd-kit, Vitest.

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
| `npm run seed:photos` | Upload the demo dish photos (sources in `supabase/photos/CREDITS.md`) |
| `npm run db:push` | Apply migrations to the linked project |
| `npm run db:types` | Regenerate `src/types/database.ts` from the linked project |

## Project layout

```
supabase/migrations/    SQL: schema, RLS, RPCs (source of truth for rules that must hold under concurrency)
supabase/seed.sql       Fictional demo restaurant + menu
src/domain/             Pure TS business logic (money, pricing, schedules, CSV); no I/O, fully unit-tested
src/server/             server-only: auth guard (DAL), Server Actions, queries, rate limiting
src/lib/                Supabase clients, env validation, Zod schemas shared by client and server
src/app/(site)/         Public website
src/app/admin/(shell)/  Admin pages (overview, orders, reservations, floor, menu, customers, reports, website, staff, settings)
src/app/(table)/        Ordering for a table: QR page, pre-order, staff order
src/app/(ops)/          Kitchen screen and pickup board
src/app/login, auth/    Sign-in, email link confirmation, set password; admin/mfa = TOTP
src/proxy.ts            Next 16 proxy: refreshes the session, sends signed-out /admin and /kitchen visits to /login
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
- **Reservation links** are derived from the booking id with a key made from `SUPABASE_SECRET_KEY`, and only their SHA-256 is stored. Booking is rate-limited per connection and per email address.
- **Table QR codes** carry a random 128-bit token. It only works while a party is seated and only shows that party's orders, without names. Someone who kept the link could still see or add to the orders of whoever sits there next, so new guest orders wait for staff to accept them. Replace the code if one is misused.
- **Waitlist links** are random, and only their SHA-256 is stored.
- **Payments** (Phase 2): Stripe Payment Element only. Card data never touches this app.

- **Security headers** are set in `next.config.ts`. The Content Security Policy allows inline scripts, because prerendered pages can't carry a per-request nonce. It still blocks scripts from other sites, framing, and sending data elsewhere. If you add a third-party script or embed, add its address there.
- **Blog posts and the About text** use a small set of formatting marks that become React elements, never raw HTML.
- **Email log**: what was sent and what failed, without addresses, kept for 60 days.

## Free-tier notes

See [docs/01-architecture.md §8](docs/01-architecture.md). The important ones:

- **Vercel Hobby is for non-commercial use only.** Use it for development and demos. A live restaurant needs Pro or another host.
- **Supabase Free pauses a project after about a week of inactivity and has no backups.** Use Pro for production. Until then, run `npx supabase db dump --data-only -f backup.sql` regularly and keep the file somewhere private. Never commit it or upload it to GitHub: this repository is public and the file contains guests' details.
- **Images are resized in the browser** to 640 px and 1600 px WebP before upload, so no paid image transformation is needed.
- **Resend Free sends 100 emails a day** (3,000 a month), shared by orders and reservations. A busy restaurant will pass that: a booking uses two (confirmation and reminder) and a pickup order two. Waitlist parties who leave an email address add one each; orders at the table send none. The reminder job sends at most 50 per run.
- `NEXT_PUBLIC_*` variables are inlined at **build** time. Set them before `npm run build`.

## Known limitations

- Photos uploaded and then discarded without saving the item stay in Storage (small cost, no harm). Delete them in the Supabase dashboard if they add up.
- Combos are items with "choose a side / drink" modifier groups. There is no separate combo pricing engine yet.
- `src/types/database.ts` is hand-written in the generated format until a project is linked (`npm run db:types`).
- Refunds are full refunds on cancelled orders. Make partial refunds in the Stripe dashboard; the webhook records them.
- Guests are not emailed when an order is cancelled; the tracking page shows it.
- A seated party can't be moved to another table yet, and a bill can be split by order but not by dish or person.
- Tips at the table are only recorded for orders paid online by card. Cash and terminal tips stay outside the app.
- "Text them" on the waitlist opens the messaging app on the staff member's own device. Automatic SMS needs a paid provider.
- Waits are estimates from average turn times, not promises.
- Reminders that fail to send (for example over the email limit) are logged, not retried.
- The Italian demo dishes have stock photos (`npm run seed:photos`); the Texas dishes have none. Replace them with photos of your own food in the admin.
- The area photos on the booking page (`public/rooms`) belong to the demo areas "Main room" and "Patio". Other areas show without a photo.
- Sold-out, price and text changes show on the site at once. Scheduled blog posts appear within about an hour of their time.
- Closing a day doesn't cancel its reservations. The app tells you how many there are, so someone can contact the guests.
- The order export stops at 50,000 orders per file. Split longer ranges.
- There is no contact form (it would attract spam and use the email quota); the Contact page offers phone and email.
- There is no automated pipeline yet: run `npm test`, `npm run typecheck` and `npm run lint` before deploying.
