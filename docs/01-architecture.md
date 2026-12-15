# Restaurant OS: Architecture Plan (draft for approval)

Status: **approved and built (all 6 phases).** This is the plan as approved, with notes where the build differs; README.md describes what exists today. Accepted defaults are marked **[DEFAULT]**.

## 0. Assumed defaults

| Topic | Default | Why |
|---|---|---|
| Locations | **[DEFAULT]** One restaurant, but every row carries `location_id` | A second location becomes data, not a rewrite |
| Delivery | **[DEFAULT]** Not built. Dine-in + pickup only. The `order_type` enum keeps `delivery` reserved | Delivery needs zones, drivers and fees, which add a phase. Most US restaurants use DoorDash or Uber Eats for it |
| Brand | **[DEFAULT]** Placeholder brand "Lumen Kitchen", a fictional NAP in Austin, TX (8.25% sales tax) | Everything is editable in Settings |
| Notifications | **[DEFAULT]** Email (Resend) on. SMS behind an adapter, off | SMS has no free tier (see §8) |
| Customer accounts | **[DEFAULT]** Guest checkout and guest reservations. Links are protected by unguessable tokens | Fastest flow. Optional magic-link accounts later |
| Local dev | **[DEFAULT]** Supabase CLI local stack (needs Docker), plus a second free Supabase project for preview/staging | Real Postgres, RLS and triggers in tests |

## 1. System overview

```
                 ┌────────────────────── Vercel (Hobby) ───────────────────────┐
Browser ───────► │ Next.js 16 App Router                                       │
 (customer,      │  • (site)  public pages: SSG/ISR, JSON-LD, GSAP (client)    │
  staff, KDS,    │  • (admin) dashboard: dynamic, role-gated                   │
  pickup board)  │  • (ops)   KDS + pickup board: client, realtime             │
                 │  • Server Actions + Route Handlers (Zod-validated)          │
                 │  • /api/stripe/webhook  /api/cron/*                         │
                 └──────┬───────────────────────┬──────────────────┬───────────┘
                        │ supabase-js (RLS)     │ Stripe API       │ Resend API
                 ┌──────▼──────── Supabase (Free) ──────────┐  ┌───▼────┐ ┌──▼───┐
                 │ Postgres: tables, RLS, enums, triggers,  │  │ Stripe │ │Resend│
                 │   exclusion constraints, SQL functions   │  └────────┘ └──────┘
                 │ Auth: staff (email+password, TOTP MFA)   │
                 │ Storage: menu-images (public bucket)     │
                 │ Realtime: Broadcast from DB triggers ────┼──► KDS / board / tracking
                 │ pg_cron + pg_net: reminders, cleanup     │
                 └──────────────────────────────────────────┘
```

### Key decisions

1. **Business rules live in Postgres where races matter.** Rules like no double booking, legal order-status transitions and daily order numbers are enforced by constraints and SQL functions. App code alone cannot guarantee them when two requests arrive at the same moment.
2. **Pure TypeScript domain modules** (`pricing`, `tax`, `order-state`, `availability`) have no I/O, so they are unit-tested exhaustively. The server always recomputes totals from DB prices. The client's cart total is display-only.
3. **Realtime = Supabase Broadcast sent from DB triggers** (`realtime.broadcast_changes`), not "Postgres Changes". Broadcast scales better on the free tier. It also lets us send the public pickup board a *minimal* payload: order number and status, never names or items. On every (re)connect, clients refetch a snapshot, because realtime delivery is not guaranteed.
4. **Migrations are plain SQL via the Supabase CLI**, and types come from `supabase gen types`. I chose this over Prisma or Drizzle because RLS policies, triggers, `EXCLUDE` constraints and `realtime` functions are first-class in SQL and awkward in ORMs.
5. **Payments follow PCI SAQ-A.** Stripe Payment Element (cards, Apple Pay, Google Pay) runs in Stripe's iframe, so card data never touches our servers or DB. The **webhook is the source of truth** for "paid". Event IDs are stored for idempotency.
6. **Staff roles go into the JWT** via a Supabase *Custom Access Token Hook* (free). RLS policies then check `auth.jwt() ->> 'app_role'` without extra queries.
7. **The admin UI updates instantly**: menu edits call `revalidateTag('menu')`, so ISR pages refresh at once and cached pages stay fast.

