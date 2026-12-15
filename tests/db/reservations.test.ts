/** Reservations: no double booking (even concurrently), roles, guest links, floor. */
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, inject, it } from "vitest";
import { closePool, createStaff, LOCATION_ID, withClaims } from "./harness";

const url = inject("dbUrl");
afterAll(closePool);

const SERVICE = { role: "service_role" } as const;
const sha = (t: string) => createHash("sha256").update(t, "utf8").digest();
const AT = "2030-06-04T23:00:00Z"; // a Tuesday, 6 PM in Austin
const later = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();

type Book = { party?: number; at?: string; token?: string; max?: number; status?: string; table?: string | null };
async function book(c: pg.PoolClient | pg.Client, { party = 2, at = AT, token, max = 0, status = "confirmed", table = null }: Book = {}) {
  const id = randomUUID();
  await c.query("select public.book_reservation($1, $2, $3, $4, $5, $6)", [
    LOCATION_ID, id,
    { party_size: party, starts_at: at, status, guest_name: "Ada L", guest_email: "ada@example.test", notes: "Window please" },
    sha(token ?? id), max, table,
  ]);
  return id;
}
const tableOf = async (c: pg.PoolClient, id: string) =>
  (await c.query("select t.label from public.reservation_tables rt join public.dining_tables t on t.id = rt.table_id where reservation_id = $1 order by 1", [id])).rows.map((r) => r.label);

/** Error detail codes are what the app maps to messages. */
const detail = (p: Promise<unknown>) => p.then(() => "ok", (e: { detail?: string; code?: string }) => e.detail ?? e.code);

/** Like withClaims, with a staff member of `role` created in the same transaction. */
function asStaff<T>(role: "owner" | "manager" | "chef" | "waiter" | "cashier", fn: (c: pg.PoolClient) => Promise<T>, setup?: (c: pg.PoolClient) => Promise<void>) {
  let sub = "";
  return withClaims(url, { get sub() { return sub; }, aal: "aal2" } as never, fn, async (c) => {
    sub = await createStaff(c, role);
    await setup?.(c);
  });
}
const save = (c: pg.PoolClient, id: string | null, data: object, tables: string[] | null = null) =>
  c.query("select public.staff_save_reservation($1, $2, $3, $4) as id", [LOCATION_ID, id, data, tables]).then((r) => r.rows[0].id as string);
const PHONE = { party_size: 2, starts_at: AT, guest_name: "Grace H" };
const T = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;

describe("booking", () => {
  it("picks the smallest table that fits and applies the turn time", () =>
    withClaims(url, SERVICE, async (c) => {
      expect(await tableOf(c, await book(c, { party: 2 }))).toEqual(["1"]);
      const four = await book(c, { party: 4 });
      expect(await tableOf(c, four)).toEqual(["4"]);
      const { rows } = await c.query("select ends_at - starts_at = interval '105 minutes' as ok from public.reservations where id = $1", [four]);
      expect(rows[0].ok).toBe(true);
    }));

  it("says no when every fitting table is taken, and yes again after the turn", () =>
    withClaims(url, SERVICE, async (c) => {
      await book(c, { party: 8 }); // only table 9 seats 8
      await c.query("savepoint s");
      expect(await detail(book(c, { party: 8, at: later(AT, 119) }))).toBe("no_table");
      await c.query("rollback to savepoint s");
      await book(c, { party: 8, at: later(AT, 120) }); // back to back is fine
    }));

  it("never double-books under truly concurrent requests", async () => {
    // Separate connections, committed for real, then cleaned up.
    const at = "2031-01-07T23:00:00Z";
    const clients = await Promise.all(Array.from({ length: 12 }, async () => {
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      return c;
    }));
    try {
      const results = await Promise.all(clients.map((c) => detail(book(c, { party: 8, at }))));
      expect(results.filter((r) => r === "ok")).toHaveLength(1);
      expect(results.filter((r) => r === "no_table")).toHaveLength(11);
    } finally {
      await clients[0].query("delete from public.reservations where starts_at = $1", [at]);
      await clients[0].query("delete from public.customers where email = 'ada@example.test'");
      await Promise.all(clients.map((c) => c.end()));
    }
  });

  it("is protected by the constraint itself, not only by the functions", () =>
    withClaims(url, SERVICE, async (c) => {
      const a = await book(c), b = await book(c);
      await expect(
        c.query("update public.reservation_tables set table_id = (select table_id from public.reservation_tables where reservation_id = $1) where reservation_id = $2", [a, b]),
      ).rejects.toThrow(/reservation_tables_no_overlap/);
    }));

  it("limits arrivals per slot", () =>
    withClaims(url, SERVICE, async (c) => {
      await book(c, { party: 4, max: 6 });
      await c.query("savepoint s");
      expect(await detail(book(c, { party: 4, max: 6 }))).toBe("slot_full");
      await c.query("rollback to savepoint s");
      await book(c, { party: 2, max: 6 });
    }));
});

