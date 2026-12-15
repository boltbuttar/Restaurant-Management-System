/** Order lifecycle: legal transitions, role rules, payment gates, live updates. */
import { createHash } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, inject, it } from "vitest";
import { closePool, createStaff, LOCATION_ID, withClaims } from "./harness";

const url = inject("dbUrl");
afterAll(closePool);

type Role = "owner" | "manager" | "chef" | "waiter" | "cashier";
const TOKEN = "lifecycle-token-aaaaaaaaaaaa";
const hash = createHash("sha256").update(TOKEN).digest();

/** A placed order, then `fn` as a staff member with helpers bound to it. */
function scenario<T>(
  role: Role,
  opts: { method?: "card" | "counter"; paid?: boolean; status?: string; aal?: "aal1" | "aal2" },
  fn: (c: pg.PoolClient, orderId: string) => Promise<T>,
) {
  let sub = "";
  let id = "";
  return withClaims(
    url,
    { get sub() { return sub; }, aal: opts.aal ?? "aal2" } as never,
    (c) => fn(c, id),
    async (c) => {
      sub = await createStaff(c, role);
      const { rows } = await c.query("select * from public.place_order($1, $2, $3, $4)", [
        LOCATION_ID,
        {
          customer_name: "Ada L", customer_email: "ada@example.test", pickup_at: new Date().toISOString(),
          subtotal_cents: 2000, tax_cents: 165, total_cents: 2165, payment_method: opts.method ?? "counter",
        },
        JSON.stringify([
          { name: "Burger", unit_price_cents: 1500, quantity: 1, prep_station: "grill" },
          { name: "Fries", unit_price_cents: 500, quantity: 1, prep_station: "fryer" },
        ]),
        hash,
      ]);
      id = rows[0].order_id;
      if (opts.method === "card") await c.query("update public.orders set stripe_payment_intent_id = 'pi_x' where id = $1", [id]);
      if (opts.paid) await c.query("update public.orders set payment_status = 'paid' where id = $1", [id]);
      if (opts.status) await c.query("update public.orders set status = $2 where id = $1", [id, opts.status]);
    },
  );
}
const go = (c: pg.PoolClient, id: string, to: string, reason: string | null = null) =>
  c.query("select public.transition_order($1, $2, $3)", [id, to, reason]);

