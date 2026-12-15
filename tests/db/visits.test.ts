/** Walk-ins, table QR ordering, the visit's bill, pre-orders and the waitlist. */
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, inject, it } from "vitest";
import { closePool, createStaff, LOCATION_ID, withClaims } from "./harness";

const url = inject("dbUrl");
afterAll(closePool);

type Role = "owner" | "manager" | "chef" | "waiter" | "cashier";
const sha = (t: string) => createHash("sha256").update(t, "utf8").digest();
const T = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
const detail = (p: Promise<unknown>) => p.then(() => "ok", (e: { detail?: string; code?: string }) => e.detail ?? e.code);

/**
 * One transaction that can switch between "signed-in staff" and "our server"
 * (service role), because a real visit involves both.
 */
function visit<R>(role: Role, fn: (h: ReturnType<typeof helpers>) => Promise<R>) {
  let sub = "";
  return withClaims(url, { role: "service_role" } as never, (c) => fn(helpers(c, () => sub)), async (c) => { sub = await createStaff(c, role); });
}
function helpers(c: pg.PoolClient, sub: () => string) {
  const as = async (role: "authenticated" | "service_role" | "anon") => {
    await c.query(`reset role; set local role ${role}`);
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(role === "authenticated" ? { role, sub: sub(), aal: "aal2" } : { role })]);
  };
  const one = async (role: "authenticated" | "service_role" | "anon", sql: string, params: unknown[] = []) => {
    await as(role);
    return (await c.query(sql, params)).rows[0];
  };
  const item = (cents: number) => JSON.stringify([{ name: "Burger", unit_price_cents: cents, quantity: 1, prep_station: "grill" }]);
  const h = {
    c, one,
    /** Expect a refusal without losing the transaction. */
    refused: async (p: () => Promise<unknown>) => {
      await c.query("savepoint s");
      const d = await detail(p());
      await c.query("rollback to savepoint s");
      return d;
    },
    qr: async (n: number) => (await one("service_role", "select qr_token from public.dining_tables where id = $1", [T(n)])).qr_token as string,
    seat: async (tables: number[], party = 2, name: string | null = null, waitlist: string | null = null) =>
      (await one("authenticated", "select public.seat_walk_in($1, $2, $3, $4, $5) as id", [LOCATION_ID, tables.map(T), party, name, waitlist])).id as string,
    order: async (from: { qr?: string; visit?: string; manage?: string; staff?: boolean; method?: string }, cents = 1000) =>
      one("service_role", "select * from public.place_table_order($1, $2, $3, $4, $5, $6, $7, $8)", [
        LOCATION_ID, from.qr ?? null, from.visit ?? null, from.manage ?? null, from.staff ? sub() : null,
        { subtotal_cents: cents, tax_cents: 0, total_cents: cents, payment_method: from.method ?? "counter" }, item(cents), sha(randomUUID()),
      ]) as Promise<{ order_id: string; order_number: number }>,
    row: (id: string) => one("service_role", "select * from public.orders where id = $1", [id]),
    to: (id: string, status: string) => one("authenticated", "select public.set_reservation_status($1, $2)", [id, status]),
    pay: (id: string, cents: number) => one("authenticated", "select public.take_visit_payment($1, $2) as paid", [id, cents]),
    table: async (n: number) => (await one("service_role", "select status from public.dining_tables where id = $1", [T(n)])).status,
    book: async (n: number, minutes: number, token = randomUUID() as string) => {
      const { id } = await one("authenticated", "select public.staff_save_reservation($1, null, $2, $3) as id", [LOCATION_ID, { party_size: 2, starts_at: inMinutes(minutes), guest_name: "Grace H" }, [T(n)]]);
      await one("service_role", "update public.reservations set manage_token_hash = $2 where id = $1", [id, sha(token)]);
      return { id: id as string, token };
    },
  };
  return h;
}