describe("choosing a table", () => {
  it("gives the guest the table they chose, and names it on their page", () =>
    withClaims(url, SERVICE, async (c) => {
      const id = await book(c, { party: 2, table: T(5), token: "picker" });
      expect(await tableOf(c, id)).toEqual(["5"]);
      await book(c, { party: 2, token: "no-choice" });
      const { rows } = await c.query("select public.get_reservation('picker') ->> 'table' as chosen, public.get_reservation('no-choice') ->> 'table' as ours");
      expect(rows[0]).toEqual({ chosen: "5, Main room", ours: null });
    }));

  it("refuses a table that is booked, the wrong size, or not offered online", () =>
    withClaims(url, SERVICE, async (c) => {
      await book(c, { party: 2, table: T(5) });
      await c.query("update public.dining_tables set is_bookable = false where id = $1", [T(6)]);
      await c.query("savepoint s");
      for (const [o, code] of [
        [{ party: 2, table: T(5), at: later(AT, 45) }, "table_taken"],
        [{ party: 4, table: T(1) }, "bad_table"], // two seats
        [{ party: 2, table: T(9) }, "bad_table"], // kept for 6 or more
        [{ party: 2, table: T(6) }, "bad_table"],
        [{ party: 2, table: randomUUID() }, "bad_table"],
      ] as const) {
        expect(await detail(book(c, o))).toBe(code);
        await c.query("rollback to savepoint s");
      }
    }));

  it("lets only the server book", () =>
    withClaims(url, null, async (c) => {
      await expect(book(c, { table: T(5) })).rejects.toThrow(/permission denied/);
    }));

  it("keeps the chosen table when the new time allows it, and moves the party when not", () =>
    withClaims(url, SERVICE, async (c) => {
      const move = (at: string) => c.query("select public.guest_change_reservation('mover', 2, $1, null, 'confirmed', 0)", [at]);
      const id = await book(c, { party: 2, table: T(5), token: "mover" });
      await book(c, { party: 4, table: T(5), at: later(AT, 300) });
      await move(later(AT, 60));
      expect(await tableOf(c, id)).toEqual(["5"]);
      await move(later(AT, 300));
      expect(await tableOf(c, id)).toEqual(["1"]);
    }));
});