describe("transition_order", () => {
  it("walks the whole pickup flow, stamping times and recording who did it", () =>
    scenario("manager", { paid: true }, async (c, id) => {
      for (const s of ["accepted", "preparing", "ready", "picked_up"]) await go(c, id, s);
      const { rows: [o] } = await c.query("select * from public.orders where id = $1", [id]);
      expect([o.accepted_at, o.preparing_at, o.ready_at, o.completed_at].every(Boolean)).toBe(true);
      const ev = await c.query("select to_status, actor_id from public.order_status_events where order_id = $1 order by id", [id]);
      expect(ev.rows.map((r) => r.to_status)).toEqual(["received", "accepted", "preparing", "ready", "picked_up"]);
      expect(ev.rows.slice(1).every((r) => r.actor_id)).toBe(true);
    }));

  it.each([
    ["received", "ready"],
    ["received", "picked_up"],
    ["preparing", "accepted"],
    ["picked_up", "preparing"],
    ["cancelled", "accepted"],
    ["ready", "served"], // pickup orders are picked up, not served
  ])("refuses %s -> %s", (from, to) =>
    expect(scenario("manager", { paid: true, status: from }, (c, id) => go(c, id, to))).rejects.toThrow(/illegal transition/));

  it("is a no-op when another screen already did it", () =>
    scenario("chef", { status: "preparing" }, async (c, id) => {
      await go(c, id, "preparing");
      const ev = await c.query("select 1 from public.order_status_events where order_id = $1", [id]);
      expect(ev.rows).toHaveLength(1);
    }));

  it("splits kitchen and front-of-house duties", async () => {
    await expect(scenario("waiter", { status: "accepted" }, (c, id) => go(c, id, "preparing"))).rejects.toThrow(/may not/);
    await expect(scenario("chef", { status: "ready", paid: true }, (c, id) => go(c, id, "picked_up"))).rejects.toThrow(/may not/);
    await scenario("cashier", { status: "ready", paid: true }, (c, id) => go(c, id, "picked_up"));
    await scenario("chef", { status: "ready" }, (c, id) => go(c, id, "preparing")); // recall
  });

  it("limits cancelling by stage and payment, and wants a reason", async () => {
    await scenario("cashier", {}, (c, id) => go(c, id, "cancelled", "Guest changed their mind"));
    await expect(scenario("cashier", { method: "card", paid: true }, (c, id) => go(c, id, "cancelled", "x"))).rejects.toThrow(/may not/);
    await expect(scenario("cashier", { status: "preparing" }, (c, id) => go(c, id, "cancelled", "x"))).rejects.toThrow(/may not/);
    await expect(scenario("chef", {}, (c, id) => go(c, id, "cancelled", "x"))).rejects.toThrow(/may not/);
    await expect(scenario("manager", {}, (c, id) => go(c, id, "cancelled", "  "))).rejects.toThrow(/reason/);
    await scenario("manager", { status: "ready" }, (c, id) => go(c, id, "cancelled", "Dropped"));
  });

  it("records counter money as returned on cancel, but leaves card refunds to Stripe", async () => {
    const after = (method: "card" | "counter") =>
      scenario("manager", { method, paid: true }, async (c, id) => {
        await go(c, id, "cancelled", "Out of stock");
        return (await c.query("select payment_status s from public.orders where id = $1", [id])).rows[0].s;
      });
    expect(await after("counter")).toBe("refunded");
    expect(await after("card")).toBe("paid");
  });

  it("requires MFA for managers and staff of the same location", async () => {
    await expect(scenario("manager", { aal: "aal1" }, (c, id) => go(c, id, "accepted"))).rejects.toThrow(/not found/);
  });

  it("never cooks an unpaid card order or hands over an unpaid counter order", async () => {
    await expect(scenario("chef", { method: "card" }, (c, id) => go(c, id, "accepted"))).rejects.toThrow(/not paid/);
    await scenario("cashier", { status: "ready" }, async (c, id) => {
      await c.query("savepoint s");
      await expect(go(c, id, "picked_up")).rejects.toThrow(/payment first/);
      await c.query("rollback to savepoint s");
      await c.query("select public.take_counter_payment($1)", [id]);
      await go(c, id, "picked_up");
    });
  });

  it("gives staff no direct UPDATE on orders", () =>
    expect(scenario("owner", {}, (c, id) => c.query("update public.orders set status = 'ready' where id = $1", [id]))).rejects.toThrow(/permission denied/));
});

describe("kitchen items", () => {
  it("starts the order on the first item and marks all items ready with the order", () =>
    scenario("chef", { status: "accepted" }, async (c, id) => {
      const { rows } = await c.query("select id from public.order_items where order_id = $1 order by sort", [id]);
      await c.query("select public.set_order_item_status($1, 'ready')", [rows[0].id]);
      const { rows: [o] } = await c.query("select status from public.orders where id = $1", [id]);
      expect(o.status).toBe("preparing");
      await go(c, id, "ready");
      const left = await c.query("select 1 from public.order_items where order_id = $1 and kitchen_status <> 'ready'", [id]);
      expect(left.rows).toHaveLength(0);
    }));

  it("is for the kitchen only", () =>
    expect(
      scenario("waiter", { status: "accepted" }, async (c, id) => {
        const { rows } = await c.query("select id from public.order_items where order_id = $1", [id]);
        await c.query("select public.set_order_item_status($1, 'ready')", [rows[0].id]);
      }),
    ).rejects.toThrow(/not allowed/));
});

describe("snapshots", () => {
  it("shows the kitchen payable orders only", async () => {
    const count = (c: pg.PoolClient) => c.query("select jsonb_array_length(public.get_kitchen_orders($1)) as n", [LOCATION_ID]).then((r) => r.rows[0].n);
    expect(await scenario("chef", {}, count)).toBe(1);
    expect(await scenario("chef", { method: "card" }, count)).toBe(0);
    expect(await scenario("chef", { method: "card", paid: true }, count)).toBe(1);
  });

  it("exposes only numbers on the public board", () =>
    scenario("chef", { status: "preparing" }, async (c) => {
      await c.query("set local role anon");
      const { rows } = await c.query("select public.get_pickup_board($1) as b", [LOCATION_ID]);
      expect(rows[0].b).toEqual({ preparing: [expect.any(Number)], ready: [] });
    }));
});