describe("seating walk-ins", () => {
  it("occupies the table, and only one party fits on it", () =>
    visit("waiter", async (h) => {
      await h.seat([4], 3);
      expect(await h.table(4)).toBe("occupied");
      expect(await h.refused(() => h.seat([4]))).toBe("table_occupied");
      expect(await h.refused(() => h.seat([randomUUID() as never]))).not.toBe("ok");
      await h.one("authenticated", "select public.set_table_status($1, 'needs_cleaning')", [T(5)]);
      expect(await h.refused(() => h.seat([5]))).toBe("table_dirty");
    }));

  it("ends before the table's next booking, and waits for a party that is due now", () =>
    visit("waiter", async (h) => {
      const next = await h.book(4, 40);
      const id = await h.seat([4], 4);
      const { ok } = await h.one("service_role", "select w.ends_at = r.starts_at as ok from public.reservations w, public.reservations r where w.id = $1 and r.id = $2", [id, next.id]);
      expect(ok).toBe(true);
      await h.book(5, -5);
      expect(await h.refused(() => h.seat([5]))).toBe("table_booked_now");
    }));

  it("is not for chefs", () => visit("chef", async (h) => expect(await h.refused(() => h.seat([1]))).toBe("42501")));

  it("seats one of many hosts tapping the same table at once", async () => {
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    const sub = await createStaff(admin as never, "waiter");
    const clients = await Promise.all(Array.from({ length: 8 }, async () => {
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      await c.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ role: "authenticated", sub, aal: "aal2" })]);
      await c.query("set role authenticated");
      return c;
    }));
    try {
      const r = await Promise.all(clients.map((c) => detail(c.query("select public.seat_walk_in($1, $2, 2)", [LOCATION_ID, [T(2)]]))));
      expect(r.filter((x) => x === "ok")).toHaveLength(1);
      expect(r.filter((x) => x === "table_occupied")).toHaveLength(7);
      // And the index holds even without the functions.
      await expect(admin.query(
        `with r as (insert into public.reservations (location_id, party_size, starts_at, ends_at, status, source, guest_name)
                    values ($1, 2, now() + interval '3 days', now() + interval '73 hours', 'confirmed', 'phone', 'X') returning id)
         insert into public.reservation_tables (reservation_id, table_id, during, is_seated) select id, $2, tstzrange(now() + interval '3 days', now() + interval '73 hours'), false from r`,
        [LOCATION_ID, T(2)])).resolves.toBeTruthy();
      await expect(admin.query("update public.reservations set status = 'seated' where guest_name = 'X'")).rejects.toThrow(/reservation_tables_one_party/);
    } finally {
      await admin.query("delete from public.reservations where guest_name in ('X', 'Walk-in')");
      await admin.query("update public.dining_tables set status = 'available' where id = $1", [T(2)]);
      await admin.query("delete from auth.users where id = $1", [sub]);
      await admin.query("delete from realtime.messages"); // committed for real; other tests count these
      await Promise.all([admin, ...clients].map((c) => c.end()));
    }
  });
});

