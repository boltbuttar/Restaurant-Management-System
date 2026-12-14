/**
 * Test database harness: a throwaway PostgreSQL 17 (embedded-postgres, no
 * Docker) with the Supabase shim, every migration and the seed applied.
 *
 * Tests talk to it through `withClaims()`, which runs a callback inside a
 * transaction as the `authenticated` / `anon` role with the given JWT claims
 * and always rolls back, so tests never see each other's writes.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const root = path.resolve(__dirname, "../..");

/** Shim + migrations (in filename order) + seed, as one ordered list. */
export function schemaFiles(): string[] {
  const migrations = readdirSync(path.join(root, "supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => path.join(root, "supabase/migrations", f));
  return [path.join(root, "tests/db/supabase-shim.sql"), ...migrations, path.join(root, "supabase/seed.sql")];
}

export async function applySchema(connectionString: string) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    for (const file of schemaFiles()) {
      try {
        await client.query(readFileSync(file, "utf8"));
      } catch (e) {
        throw new Error(`Failed applying ${path.relative(root, file)}: ${(e as Error).message}`);
      }
    }
  } finally {
    await client.end();
  }
}

export const LOCATION_ID = "00000000-0000-4000-8000-000000000001";

export type Claims = { sub?: string; aal?: "aal1" | "aal2"; role?: string } | null;

let pool: pg.Pool | undefined;
export function getPool(connectionString: string) {
  pool ??= new pg.Pool({ connectionString, max: 4 });
  return pool;
}
export async function closePool() {
  await pool?.end();
  pool = undefined;
}

/**
 * Run `fn` as a database role with JWT claims, inside a transaction that is
 * always rolled back. `claims = null` means an anonymous visitor.
 * `setup` runs first as the superuser (e.g. to create users/staff).
 */
export async function withClaims<T>(
  connectionString: string,
  claims: Claims,
  fn: (c: pg.PoolClient) => Promise<T>,
  setup?: (c: pg.PoolClient) => Promise<void>,
): Promise<T> {
  const client = await getPool(connectionString).connect();
  try {
    await client.query("begin");
    if (setup) await setup(client);
    const role = claims ? (claims.role ?? "authenticated") : "anon";
    await client.query(`set local role ${role}`);
    await client.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(claims ? { role, ...claims } : { role: "anon" }),
    ]);
    return await fn(client);
  } finally {
    await client.query("rollback").catch(() => {});
    client.release();
  }
}

/** Superuser helper: create an auth user + staff profile, return its id. */
export async function createStaff(
  c: pg.PoolClient,
  role: "owner" | "manager" | "chef" | "waiter" | "cashier",
  opts: { active?: boolean; locationId?: string } = {},
): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    "insert into auth.users (email) values ($1) returning id",
    [`${role}-${Math.random().toString(36).slice(2)}@example.test`],
  );
  const id = rows[0].id;
  await c.query(
    "insert into public.staff_profiles (user_id, location_id, role, display_name, is_active) values ($1, $2, $3, $4, $5)",
    [id, opts.locationId ?? LOCATION_ID, role, `Test ${role}`, opts.active ?? true],
  );
  return id;
}
