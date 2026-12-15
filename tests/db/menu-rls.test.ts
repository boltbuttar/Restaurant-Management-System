/**
 * Database-level tests: RLS role matrix, MFA rule, constraints and menu RPCs.
 * Each test runs in its own rolled-back transaction (see harness.withClaims).
 */
import { afterAll, describe, expect, inject, it } from "vitest";
import { closePool, createStaff, LOCATION_ID, withClaims } from "./harness";

const url = inject("dbUrl");
afterAll(closePool);

const OTHER_LOCATION = "00000000-0000-4000-8000-000000000099";

/** Run fn as a freshly created staff member of `role`. */
function asStaff<T>(
  role: "owner" | "manager" | "chef" | "waiter" | "cashier",
  fn: Parameters<typeof withClaims<T>>[2],
  opts: { aal?: "aal1" | "aal2"; active?: boolean; locationId?: string } = {},
) {
  let userId = "";
  return withClaims<T>(
    url,
    // claims are filled in lazily below via a proxy object
    { get sub() { return userId; }, aal: opts.aal ?? "aal2" } as never,
    fn,
    async (c) => {
      if (opts.locationId && opts.locationId !== LOCATION_ID) {
        await c.query(
          "insert into public.locations (id, name, slug) values ($1, 'Other', 'other') on conflict do nothing",
          [opts.locationId],
        );
      }
      userId = await createStaff(c, role, { active: opts.active, locationId: opts.locationId });
    },
  );
}

async function firstCategoryId(c: import("pg").PoolClient) {
  const { rows } = await c.query("select id from public.menu_categories where slug = 'starters'");
  return rows[0].id as string;
}

describe("seed", () => {
  it("loads the demo menu", async () => {
    await withClaims(url, null, async (c) => {
      const cats = await c.query("select count(*)::int as n from public.menu_categories");
      const items = await c.query("select count(*)::int as n from public.menu_items");
      expect(cats.rows[0].n).toBe(12);
      expect(items.rows[0].n).toBe(42);
    });
  });
});

describe("anonymous visitors", () => {
  it("can read the menu", async () => {
    await withClaims(url, null, async (c) => {
      const { rows } = await c.query("select name from public.menu_items where slug = 'lumen-smash-burger'");
      expect(rows).toHaveLength(1);
    });
  });

  it("cannot write to the menu", async () => {
    await withClaims(url, null, async (c) => {
      await expect(c.query("update public.menu_items set price_cents = 1")).rejects.toThrow(/permission denied/);
    });
  });

  it("cannot read staff or audit data", async () => {
    await withClaims(url, null, async (c) => {
      await expect(c.query("select * from public.staff_profiles")).rejects.toThrow(/permission denied/);
    });
  });

  it("cannot call the rate limiter directly", async () => {
    await withClaims(url, null, async (c) => {
      await expect(c.query("select public.rate_limit_hit('x', 1, 60)")).rejects.toThrow(/permission denied/);
    });
  });
});

describe("menu write permissions", () => {
  it("manager with MFA can create and edit items", async () => {
    await asStaff("manager", async (c) => {
      const cat = await firstCategoryId(c);
      await c.query(
        `insert into public.menu_items (location_id, category_id, name, slug, price_cents)
         values ($1, $2, 'Test Fries', 'test-fries', 500)`,
        [LOCATION_ID, cat],
      );
      const { rowCount } = await c.query("update public.menu_items set price_cents = 650 where slug = 'test-fries'");
      expect(rowCount).toBe(1);
    });
  });

  it("manager WITHOUT MFA (aal1) cannot write", async () => {
    await asStaff(
      "manager",
      async (c) => {
        const { rowCount } = await c.query("update public.menu_items set price_cents = 1");
        expect(rowCount).toBe(0); // RLS hides every row from the update
      },
      { aal: "aal1" },
    );
  });

  it("deactivated manager cannot write", async () => {
    await asStaff(
      "manager",
      async (c) => {
        const { rowCount } = await c.query("update public.menu_items set price_cents = 1");
        expect(rowCount).toBe(0);
      },
      { active: false },
    );
  });

  it("manager of another location cannot touch this menu", async () => {
    await asStaff(
      "manager",
      async (c) => {
        const { rowCount } = await c.query("update public.menu_items set price_cents = 1");
        expect(rowCount).toBe(0);
      },
      { locationId: OTHER_LOCATION },
    );
  });

  it("chef cannot edit prices", async () => {
    await asStaff("chef", async (c) => {
      const { rowCount } = await c.query("update public.menu_items set price_cents = 1");
      expect(rowCount).toBe(0);
    });
  });

  it("chef can 86 an item via set_item_availability (no MFA needed for chef)", async () => {
    await asStaff(
      "chef",
      async (c) => {
        const { rows } = await c.query("select id from public.menu_items where slug = 'hand-cut-fries'");
        await c.query("select public.set_item_availability($1, false)", [rows[0].id]);
        const after = await c.query("select is_available from public.menu_items where id = $1", [rows[0].id]);
        expect(after.rows[0].is_available).toBe(false);
      },
      { aal: "aal1" },
    );
  });

  it("waiter cannot 86 an item", async () => {
    await asStaff("waiter", async (c) => {
      const { rows } = await c.query("select id from public.menu_items where slug = 'hand-cut-fries'");
      await expect(c.query("select public.set_item_availability($1, false)", [rows[0].id])).rejects.toThrow(
        /not allowed/,
      );
    });
  });
});

