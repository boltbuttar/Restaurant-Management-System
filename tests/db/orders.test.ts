/**
 * Orders: only the service role can create orders, numbers are per-day and
 * sequential, guests read an order only by its tracking token, and payment
 * updates are idempotent.
 */
import { createHash } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, inject, it } from "vitest";
import { closePool, createStaff, LOCATION_ID, withClaims } from "./harness";

const url = inject("dbUrl");
afterAll(closePool);

const SERVICE = { role: "service_role" } as const;
const sha = (t: string) => createHash("sha256").update(t, "utf8").digest();

async function anyItem(c: pg.PoolClient) {
  const { rows } = await c.query("select id, name, price_cents from public.menu_items order by sort limit 1");
  return rows[0] as { id: string; name: string; price_cents: number };
}

function orderJson(subtotal: number, overrides: Record<string, unknown> = {}) {
  const tax = Math.round(subtotal * 0.0825);
  return {
    type: "pickup",
    customer_name: "Ada Lovelace",
    customer_email: "ada@example.test",
    customer_phone: "+15125550100",
    pickup_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    is_asap: true,
    subtotal_cents: subtotal,
    service_charge_cents: 0,
    tax_cents: tax,
    tip_cents: 0,
    total_cents: subtotal + tax,
    payment_method: "counter",
    ...overrides,
  };
}

async function place(c: pg.PoolClient, token: string, overrides: Record<string, unknown> = {}, qty = 2) {
  const item = await anyItem(c);
  const subtotal = item.price_cents * qty;
  const items = [{ menu_item_id: item.id, name: item.name, unit_price_cents: item.price_cents, quantity: qty, modifiers: [] }];
  const { rows } = await c.query("select * from public.place_order($1, $2, $3, $4)", [
    LOCATION_ID,
    orderJson(subtotal, overrides),
    JSON.stringify(items),
    sha(token),
  ]);
  return rows[0] as { order_id: string; order_number: number };
}

describe("place_order", () => {
  it("creates an order with sequential daily numbers and an upserted customer", () =>
    withClaims(url, SERVICE, async (c) => {
      const a = await place(c, "token-aaaaaaaaaaaaaaaaaaaaaaaaaa");
      const b = await place(c, "token-bbbbbbbbbbbbbbbbbbbbbbbbbb");
      expect(b.order_number).toBe(a.order_number + 1);
      const { rows } = await c.query("select order_count from public.customers where email = 'ada@example.test'");
      expect(rows[0].order_count).toBe(2);
      const ev = await c.query("select to_status from public.order_status_events where order_id = $1", [a.order_id]);
      expect(ev.rows).toEqual([{ to_status: "received" }]);
    }));

  it("is not callable by anonymous visitors or staff", async () => {
    await expect(withClaims(url, null, (c) => place(c, "token-cccccccccccccccccccccccccc"))).rejects.toThrow(/permission denied/);
    await expect(
      withClaims(url, { sub: "00000000-0000-4000-8000-0000000000aa", aal: "aal2" }, (c) => place(c, "token-dddddddddddddddddddddddddd")),
    ).rejects.toThrow(/permission denied/);
  });

  it("rejects totals that don't add up or a subtotal that doesn't match the lines", async () => {
    await expect(
      withClaims(url, SERVICE, (c) => place(c, "token-eeeeeeeeeeeeeeeeeeeeeeeeee", { total_cents: 1 })),
    ).rejects.toThrow(/check constraint/);
    await expect(
      withClaims(url, SERVICE, (c) => place(c, "token-ffffffffffffffffffffffffff", { subtotal_cents: 1, tax_cents: 0, total_cents: 1 })),
    ).rejects.toThrow(/subtotal does not match/);
  });

  it("starts card orders as pending and counter orders as unpaid", () =>
    withClaims(url, SERVICE, async (c) => {
      const card = await place(c, "token-gggggggggggggggggggggggggg", { payment_method: "card" });
      const counter = await place(c, "token-hhhhhhhhhhhhhhhhhhhhhhhhhh");
      const { rows } = await c.query("select id, payment_status from public.orders where id = any($1)", [[card.order_id, counter.order_id]]);
      const by = Object.fromEntries(rows.map((r) => [r.id, r.payment_status]));
      expect(by[card.order_id]).toBe("pending");
      expect(by[counter.order_id]).toBe("unpaid");
    }));
});

describe("payments", () => {
  it("marks paid once, only for the exact amount", () =>
    withClaims(url, SERVICE, async (c) => {
      const o = await place(c, "token-iiiiiiiiiiiiiiiiiiiiiiiiii", { payment_method: "card" });
      await c.query("update public.orders set stripe_payment_intent_id = 'pi_test_1' where id = $1", [o.order_id]);
      const { rows: [{ total_cents }] } = await c.query("select total_cents from public.orders where id = $1", [o.order_id]);
      const wrong = await c.query("select public.mark_order_paid('pi_test_1', $1) as ok", [total_cents - 1]);
      expect(wrong.rows[0].ok).toBe(false);
      const first = await c.query("select public.mark_order_paid('pi_test_1', $1) as ok", [total_cents]);
      const again = await c.query("select public.mark_order_paid('pi_test_1', $1) as ok", [total_cents]);
      expect([first.rows[0].ok, again.rows[0].ok]).toEqual([true, false]);
    }));

  it("stripe_events dedupes re-delivered webhooks", () =>
    withClaims(url, SERVICE, async (c) => {
      await c.query("insert into public.stripe_events (event_id, type) values ('evt_1', 'payment_intent.succeeded')");
      await expect(
        c.query("insert into public.stripe_events (event_id, type) values ('evt_1', 'payment_intent.succeeded')"),
      ).rejects.toThrow(/duplicate key/);
    }));
});

describe("tracking and RLS", () => {
  const token = "token-jjjjjjjjjjjjjjjjjjjjjjjjjj";

  it("anon reads an order by token only, without email or ids", () =>
    withClaims(
      url,
      null,
      async (c) => {
        const { rows } = await c.query("select public.get_order_tracking($1) as t", [token]);
        expect(rows[0].t.customer_first_name).toBe("Ada");
        expect(rows[0].t.items).toHaveLength(1);
        expect(JSON.stringify(rows[0].t)).not.toMatch(/ada@example|order_id|"id"/);
        const miss = await c.query("select public.get_order_tracking('token-wrongwrongwrongwrongwrong') as t");
        expect(miss.rows[0].t).toBeNull();
        await expect(c.query("select * from public.orders")).rejects.toThrow(/permission denied/);
      },
      async (c) => {
        await c.query("set local role service_role");
        await place(c, token);
        await c.query("reset role");
      },
    ));

  it("staff see their location's orders; other locations' staff don't", async () => {
    const OTHER = "00000000-0000-4000-8000-000000000099";
    for (const [loc, expected] of [[LOCATION_ID, 1], [OTHER, 0]] as const) {
      let sub = "";
      const n = await withClaims(
        url,
        { get sub() { return sub; }, aal: "aal1" } as never,
        async (c) => (await c.query("select id from public.orders")).rows.length,
        async (c) => {
          await c.query("insert into public.locations (id, name, slug) values ($1, 'Other', 'other') on conflict do nothing", [OTHER]);
          await c.query("set local role service_role");
          await place(c, "token-kkkkkkkkkkkkkkkkkkkkkkkkkk");
          await c.query("reset role");
          sub = await createStaff(c, "chef", { locationId: loc });
        },
      );
      expect(n).toBe(expected);
    }
  });
});