describe("live updates", () => {
  it("broadcasts to ops (private), board and the guest's own topic, without personal data", () =>
    scenario("chef", { status: "accepted" }, async (c, id) => {
      await c.query("reset role");
      await c.query("delete from realtime.messages");
      await c.query("set local role authenticated");
      await go(c, id, "preparing");
      await c.query("reset role");
      const { rows } = await c.query("select topic, private, payload from realtime.messages order by topic");
      expect(rows.map((r) => [r.topic, r.private])).toEqual([
        [`board:${LOCATION_ID}`, false],
        [`ops:${LOCATION_ID}`, true],
        [`order:${hash.toString("hex")}`, false],
      ]);
      expect(JSON.stringify(rows)).not.toMatch(/Ada|example\.test/);
    }));

  it("stays silent for unpaid card orders", () =>
    scenario("chef", { method: "card" }, async (c) => {
      await c.query("reset role");
      // Seeded tables announce themselves on the floor channel; orders must not.
      expect((await c.query("select 1 from realtime.messages where topic not like 'floor:%'")).rows).toHaveLength(0);
    }));

  it("lets only that location's staff join the ops channel", async () => {
    const visible = async (c: pg.PoolClient, topic: string) => {
      await c.query("select set_config('realtime.topic', $1, true)", [topic]);
      return (await c.query("select 1 from realtime.messages")).rows.length > 0;
    };
    await scenario("waiter", {}, async (c) => {
      expect(await visible(c, `ops:${LOCATION_ID}`)).toBe(true);
      expect(await visible(c, "ops:00000000-0000-4000-8000-000000000099")).toBe(false);
      expect(await visible(c, "ops:garbage")).toBe(false);
    });
    await scenario("manager", { aal: "aal1" }, async (c) => expect(await visible(c, `ops:${LOCATION_ID}`)).toBe(false));
  });
});

describe("server-only payment functions", () => {
  const asService = async (c: pg.PoolClient) => { await c.query("reset role"); await c.query("set local role service_role"); };

  it("records a late payment on a cancelled order without confirming it, then refunds", () =>
    scenario("manager", { method: "card", status: "cancelled" }, async (c, id) => {
      await asService(c);
      expect((await c.query("select public.mark_order_paid('pi_x', 2165) as r")).rows[0].r).toBe(false);
      const status = async () => (await c.query("select payment_status s from public.orders where id = $1", [id])).rows[0].s;
      expect(await status()).toBe("paid");
      await c.query("select public.mark_order_refunded('pi_x', 500)");
      expect(await status()).toBe("partially_refunded");
      await c.query("select public.mark_order_refunded('pi_x', 2165)");
      expect(await status()).toBe("refunded");
    }));

  it("cleans up abandoned card orders but never paid or counter ones", async () => {
    const run = async (c: pg.PoolClient, id: string) => {
      await asService(c);
      return (await c.query("select public.cancel_abandoned_order($1) as r", [id])).rows[0].r;
    };
    expect(await scenario("chef", { method: "card" }, run)).toBe(true);
    expect(await scenario("chef", { method: "card", paid: true }, run)).toBe(false);
    expect(await scenario("chef", {}, run)).toBe(false);
  });

  it("is closed to staff", () =>
    expect(scenario("owner", { method: "card", paid: true }, (c) => c.query("select public.mark_order_refunded('pi_x', 1)"))).rejects.toThrow(/permission denied/));
});

describe("order numbers", () => {
  it("count per pickup day, so a pre-order never clashes with that day's orders", () =>
    withClaims(url, { role: "service_role" }, async (c) => {
      const place = async (pickup: string, n: number) => {
        const { rows } = await c.query("select order_number from public.place_order($1, $2, $3, $4)", [
          LOCATION_ID,
          { customer_name: "A", customer_email: "a@example.test", pickup_at: pickup, subtotal_cents: 100, tax_cents: 0, total_cents: 100, payment_method: "counter" },
          JSON.stringify([{ name: "X", unit_price_cents: 100, quantity: 1 }]),
          createHash("sha256").update(`n${n}`).digest(),
        ]);
        return rows[0].order_number;
      };
      expect(await place("2030-01-02T18:00:00Z", 1)).toBe(1);
      expect(await place("2030-01-03T18:00:00Z", 2)).toBe(1);
      expect(await place("2030-01-03T19:00:00Z", 3)).toBe(2);
    }));
});