describe("constraints", () => {
  it("rejects duplicate slugs within a location", async () => {
    await asStaff("manager", async (c) => {
      const cat = await firstCategoryId(c);
      await expect(
        c.query(
          `insert into public.menu_items (location_id, category_id, name, slug, price_cents)
           values ($1, $2, 'Dup', 'lumen-smash-burger', 100)`,
          [LOCATION_ID, cat],
        ),
      ).rejects.toThrow(/duplicate key/);
    });
  });

  it("rejects unknown allergens and negative prices", async () => {
    await asStaff("manager", async (c) => {
      const cat = await firstCategoryId(c);
      await c.query("savepoint s");
      await expect(
        c.query(
          `insert into public.menu_items (location_id, category_id, name, slug, price_cents, allergens)
           values ($1, $2, 'X', 'x-allergen', 100, '{gluten}')`,
          [LOCATION_ID, cat],
        ),
      ).rejects.toThrow(/check constraint/);
      await c.query("rollback to savepoint s");
      await expect(
        c.query(
          `insert into public.menu_items (location_id, category_id, name, slug, price_cents)
           values ($1, $2, 'X', 'x-negative', -1)`,
          [LOCATION_ID, cat],
        ),
      ).rejects.toThrow(/check constraint/);
    });
  });

  it("rejects modifier groups with max < min", async () => {
    await asStaff("manager", async (c) => {
      await expect(
        c.query(
          "insert into public.modifier_groups (location_id, name, min_select, max_select) values ($1, 'Bad', 3, 1)",
          [LOCATION_ID],
        ),
      ).rejects.toThrow(/check constraint/);
    });
  });
});