describe("ordering at the table", () => {
  it("works from the QR code only while a party is seated there", () =>
    visit("waiter", async (h) => {
      const qr = await h.qr(4);
      expect(await h.refused(() => h.order({ qr }))).toBe("not_seated");
      await h.seat([4], 2);
      const o = await h.row((await h.order({ qr })).order_id);
      expect(o).toMatchObject({ type: "dine_in", status: "received", table_label: "Table 4", customer_name: "Table 4", customer_email: null, is_held: false });
      expect(await h.refused(() => h.order({ qr: "0".repeat(32) }))).toBe("not_seated");
    }));

  it("joined tables share one bill, and each code shows only its own party", () =>
    visit("waiter", async (h) => {
      const id = await h.seat([7, 8], 10, "Ada Lovelace");
      await h.order({ qr: await h.qr(7) }, 1500);
      await h.order({ qr: await h.qr(8) }, 500);
      const { t } = await h.one("anon", "select public.get_table($1) as t", [await h.qr(8)]);
      expect(t).toMatchObject({ label: "8", seated: true });
      expect(t.orders).toHaveLength(2);
      expect(JSON.stringify(t)).not.toContain("Ada");
      const other = await h.one("anon", "select public.get_table($1) as t", [await h.qr(1)]);
      expect(other.t).toMatchObject({ seated: false, orders: [] });
      expect((await h.pay(id, 2000)).paid).toBe(2000);
    }));

  it("hides a finished party's orders from the next one", () =>
    visit("waiter", async (h) => {
      const qr = await h.qr(1);
      const id = await h.seat([1]);
      const { order_id } = await h.order({ qr });
      await h.pay(id, 1000);
      await h.one("service_role", "update public.orders set status = 'ready' where id = $1", [order_id]);
      await h.to(id, "completed");
      await h.one("authenticated", "select public.set_table_status($1, 'available')", [T(1)]);
      await h.seat([1]);
      expect((await h.one("anon", "select public.get_table($1) as t", [qr])).t.orders).toEqual([]);
    }));

  it("records which staff member took an order, already accepted", () =>
    visit("waiter", async (h) => {
      const { order_id } = await h.order({ visit: await h.seat([1]), staff: true });
      expect((await h.row(order_id)).status).toBe("accepted");
      const ev = await h.one("service_role", "select actor_id from public.order_status_events where order_id = $1 and to_status = 'accepted'", [order_id]);
      expect(ev.actor_id).toBeTruthy();
    }));

  it("a replaced QR code stops working; only managers replace it", async () => {
    await visit("waiter", async (h) => expect(await h.refused(() => h.one("authenticated", "select public.rotate_table_qr($1)", [T(1)]))).toBe("42501"));
    await visit("manager", async (h) => {
      const old = await h.qr(1);
      await h.seat([1]);
      await h.one("authenticated", "select public.rotate_table_qr($1)", [T(1)]);
      expect(await h.refused(() => h.order({ qr: old }))).toBe("not_seated");
      await h.order({ qr: await h.qr(1) });
    });
  });

  it("can't be called from a browser", () =>
    visit("waiter", async (h) => {
      const id = await h.seat([1]);
      const call = (role: "anon" | "authenticated") => h.refused(() => h.one(role, "select * from public.place_table_order($1, null, $2, null, null, '{}', '[]', $3)", [LOCATION_ID, id, sha("x")]));
      expect(await call("anon")).toBe("42501");
      expect(await call("authenticated")).toBe("42501");
      expect(await h.refused(() => h.one("anon", "select qr_token from public.dining_tables"))).toBe("42501");
    }));

  it("tells the table, the kitchen and the floor, without guest data", () =>
    visit("waiter", async (h) => {
      const qr = await h.qr(1);
      await h.seat([1], 2, "Ada Lovelace");
      await h.order({ qr });
      await h.c.query("reset role");
      const { rows } = await h.c.query("select topic, private, payload::text from realtime.messages");
      const topics = new Set(rows.map((r) => r.topic));
      expect(topics).toContain(`table:${sha(qr).toString("hex")}`);
      expect(topics).toContain(`ops:${LOCATION_ID}`);
      expect(rows.filter((r) => !r.topic.startsWith("table:") && !r.topic.startsWith("wait:") && !r.topic.startsWith("order:")).every((r) => r.private)).toBe(true);
      expect(JSON.stringify(rows)).not.toContain("Ada");
      expect(JSON.stringify(rows)).not.toContain(qr);
    }));
});

describe("the bill", () => {
  it("must be paid, and the food out, before guests leave", () =>
    visit("waiter", async (h) => {
      const id = await h.seat([1]);
      const { order_id } = await h.order({ visit: id });
      expect(await h.refused(() => h.to(id, "completed"))).toBe("unpaid_bill");
      expect(await h.refused(() => h.to(id, "cancelled"))).toBe("has_orders");
      await h.pay(id, 1000);
      expect(await h.refused(() => h.to(id, "completed"))).toBe("orders_open");
      await h.one("service_role", "update public.orders set status = 'ready' where id = $1", [order_id]);
      await h.to(id, "completed");
      expect((await h.row(order_id)).status).toBe("served");
      expect(await h.table(1)).toBe("needs_cleaning");
    }));

  it("refuses a payment when the bill changed in the meantime", () =>
    visit("cashier", async (h) => {
      const id = await h.seat([1]);
      await h.order({ visit: id }, 1000);
      await h.order({ visit: id }, 700);
      expect(await h.refused(() => h.pay(id, 1000))).toBe("bill_changed");
      await h.pay(id, 1700);
      expect((await h.pay(id, 0)).paid).toBe(0);
    }));

  it("lets staff undo a mistaken seating", () =>
    visit("waiter", async (h) => {
      const id = await h.seat([1]);
      expect(await h.refused(() => h.to(id, "confirmed"))).toBe("illegal_transition");
      await h.to(id, "cancelled");
      expect(await h.table(1)).toBe("available");
      await h.seat([1]);
    }));

  it("leaves unpaid card orders out until the card goes through", () =>
    visit("waiter", async (h) => {
      const id = await h.seat([1]);
      await h.order({ visit: id, method: "card" });
      expect((await h.one("anon", "select public.get_table($1) as t", [await h.qr(1)])).t.orders).toEqual([]);
      await h.to(id, "completed");
    }));
});