describe("guest link", () => {
  const change = (c: pg.PoolClient, token: string, party: number, at: string) =>
    c.query("select public.guest_change_reservation($1, $2, $3, null, 'confirmed', 0)", [token, party, at]);

  it("moves a booking, freeing the old time, and cancels once", () =>
    withClaims(url, SERVICE, async (c) => {
      const id = await book(c, { party: 8, token: "guest-a" });
      await change(c, "guest-a", 8, later(AT, 30)); // overlaps only itself
      await change(c, "guest-a", 8, later(AT, 240));
      await book(c, { party: 8 });
      const first = await c.query("select public.guest_cancel_reservation('guest-a') as id");
      expect(first.rows[0].id).toBe(id);
      const again = await c.query("select public.guest_cancel_reservation('guest-a') as id");
      expect(again.rows[0].id).toBeNull();
      await book(c, { party: 8, at: later(AT, 240) });
      await c.query("savepoint s");
      expect(await detail(change(c, "guest-a", 2, AT))).toBe("closed");
    }));

  it("keeps the original booking when the new time is full", () =>
    withClaims(url, SERVICE, async (c) => {
      await book(c, { party: 8, at: later(AT, 240) });
      const id = await book(c, { party: 8, token: "guest-b" });
      await c.query("savepoint s");
      expect(await detail(change(c, "guest-b", 8, later(AT, 240)))).toBe("no_table");
      await c.query("rollback to savepoint s");
      expect(await tableOf(c, id)).toEqual(["9"]);
    }));

  it("shows anonymous visitors only the booking behind their token, without staff notes", () =>
    withClaims(url, null, async (c) => {
      const { rows } = await c.query("select public.get_reservation('guest-c') as r, public.get_reservation('nope') as none");
      expect(rows[0].none).toBeNull();
      expect(rows[0].r).toMatchObject({ party_size: 2, guest_name: "Ada L" });
      expect(Object.keys(rows[0].r)).not.toContain("staff_notes");
      await c.query("savepoint s");
      await expect(c.query("select * from public.reservations")).rejects.toThrow(/permission denied/);
      await c.query("rollback to savepoint s");
      await expect(c.query("select public.guest_cancel_reservation('guest-c')")).rejects.toThrow(/permission denied/);
    }, async (c) => { await book(c, { token: "guest-c" }); }));
});

describe("staff", () => {
  it("front of house can book any table or several; chefs can't see or book", async () => {
    await asStaff("waiter", async (c) => {
      expect(await tableOf(c, await save(c, null, { ...PHONE, party_size: 9 }, [T(7), T(8)]))).toEqual(["7", "8"]);
      await c.query("savepoint s");
      expect(await detail(save(c, null, PHONE, [T(8)]))).toBe("table_taken");
      await c.query("rollback to savepoint s");
      expect(await detail(save(c, null, PHONE, [randomUUID()]))).toBe("bad_table");
    });
    await asStaff("chef", async (c) => {
      expect((await c.query("select 1 from public.reservations")).rows).toHaveLength(0);
      expect(await detail(save(c, null, PHONE))).toBe("42501");
    }, async (c) => { await book(c); });
  });

  it("seats, finishes and cleans a table", () =>
    asStaff("waiter", async (c) => {
      const status = async () => (await c.query("select status from public.dining_tables where id = $1", [T(1)])).rows[0].status;
      const set = (id: string, to: string) => c.query("select public.set_reservation_status($1, $2)", [id, to]);
      const id = await save(c, null, PHONE, [T(1)]);
      const next = await save(c, null, { ...PHONE, starts_at: later(AT, 120) }, [T(1)]);
      await set(id, "seated");
      expect(await status()).toBe("occupied");
      await c.query("savepoint s");
      expect(await detail(set(next, "seated"))).toBe("table_occupied");
      await c.query("rollback to savepoint s");
      expect(await detail(c.query("select public.set_table_status($1, 'available')", [T(1)]))).toBe("guests_seated");
      await c.query("rollback to savepoint s");
      await set(id, "completed");
      expect(await status()).toBe("needs_cleaning");
      await c.query("select public.set_table_status($1, 'available')", [T(1)]);
      expect(await status()).toBe("available");
      expect(await detail(set(id, "seated"))).toBe("illegal_transition");
    }));

  it("a late no-show gets the table back only if it is still free", () =>
    asStaff("cashier", async (c) => {
      const set = (id: string, to: string) => c.query("select public.set_reservation_status($1, $2)", [id, to]);
      const id = await save(c, null, PHONE, [T(1)]);
      await set(id, "no_show");
      const other = await save(c, null, PHONE, [T(1)]);
      await c.query("savepoint s");
      expect(await detail(set(id, "confirmed"))).toBe("table_taken");
      await c.query("rollback to savepoint s");
      await set(other, "cancelled");
      await set(id, "confirmed");
    }));

  it("only managers edit the floor plan, and booked tables can't be removed", async () => {
    const plan = async (c: pg.PoolClient, drop: string) =>
      JSON.stringify((await c.query("select id, label, area, seats_min, seats_max, shape, x, y, w, h, is_bookable from public.dining_tables where is_active and id <> $1", [drop])).rows);
    await asStaff("waiter", async (c) => {
      expect(await detail(c.query("select public.save_floor_plan($1, $2)", [LOCATION_ID, await plan(c, T(9))]))).toBe("42501");
    });
    await asStaff("manager", async (c) => {
      const p = await plan(c, T(9));
      await c.query("select public.save_floor_plan($1, $2)", [LOCATION_ID, p]);
      expect((await c.query("select count(*)::int n from public.dining_tables where is_active")).rows[0].n).toBe(12);
      // swapping two labels works
      const swapped = p.replace('"label":"1"', '"label":"tmp"').replace('"label":"2"', '"label":"1"').replace('"label":"tmp"', '"label":"2"');
      await c.query("select public.save_floor_plan($1, $2)", [LOCATION_ID, swapped]);
      await save(c, null, PHONE, [T(3)]);
      expect(await detail(c.query("select public.save_floor_plan($1, $2)", [LOCATION_ID, await plan(c, T(3))]))).toBe("table_in_use");
    });
  });

  it("returns the live floor with bookings", () =>
    asStaff("waiter", async (c) => {
      const soon = new Date(Date.now() + 3_600_000).toISOString();
      await save(c, null, { ...PHONE, starts_at: soon }, [T(2)]);
      const { rows } = await c.query("select public.get_floor($1) as f", [LOCATION_ID]);
      expect(rows[0].f).toHaveLength(13);
      expect(rows[0].f.find((t: { label: string }) => t.label === "2").bookings[0]).toMatchObject({ guest_name: "Grace H", status: "confirmed" });
    }));

  it("sends floor updates on a private staff channel without guest data", () =>
    asStaff("waiter", async (c) => {
      await save(c, null, PHONE);
      await c.query("select set_config('realtime.topic', $1, true)", [`floor:${LOCATION_ID}`]);
      const { rows } = await c.query("select topic, private, payload from realtime.messages");
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.private && r.topic === `floor:${LOCATION_ID}`)).toBe(true);
      expect(JSON.stringify(rows)).not.toContain("Grace");
    }));
});

