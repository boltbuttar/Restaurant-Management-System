/** Reports, settings, email templates and website content. */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, describe, expect, inject, it } from "vitest";
import { closePool, createStaff, LOCATION_ID, withClaims } from "./harness";

const url = inject("dbUrl");
afterAll(closePool);

type Role = "owner" | "manager" | "chef" | "waiter" | "cashier";

/** Run as staff, after `setup` ran as the superuser. */
async function asStaff<T>(role: Role, fn: (c: pg.PoolClient) => Promise<T>, setup?: (c: pg.PoolClient) => Promise<void>) {
  const claims = { sub: "", aal: "aal2" as const };
  return withClaims(url, claims, fn, async (c) => {
    claims.sub = await createStaff(c, role);
    await setup?.(c);
  });
}
const asGuest = <T>(fn: (c: pg.PoolClient) => Promise<T>, setup?: (c: pg.PoolClient) => Promise<void>) => withClaims(url, null, fn, setup);

type O = { day: string; cents: number; tax?: number; tip?: number; status?: string; pay?: string; method?: string; refunded?: number; at?: string; item?: string; qty?: number };
let n = 5000;
async function addOrder(c: pg.PoolClient, o: O) {
  const tax = o.tax ?? 0, tip = o.tip ?? 0;
  const { rows } = await c.query(
    `insert into public.orders (location_id, business_date, order_number, type, status, customer_name, customer_email, pickup_at, created_at, ready_at,
       subtotal_cents, tax_cents, tip_cents, total_cents, payment_method, payment_status, refunded_cents, stripe_payment_intent_id, tracking_token_hash)
     values ($1, $2, $3, 'pickup', $4, 'Ada', 'ada@example.test', $5, $5, $5::timestamptz + interval '12 minutes', $6, $7, $8, $9, $10, $11, $12, $13, sha256($14::bytea))
     returning id, stripe_payment_intent_id as pi`,
    [LOCATION_ID, o.day, ++n, o.status ?? "picked_up", o.at ?? `${o.day}T18:30:00Z`, o.cents, tax, tip, o.cents + tax + tip,
      o.method ?? "card", o.pay ?? "paid", o.refunded ?? 0, `pi_${randomUUID()}`, randomUUID()],
  );
  await c.query(
    "insert into public.order_items (order_id, name, unit_price_cents, quantity, line_total_cents) values ($1, $2, $3, $4, $5)",
    [rows[0].id, o.item ?? "Burger", o.cents / (o.qty ?? 1), o.qty ?? 1, o.cents],
  );
  return rows[0] as { id: string; pi: string };
}
const report = async (c: pg.PoolClient, from: string, to: string) =>
  (await c.query("select public.get_report($1, $2, $3) as r", [LOCATION_ID, from, to])).rows[0].r;

describe("sales report", () => {
  it("counts paid orders only, by business day, and compares with the period before", () =>
    asStaff("manager", async (c) => {
      const r = await report(c, "2026-03-03", "2026-03-05");
      expect(r.totals).toMatchObject({ orders: 3, net_cents: 6000, tax_cents: 100, tip_cents: 300, total_cents: 6400, refunded_cents: 500 });
      expect(r.previous).toMatchObject({ orders: 1, net_cents: 900 });
      expect(r.by_day).toEqual([
        { day: "2026-03-03", orders: 2, net_cents: 3000 },
        { day: "2026-03-04", orders: 0, net_cents: 0 },
        { day: "2026-03-05", orders: 1, net_cents: 3000 },
      ]);
      expect(r.cancelled).toBe(1); // the abandoned checkout isn't one
      expect(r.items).toMatchObject([{ name: "Burger", quantity: 2, cents: 3000 }, { name: "Wings", quantity: 3, cents: 3000 }]);
      expect(r.kitchen).toMatchObject({ orders: 3, median_minutes: 12 });
    }, async (c) => {
      await addOrder(c, { day: "2026-03-03", cents: 1000, tax: 100, tip: 300 });
      await addOrder(c, { day: "2026-03-03", cents: 2000, pay: "partially_refunded", refunded: 500 });
      await addOrder(c, { day: "2026-03-05", cents: 3000, item: "Wings", qty: 3, method: "counter" });
      await addOrder(c, { day: "2026-03-02", cents: 900 }); // previous period
      await addOrder(c, { day: "2026-03-04", cents: 700, method: "counter", pay: "unpaid" }); // not paid
      await addOrder(c, { day: "2026-03-04", cents: 700, status: "cancelled", pay: "refunded", refunded: 700 });
      await addOrder(c, { day: "2026-03-04", cents: 700, status: "cancelled", pay: "failed" }); // abandoned
    }));

  it("puts peak hours in the restaurant's own time zone", () =>
    asStaff("owner", async (c) => {
      // Saturday 01:30 UTC is Friday 19:30 in Austin.
      expect((await report(c, "2026-03-06", "2026-03-06")).hours).toEqual([{ weekday: 5, hour: 19, orders: 1 }]);
    }, async (c) => { await addOrder(c, { day: "2026-03-06", cents: 1000, at: "2026-03-07T01:30:00Z" }); }));

  it.each(["chef", "waiter", "cashier"] as const)("is refused to a %s", (role) =>
    asStaff(role, (c) => expect(report(c, "2026-03-01", "2026-03-02")).rejects.toMatchObject({ code: "42501" })));

  it("is refused to visitors, to other restaurants and for absurd ranges", async () => {
    await asGuest((c) => expect(report(c, "2026-03-01", "2026-03-02")).rejects.toMatchObject({ code: "42501" }));
    await asStaff("owner", (c) =>
      expect(c.query("select public.get_report($1, '2026-03-01', '2026-03-02')", [randomUUID()])).rejects.toMatchObject({ code: "42501" }));
    await asStaff("owner", (c) => expect(report(c, "2020-01-01", "2026-01-01")).rejects.toMatchObject({ code: "22023" }));
  });

  it("records refunded amounts, whatever order Stripe's events arrive in", () =>
    withClaims(url, { role: "service_role" } as never, async (c) => {
      await c.query("reset role");
      const { id, pi } = await addOrder(c, { day: "2026-03-03", cents: 2000 });
      const refund = (cents: number) => c.query("select public.mark_order_refunded($1, $2)", [pi, cents]);
      const row = async () => (await c.query("select payment_status, refunded_cents from public.orders where id = $1", [id])).rows[0];
      await refund(800);
      await refund(500); // late event
      expect(await row()).toEqual({ payment_status: "partially_refunded", refunded_cents: 800 });
      await refund(2000);
      expect(await row()).toEqual({ payment_status: "refunded", refunded_cents: 2000 });
    }));

  it("the optional demo orders load and add up", () =>
    asStaff("owner", async (c) => {
      const today = new Date();
      const day = (d: number) => new Date(today.getTime() - d * 86_400_000).toISOString().slice(0, 10);
      const r = await report(c, day(45), day(0));
      expect(r.totals.orders).toBeGreaterThan(300);
      expect(r.items.reduce((s: number, i: { cents: number }) => s + i.cents, 0)).toBe(r.totals.gross_cents);
    }, async (c) => { await c.query(readFileSync("supabase/demo-orders.sql", "utf8")); }));
});