## 2. Database schema

All tables have `id uuid pk`, `created_at` and `updated_at`. Money is stored as **integer cents**, and rates as **basis points** (825 = 8.25%). Times are `timestamptz`, displayed in the location's IANA timezone.

### ER diagram

```mermaid
erDiagram
  locations ||--o{ staff_profiles : employs
  locations ||--o{ menu_categories : has
  locations ||--o{ dining_tables : has
  locations ||--o{ opening_hours : has
  locations ||--o{ closures : has
  menu_categories ||--o{ menu_items : contains
  menu_items }o--o{ modifier_groups : "menu_item_modifier_groups"
  modifier_groups ||--o{ modifier_options : has
  menu_schedules ||--o{ schedule_prices : defines
  menu_items ||--o{ schedule_prices : "happy-hour price"
  customers ||--o{ reservations : books
  customers ||--o{ orders : places
  reservations ||--o{ reservation_tables : assigned
  dining_tables ||--o{ reservation_tables : held_by
  reservations |o--o{ orders : "dine-in orders and pre-orders"
  orders ||--o{ order_items : contains
  orders ||--o{ order_status_events : audit
  orders ||--o{ payments : paid_by
  locations ||--o{ waitlist_entries : has
```

### Tables (key columns)

**Restaurant and settings**
- `locations`: name, slug, address fields, phone, email, geo (lat/lng), `timezone`, `tax_rate_bps`, `service_charge_bps`, `currency='USD'`, `settings jsonb` (turn times, slot interval, lead times, late-order threshold).
- `opening_hours`: location_id, weekday 0-6, opens_at `time`, closes_at `time`. Multiple rows per day allow split shifts.
- `closures`: location_id, date, reason (holidays).
- `notification_templates`: key (`order_ready`, `reservation_confirmed`, …), channel, subject, body (Mustache-style variables).

**People**
- `staff_profiles`: user_id → `auth.users`, location_id, `role` enum (`owner`, `manager`, `chef`, `waiter`, `cashier`), display_name, active.
- `customers`: name, email (citext), phone (E.164), marketing_opt_in, notes, visit_count.

**Menu**
- `menu_categories`: location_id, name, slug, description, sort, is_active, optional `available_from`/`available_to` time window (breakfast/lunch menus).
- `menu_items`: category_id, name, slug, description, price_cents, image_path (Storage), is_available, sort, `allergens text[]`, `dietary_tags text[]`, calories, `is_combo`, `tax_exempt`, `prep_station` (grill, fry, bar…).
- `modifier_groups`: name, min_select, max_select (e.g. "Size", exactly 1; "Extras", 0 to 5).
- `modifier_options`: group_id, name, price_delta_cents, is_available, sort.
- `menu_item_modifier_groups`: item_id, group_id, sort.
- **Combos** are `menu_items` with `is_combo=true`, whose modifier groups are the choices ("Choose a side", "Choose a drink"). The KDS expands them, so no separate combo engine is needed.
- `menu_schedules`: name ("Happy Hour"), weekdays `int[]`, start_time, end_time.
- `schedule_prices`: schedule_id, item_id, price_cents. During an active schedule this price overrides the base price.