describe("jobs", () => {
  it("claims each reminder once, the day before, in daytime", () =>
    withClaims(url, SERVICE, async (c) => {
      const id = await book(c);
      const claim = async (now: string) =>
        (await c.query("select public.claim_reservation_reminders(50, $1) as id", [now])).rows.map((r) => r.id);
      expect(await claim("2030-06-02T15:00:00Z")).toEqual([]); // two days before
      expect(await claim("2030-06-03T11:00:00Z")).toEqual([]); // 6 AM
      expect(await claim("2030-06-03T15:00:00Z")).toEqual([id]);
      expect(await claim("2030-06-03T16:00:00Z")).toEqual([]);
    }));

  it("closes stale bookings and frees forgotten tables", () =>
    withClaims(url, SERVICE, async (c) => {
      const past = new Date(Date.now() - 24 * 3_600_000).toISOString();
      const a = await book(c, { at: past }), b = await book(c, { at: past, status: "pending" }), s = await book(c, { at: past });
      await c.query("update public.reservations set status = 'seated' where id = $1", [s]);
      await c.query("update public.dining_tables set status = 'occupied' where id = (select table_id from public.reservation_tables where reservation_id = $1)", [s]);
      expect((await c.query("select public.close_stale_reservations() as n")).rows[0].n).toBe(3);
      const { rows } = await c.query("select id, status from public.reservations where id = any($1)", [[a, b, s]]);
      expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({ [a]: "no_show", [b]: "cancelled", [s]: "completed" });
      expect((await c.query("select 1 from public.dining_tables where status = 'occupied'")).rows).toHaveLength(0);
    }));
});