describe("settings", () => {
  const settings = async (c: pg.PoolClient) => (await c.query("select settings, tax_rate_bps from public.locations where id = $1", [LOCATION_ID])).rows[0];

  it("merges one section without touching the others", () =>
    asStaff("owner", async (c) => {
      await c.query("select public.save_settings($1, $2, 700)", [LOCATION_ID, { lateOrderMinutes: 22 }]);
      const s = await settings(c);
      expect(Number(s.tax_rate_bps)).toBe(700);
      expect(s.settings).toMatchObject({ lateOrderMinutes: 22, tableOrdering: true, turnTimes: { 2: 90 } });
    }));

  it("is owner-only for money and rules, owner and manager for hours", async () => {
    await asStaff("manager", async (c) => {
      await c.query("savepoint s");
      await expect(c.query("select public.save_settings($1, '{}', 0)", [LOCATION_ID])).rejects.toMatchObject({ code: "42501" });
      await c.query("rollback to savepoint s");
      await c.query("select public.save_opening_hours($1, $2)", [LOCATION_ID, JSON.stringify([{ weekday: 1, opens_at: "09:00", closes_at: "17:00" }])]);
      expect((await c.query("select weekday from public.opening_hours where location_id = $1", [LOCATION_ID])).rows).toEqual([{ weekday: 1 }]);
    });
    await asStaff("waiter", (c) => expect(c.query("select public.save_opening_hours($1, '[]')", [LOCATION_ID])).rejects.toMatchObject({ code: "42501" }));
    await asGuest((c) => expect(c.query("select public.save_settings($1, '{}')", [LOCATION_ID])).rejects.toMatchObject({ code: "42501" }));
  });
});

describe("website content and email templates", () => {
  const draft = "insert into public.blog_posts (location_id, slug, title, excerpt, body, published_at) values ($1, $2, 't', 'e', 'b', $3)";

  it("shows visitors published posts only, never drafts or scheduled ones", () =>
    asGuest(async (c) => {
      const slugs = (await c.query("select slug from public.blog_posts where slug like 'x-%'")).rows.map((r) => r.slug);
      expect(slugs).toEqual(["x-live"]);
      await expect(c.query(draft, [LOCATION_ID, "x-hack", null])).rejects.toMatchObject({ code: "42501" });
    }, async (c) => {
      await c.query(draft, [LOCATION_ID, "x-live", "2026-01-01"]);
      await c.query(draft, [LOCATION_ID, "x-draft", null]);
      await c.query(draft, [LOCATION_ID, "x-later", "2099-01-01"]);
    }));

  it("lets managers write posts, not waiters", async () => {
    await asStaff("manager", (c) => c.query(draft, [LOCATION_ID, "x-mine", null]));
    await asStaff("waiter", (c) => expect(c.query(draft, [LOCATION_ID, "x-mine", null])).rejects.toMatchObject({ code: "42501" }));
  });

  it("hides unpublished testimonials, email templates and the email log from visitors", async () => {
    await asGuest(async (c) => expect((await c.query("select quote from public.testimonials")).rows).toEqual([{ quote: "Lovely" }]), async (c) => {
      await c.query("insert into public.testimonials (location_id, quote, author, is_published) values ($1, 'Lovely', 'A', true), ($1, 'Hidden', 'B', false)", [LOCATION_ID]);
    });
    await asGuest((c) => expect(c.query("select 1 from public.notification_templates")).rejects.toMatchObject({ code: "42501" }));
    await asGuest((c) => expect(c.query("select 1 from public.email_log")).rejects.toMatchObject({ code: "42501" }));
    await asStaff("cashier", async (c) => expect((await c.query("select 1 from public.email_log")).rows).toEqual([]), async (c) => {
      await c.query("insert into public.email_log (location_id, kind, status) values ($1, 'order_confirmed', 'sent')", [LOCATION_ID]);
    });
  });
});