describe("food pre-ordered with a reservation", () => {
  const kitchen = async (h: ReturnType<typeof helpers>) => (await h.one("authenticated", "select public.get_kitchen_orders($1) as k", [LOCATION_ID])).k as { is_held: boolean }[];

  it("is held until the guests sit down, then goes to the kitchen and the bill", () =>
    visit("manager", async (h) => {
      const r = await h.book(4, 90);
      const { order_id } = await h.order({ manage: r.token });
      expect(await h.row(order_id)).toMatchObject({ is_held: true, customer_name: "Grace H", table_label: null });
      expect((await kitchen(h)).map((k) => k.is_held)).toEqual([true]);
      expect(await h.refused(() => h.one("authenticated", "select public.transition_order($1, 'accepted')", [order_id]))).not.toBe("ok");
      await h.to(r.id, "seated");
      expect(await h.row(order_id)).toMatchObject({ is_held: false, table_label: "Table 4" });
      await h.pay(r.id, 1000);
    }));

  it("is cancelled with the reservation, and can be taken back by the guest", () =>
    visit("waiter", async (h) => {
      const r = await h.book(4, 90);
      const a = await h.order({ manage: r.token }), b = await h.order({ manage: r.token });
      await h.one("service_role", "select public.cancel_preorder($1, $2)", [r.token, a.order_number]);
      expect((await h.row(a.order_id)).status).toBe("cancelled");
      await h.one("service_role", "select public.guest_cancel_reservation($1)", [r.token]);
      expect(await h.row(b.order_id)).toMatchObject({ status: "cancelled", cancel_reason: "Reservation cancelled" });
      expect(await h.refused(() => h.order({ manage: r.token }))).toBe("closed");
    }));

  it("goes back on hold when seating is undone, unless cooking started", () =>
    visit("manager", async (h) => {
      const r = await h.book(4, 30);
      const { order_id } = await h.order({ manage: r.token });
      await h.to(r.id, "seated");
      await h.to(r.id, "confirmed");
      expect((await h.row(order_id)).is_held).toBe(true);
      await h.to(r.id, "seated");
      await h.one("authenticated", "select public.transition_order($1, 'accepted')", [order_id]);
      expect(await h.refused(() => h.to(r.id, "confirmed"))).toBe("has_orders");
    }));
});

describe("waitlist", () => {
  const join = async (h: ReturnType<typeof helpers>, name: string, party: number, token: string) =>
    (await h.one("service_role", "select public.join_waitlist($1, $2, $3) as id", [LOCATION_ID, { guest_name: name, party_size: party, quoted_minutes: 20, guest_phone: "+15125550100" }, sha(token)])).id as string;
  const entry = async (h: ReturnType<typeof helpers>, token: string) => (await h.one("anon", "select public.get_waitlist_entry($1) as w", [token])).w;

  it("shows guests their place, and seating moves them off the list", () =>
    visit("waiter", async (h) => {
      const a = await join(h, "Ada Lovelace", 2, "wait-a");
      await h.one("service_role", "update public.waitlist_entries set created_at = now() - interval '5 minutes' where id = $1", [a]);
      const b = await join(h, "Grace Hopper", 4, "wait-b");
      expect(await entry(h, "wait-b")).toMatchObject({ ahead: 1, status: "waiting", first_name: "Grace" });
      const visitId = await h.seat([1], 2, null, a);
      expect((await h.one("service_role", "select guest_name from public.reservations where id = $1", [visitId])).guest_name).toBe("Ada Lovelace");
      expect(await entry(h, "wait-a")).toMatchObject({ status: "seated" });
      expect(await entry(h, "wait-b")).toMatchObject({ ahead: 0 });
      expect(await h.refused(() => h.seat([3], 2, null, a))).toBe("waitlist_gone");
      expect((await h.one("authenticated", "select public.set_waitlist_status($1, 'notified') as ok", [b])).ok).toBe(true);
      expect((await h.one("authenticated", "select public.set_waitlist_status($1, 'notified') as ok", [b])).ok).toBe(false);
      await h.one("service_role", "select public.leave_waitlist('wait-b')");
      expect(await entry(h, "wait-b")).toMatchObject({ status: "left" });
    }));

  it("is hidden from chefs and the public", async () => {
    await visit("chef", async (h) => {
      await join(h, "Ada", 2, "wait-c");
      expect((await h.one("authenticated", "select count(*)::int n from public.waitlist_entries")).n).toBe(0);
      expect(await h.refused(() => h.one("anon", "select * from public.waitlist_entries"))).toBe("42501");
    });
  });
});