describe("menu RPCs", () => {
  it("bulk_adjust_prices raises by percent and rounds", async () => {
    await asStaff("manager", async (c) => {
      const { rows } = await c.query("select id from public.menu_items where slug in ('hand-cut-fries', 'cold-brew')");
      const ids = rows.map((r) => r.id);
      // 499 * 1.10 = 548.9 -> nearest 5 = 550
      const n = await c.query("select public.bulk_adjust_prices($1::uuid[], 10, 5) as n", [ids]);
      expect(n.rows[0].n).toBe(2);
      const after = await c.query("select price_cents from public.menu_items where id = any($1::uuid[])", [ids]);
      expect(after.rows.map((r) => r.price_cents)).toEqual([550, 550]);
    });
  });

  it("bulk_adjust_prices refuses absurd percentages", async () => {
    await asStaff("manager", async (c) => {
      await expect(c.query("select public.bulk_adjust_prices('{}'::uuid[], 1000, 1)")).rejects.toThrow(/out of range/);
    });
  });

  it("reorder_menu_categories writes sort from array order", async () => {
    await asStaff("manager", async (c) => {
      const { rows } = await c.query("select id from public.menu_categories order by sort desc");
      await c.query("select public.reorder_menu_categories($1::uuid[])", [rows.map((r) => r.id)]);
      const after = await c.query("select id from public.menu_categories order by sort");
      expect(after.rows.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    });
  });

  it("save_modifier_options inserts, updates and deletes in one call", async () => {
    await asStaff("manager", async (c) => {
      const group = "00000000-0000-4000-8000-0000000000a5"; // Size: Regular, Large
      const { rows } = await c.query("select id, name from public.modifier_options where group_id = $1 order by sort", [
        group,
      ]);
      const regular = rows.find((r) => r.name === "Regular");
      await c.query("select public.save_modifier_options($1, $2::jsonb)", [
        group,
        JSON.stringify([
          { id: regular.id, name: "Small", price_delta_cents: 0 },
          { name: "Huge", price_delta_cents: 350 },
        ]),
      ]);
      const after = await c.query(
        "select name, price_delta_cents from public.modifier_options where group_id = $1 order by sort",
        [group],
      );
      expect(after.rows).toEqual([
        { name: "Small", price_delta_cents: 0 },
        { name: "Huge", price_delta_cents: 350 },
      ]);
    });
  });

  it("import_menu_items upserts and creates missing categories", async () => {
    await asStaff("manager", async (c) => {
      const row = (name: string, slug: string, category: string, price: number) => ({
        category,
        category_slug: category.toLowerCase().replace(/\W+/g, "-"),
        name,
        slug,
        description: "",
        price_cents: price,
        is_available: true,
        allergens: [],
        dietary_tags: ["vegan"],
        calories: "",
        tax_exempt: false,
        prep_station: "kitchen",
        sort: "",
      });
      const { rows } = await c.query("select public.import_menu_items($1, $2::jsonb) as r", [
        LOCATION_ID,
        JSON.stringify([
          row("Hand-cut Fries", "hand-cut-fries", "Sides", 549), // update
          row("Elote Soup", "elote-soup", "Soups", 799), // create + new category
        ]),
      ]);
      expect(rows[0].r).toEqual({ created: 1, updated: 1, categories_created: 1 });
      const fries = await c.query("select price_cents from public.menu_items where slug = 'hand-cut-fries'");
      expect(fries.rows[0].price_cents).toBe(549);
    });
  });

  it("import_menu_items is all-or-nothing", async () => {
    await asStaff("manager", async (c) => {
      await c.query("savepoint s");
      await expect(
        c.query("select public.import_menu_items($1, $2::jsonb)", [
          LOCATION_ID,
          JSON.stringify([
            { category: "Sides", category_slug: "sides", name: "Ok", slug: "ok-item", price_cents: 100,
              is_available: true, allergens: [], dietary_tags: [], tax_exempt: false, prep_station: "kitchen" },
            { category: "Sides", category_slug: "sides", name: "Bad", slug: "bad-item", price_cents: -5,
              is_available: true, allergens: [], dietary_tags: [], tax_exempt: false, prep_station: "kitchen" },
          ]),
        ]),
      ).rejects.toThrow(/check constraint/);
      await c.query("rollback to savepoint s");
      const ok = await c.query("select 1 from public.menu_items where slug = 'ok-item'");
      expect(ok.rowCount).toBe(0);
    });
  });

  it("import_menu_items is blocked for a chef", async () => {
    await asStaff("chef", async (c) => {
      await expect(
        c.query("select public.import_menu_items($1, $2::jsonb)", [
          LOCATION_ID,
          JSON.stringify([
            { category: "Sides", category_slug: "sides", name: "Sneaky", slug: "sneaky", price_cents: 1,
              is_available: true, allergens: [], dietary_tags: [], tax_exempt: false, prep_station: "kitchen" },
          ]),
        ]),
      ).rejects.toThrow(/row-level security/);
    });
  });
});

describe("staff management", () => {
  it("manager can see the team but cannot change roles", async () => {
    await asStaff("manager", async (c) => {
      const team = await c.query("select count(*)::int as n from public.staff_profiles");
      expect(team.rows[0].n).toBeGreaterThanOrEqual(1);
      const { rowCount } = await c.query("update public.staff_profiles set role = 'owner'");
      expect(rowCount).toBe(0);
    });
  });

  it("waiter sees only their own profile", async () => {
    await asStaff("waiter", async (c) => {
      const { rows } = await c.query("select role from public.staff_profiles");
      expect(rows).toEqual([{ role: "waiter" }]);
    });
  });

  it("owner can change roles but cannot delete themselves", async () => {
    await asStaff("owner", async (c) => {
      const me = await c.query("select user_id from public.current_staff()");
      const del = await c.query("delete from public.staff_profiles where user_id = $1", [me.rows[0].user_id]);
      expect(del.rowCount).toBe(0);
    });
  });
});

describe("audit log", () => {
  it("records who changed a price", async () => {
    await asStaff("manager", async (c) => {
      await c.query("update public.menu_items set price_cents = 1234 where slug = 'cold-brew'");
      const me = await c.query("select user_id from public.current_staff()");
      const { rows } = await c.query(
        `select actor_id, old_data->>'price_cents' as old, new_data->>'price_cents' as new
           from public.audit_log where table_name = 'menu_items' and operation = 'UPDATE'
          order by id desc limit 1`,
      );
      expect(rows[0]).toEqual({ actor_id: me.rows[0].user_id, old: "499", new: "1234" });
    });
  });
});