**Floor and reservations**
- `dining_tables`: location_id, label, area, seats_min, seats_max, shape, x, y, w, h, rotation (floor editor), `status` enum (`available`, `occupied`, `needs_cleaning`; "reserved" is derived from the next booking so it can't go stale). `qr_token` (rotatable) is the table's permanent QR code.
- `reservations`: location_id, customer_id, party_size, starts_at, ends_at, `status` enum (`pending`, `confirmed`, `seated`, `completed`, `cancelled`, `no_show`), `manage_token_hash`, notes, source (`web`, `phone`, `walk_in`). A row with status `seated` is a **visit**; walk-ins get one too (`source = walk_in`).
- `reservation_tables`: reservation_id, table_id, `during tstzrange`, `is_active bool`.
  **`EXCLUDE USING gist (table_id WITH =, during WITH &&) WHERE (is_active)`**: Postgres itself refuses an overlapping booking, so a double booking is impossible even under concurrent requests.
- Visits (Phase 5, replaces the planned `table_sessions` table): a seated party is its reservation row, so walk-ins get the same overlap protection as bookings. `reservation_tables.is_seated` with a **partial unique index** allows one seated party per table. The QR link resolves `qr_token`, then the seated party. `orders.reservation_id` links the bill; `orders.is_held` marks pre-ordered food until the guests sit down.
- `waitlist_entries`: location_id, guest_name, guest_phone, guest_email, party_size, quoted_minutes, `status` (`waiting`, `notified`, `seated`, `left`), `token_hash` (guest's live status page), reservation_id once seated. Order in line is `created_at`.

**Orders and payments**
- `orders`: location_id, `order_number` (short daily number like **#142**, from `daily_counters`), `type` (`dine_in`, `pickup`, `delivery`), `status` enum (`received`, `accepted`, `preparing`, `ready`, `picked_up`, `served`, `cancelled`), customer_id, reservation_id (the visit), table_label, is_held, pickup_at, subtotal/discount/tax/service_charge/tip/total `_cents`, `payment_method` (`card`, `counter`), `payment_status` (`unpaid`, `pending`, `paid`, `refunded`, `partially_refunded`), `stripe_payment_intent_id unique`, `tracking_token`, notes, and timestamps per status (`accepted_at`, `ready_at`…), cancel_reason.
- `order_items`: order_id, menu_item_id, **snapshots** (name, unit_price_cents, modifiers jsonb) so menu edits never rewrite history, quantity, notes, `kitchen_status` (`queued`, `preparing`, `ready`), prep_station.
- `order_status_events`: order_id, from_status, to_status, actor_id, created_at (audit + reporting on prep times).
- `payments`: order_id, stripe_payment_intent_id, amount_cents, status, refunded_cents.
- `stripe_events`: event_id **pk** (webhook idempotency), type, processed_at.
- `daily_counters`: (location_id, business_date) pk, last_value.

**Content and ops**
- `blog_posts` (slug, title, excerpt, body MDX, cover, published_at, seo fields), `testimonials`.
- `notifications_log`: channel, template, to, status, provider_id, error.
- `audit_log`: actor, action, entity, before/after jsonb.
- `rate_limits`: key, window_start, count (see §6).

### Order state machine (enforced by `transition_order()` SQL function + mirrored in TS)

```
received ──► accepted ──► preparing ──► ready ──► picked_up   (pickup)
    │            │            │                └─► served      (dine-in)
    └────────────┴────────────┴──► cancelled   (from preparing on, or once paid: manager+ only)

ready ──► preparing   kitchen "recall" for an order bumped by mistake (added in Phase 3)
```
Each transition writes `order_status_events`, stamps the timestamp column, and fires the realtime broadcast. `ready` queues an "order ready" email.

### RLS summary

| Who | Can |
|---|---|
| anon | Read the active menu, hours and published blog. Insert orders and reservations **only through SECURITY DEFINER functions** that validate input. Read one order or reservation by token through a function |
| waiter/cashier | Orders (create/advance to served/picked_up), tables, visits, waitlist, reservations (seat) |
| chef | Read orders, update kitchen_status and accepted→preparing→ready |
| manager | Everything operational, plus the menu, reports and cancelling in-progress orders |
| owner | Everything, plus staff, settings and payouts/refunds |

## 3. API surface

Most mutations are **Server Actions** (typed, CSRF-safe via Next's origin check). Route Handlers cover only what needs a URL: webhooks, cron, exports and public JSON.

**Public (anon)**
| Kind | Name | Purpose |
|---|---|---|
| Action | `getAvailability(date, partySize)` | 15-minute slots with a free fitting table |
| Action | `createReservation(input)` | Validate, rate-limit, insert (constraint-guarded), email the manage link |
| Action | `updateReservation(token, input)` / `cancelReservation(token)` | Manage link |
| Action | `createCheckout(cart)` | Recompute prices/tax/tip server-side, create order (`received`/`unpaid`), create Stripe PaymentIntent, return client_secret |
| Action | `placeCounterOrder(cart)` | Pay-at-counter path |
| Action | `joinWaitlist(input)` | Optional public waitlist |
| Page | `/t/[token]` | Table menu bound to the seated party |
| Page | `/order/track/[token]` | Live status (realtime channel `order:{token}`) |
| Route | `POST /api/stripe/webhook` | `payment_intent.succeeded/failed`, `charge.refunded`, signature-verified, idempotent |
| Route | `GET /sitemap.xml`, `/robots.txt`, OG images | SEO |

**Staff (authenticated, role-checked)**
| Area | Actions |
|---|---|
| Menu | CRUD categories/items/modifiers/schedules, reorder (drag), toggle availability, bulk edit, `GET /api/admin/menu/export.csv`, `importMenuCsv(file)` with dry-run preview |
| Images | `getUploadUrl()`: signed upload to Storage; client resizes to WebP first |
| Orders | `listOrders(filter)`, `transitionOrder(id, to)`, `setItemKitchenStatus`, `refundOrder(id, amount)` (owner/manager), `markPaidAtCounter` |
| Floor | `seatWalkIn`, `setTableStatus`, `takeVisitPayment`, `rotateTableQr`, `saveFloorPlan` |
| Reservations | `listReservations(range)`, `approve/edit/cancel/markNoShow/seat` |
| Waitlist | `add/notify/seat/remove` |
| Customers | List/search/detail with order + visit history |
| Staff | Invite (Supabase invite email), change role, deactivate |
| Reports | `salesReport(range)`, `topItems`, `peakHours` heatmap, `prepTimes`, CSV export routes |
| Settings | Hours, closures, tax, service charge, templates, brand/NAP |

**Cron** (pg_cron calls `/api/cron/*` with a shared secret): reservation reminders (day before), auto-mark no-shows, purge stale unpaid orders, rate-limit table cleanup.

## 4. Folder structure

```
restaurant-os/
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/            # 0001_core.sql, 0002_menu.sql, 0003_orders.sql …
│  └─ seed.sql               # demo menu, tables, staff, orders (fictional)
├─ src/
│  ├─ proxy.ts               # Next 16 "proxy" (ex-middleware): session refresh, /admin gate
│  ├─ app/
│  │  ├─ (site)/             # public, SSG/ISR
│  │  │  ├─ page.tsx                 # Home
│  │  │  ├─ menu/page.tsx            # Menu
│  │  │  ├─ menu/[category]/page.tsx
│  │  │  ├─ order/…                  # cart, checkout, track/[token]
│  │  │  ├─ reserve/page.tsx
│  │  │  ├─ reservation/[token]/page.tsx
│  │  │  ├─ about/ contact/ blog/ blog/[slug]/
│  │  │  └─ layout.tsx               # header, footer (NAP), JSON-LD
│  │  ├─ t/[token]/          # table QR ordering
│  │  ├─ (admin)/admin/      # dashboard, orders, menu, reservations, floor,
│  │  │                      # waitlist, customers, staff, reports, settings
│  │  ├─ (ops)/kds/  (ops)/board/   # full-screen operations displays
│  │  ├─ login/
│  │  ├─ api/stripe/webhook/route.ts
│  │  ├─ api/cron/[job]/route.ts
│  │  ├─ api/admin/**/export.csv/route.ts
│  │  ├─ sitemap.ts  robots.ts  manifest.ts
│  ├─ domain/                # pure TS, no I/O, unit-tested
│  │  ├─ pricing.ts  tax.ts  order-state.ts  availability.ts  schedule.ts
│  ├─ server/                # server-only: actions/, queries/, email/, stripe/, rate-limit.ts
│  ├─ lib/
│  │  ├─ supabase/ (server.ts, browser.ts, service.ts)
│  │  ├─ seo/ (jsonld.ts, metadata.ts)
│  │  ├─ motion/ (gsap.ts registers plugins once, useReducedMotion, presets)
│  │  ├─ realtime/ (useChannel with snapshot-on-reconnect)
│  │  └─ validation/ (zod schemas shared client + server)
│  ├─ components/ { ui/, site/, admin/, ops/ }
│  └─ types/database.ts      # generated by supabase gen types
├─ tests/
│  ├─ unit/                  # domain modules
│  ├─ integration/           # against local Supabase: RLS, constraints, transitions, webhook
│  └─ e2e/                   # Playwright: order → KDS → board, reserve, QR order
├─ .env.example  README.md  docs/
```

## 5. Phased build plan (one approval gate per phase)

| # | Phase | Ships | Tests |
|---|---|---|---|
| 1 | **Foundation, auth, menu management** | Repo, CI, Supabase schema (core + menu), staff auth + roles + MFA, admin shell, full menu CRUD, modifiers, images, drag-sort, bulk edit, CSV import/export, schedules | RLS role matrix, CSV round-trip, pricing/schedule unit tests |
| 2 | **Customer site and ordering** | Design system, GSAP motion layer, Home/Menu/category pages, cart, checkout (Stripe + pay-at-counter), tax/tip/service charge, confirmation email, tracking page | Pricing/tax, webhook idempotency, checkout e2e (Stripe test mode) |
| 3 | **KDS and order lifecycle** | KDS (tickets, timers, per-item bump, late alert, stations), pickup board, live tracking, admin order management, "ready" email | State-machine unit + DB tests, realtime e2e |
| 4 | **Reservations and floor** | Availability engine, reserve flow, manage link, admin calendar + floor view, floor layout editor, reminders (pre-order moved to Phase 5) | Conflict tests incl. **concurrent** double-booking attempts |
| 5 | **Walk-ins and QR ordering** | Seat walk-in, table statuses, QR generation/rotation, table ordering, staff order-on-behalf, waitlist | One party per table (concurrent), QR token scope |
| 6 | **Reports and SEO polish** | Dashboard KPIs, sales/items/peak-hours/prep-time reports, CSV, blog, sitemap, JSON-LD audit, Lighthouse/CWV pass, a11y audit | Report, settings and content tests in Postgres; axe and Core Web Vitals checked locally (no CI pipeline) |

## 6. Security

- **Validation**: Zod schemas shared by form and server, and every action re-validates. IDs are UUIDs. Free-text fields are length-capped and stored raw, then escaped by React on output.
- **Auth**: Supabase Auth, staff are invite-only (no public sign-up), TOTP MFA required for owner/manager, short JWT + refresh rotation, httpOnly cookies via `@supabase/ssr`.
- **AuthZ**: RLS on every table (deny by default). The service-role key is used only in the webhook and cron routes, never shipped to the client.
- **Rate limiting**: a Postgres `rate_limit_hit(key, limit, window)` function (no extra service), keyed by IP + route. It covers checkout, reservation create/modify, waitlist and login. Optional upgrade: Upstash Redis free tier.
- **Payments**: Stripe Elements/Payment Element only, webhook signature verification, amounts computed server-side, idempotency keys on PaymentIntent creation, no card data stored anywhere.
- **Tokens**: tracking/manage/QR tokens are 128-bit random. Manage tokens are stored **hashed**. QR tokens are rotatable.
- **Headers** (`next.config.ts`): CSP (allowing Stripe + Supabase; inline scripts allowed, since prerendered pages can't use nonces), HSTS, `frame-ancestors 'none'`, Referrer-Policy.
- **Privacy**: the pickup board shows order numbers only (optionally first name + last initial, which is a setting).

## 7. SEO plan

- Public pages are static/ISR, so HTML ships with full content. The menu revalidates by tag on edit.
- JSON-LD: `Restaurant` (a `LocalBusiness` subtype) with `openingHoursSpecification`, `servesCuisine`, `acceptsReservations`, `hasMenu`. `Menu` → `MenuSection` → `MenuItem` with `offers`. Also `ReserveAction` (potentialAction) on the Reserve page, `BreadcrumbList`, and `BlogPosting`.
  *Note:* Google shows no rich result for `Reservation`/`Menu` markup today. It is still valid schema.org and helps other consumers. LocalBusiness is what matters for Google.
- `generateMetadata` per page, canonical URLs, OG/Twitter cards (one generated brand card; dishes and posts use their own photo), `sitemap.ts`, `robots.ts` (disallow `/admin`, `/kds`, `/board`, `/t/`, `/order/track`).
- One NAP source of truth (the `locations` row) feeds the header, footer, contact page and JSON-LD, so they stay consistent with Google Business Profile.
- Google Maps **Embed API** iframe (free, unlimited) is lazy-loaded behind a facade image so it doesn't hurt LCP.

## 8. ⚠ Cost, limits and risk flags

| Item | Limit / issue | Impact | Mitigation |
|---|---|---|---|
| **Vercel Hobby** | **Terms allow non-commercial use only.** A real restaurant taking orders is commercial | **Licensing risk, not technical.** | Fine for building/demo. For production, use Vercel Pro ($20/mo) **or** deploy the same app to Netlify/Cloudflare free tiers (check their terms). Please confirm |
| Vercel Hobby cron | Limited frequency (daily-level) | Reminders | Use Supabase **pg_cron** (free) instead |
| Vercel image optimization | Hobby has a monthly cap on image transformations | Menu images could exhaust it | Resize to WebP at upload (client-side), serve through a custom `next/image` loader with pre-generated sizes, so no Vercel transformations are needed |
| **Supabase Free** | 500 MB DB, 1 GB storage, egress cap, **project pauses after ~7 days of no activity**, 2 projects max, no backups/PITR | A paused DB = site down. No backups = data-loss risk | Real traffic prevents pausing. Run `supabase db dump` regularly to private storage (not GitHub: the repository is public). Production: Supabase Pro ($25/mo) gives daily backups |
| Supabase Realtime | ~200 concurrent connections, message quota per month | Each KDS/board/tracking tab = 1 connection | Plenty for one location. Tracking pages unsubscribe on completion |
| Supabase image transforms | Pro only | — | Not used (see above) |
| **Resend Free** | 3,000 emails/mo, 100/day, 1 domain | A busy day could hit 100 | Only transactional mail. Log and degrade gracefully. Pro is $20/mo |
| **SMS** | **No free option.** Twilio ≈ $0.008/msg + ~$1.15/mo number + US A2P 10DLC registration fees | Cost | Adapter built, off by default |
| Stripe | No monthly fee, ~2.9% + 30¢ per card transaction | Per-order cost | Stripe Tax (0.5%) **not** used. Tax is configured manually per location |
| Sales tax | US rates vary by state/county/city, and food vs. alcohol can differ | Compliance | Location rate + per-item `tax_exempt` + optional per-category rate. Owner is responsible for the correct rate |
| Docker | Supabase local stack needs Docker Desktop | Dev setup | Alternative: develop against a cloud "dev" project |
