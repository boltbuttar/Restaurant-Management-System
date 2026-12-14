/**
 * Create a staff login (first owner, or demo accounts) without the invite email.
 * Uses the Supabase Admin API, so it needs SUPABASE_SECRET_KEY. Development
 * and first-time setup only: afterwards, the owner invites people in the admin.
 *
 *   npm run seed:staff -- --email you@example.com --name "Your Name" --role owner
 *   npm run seed:staff -- --demo        # owner/manager/chef/waiter/cashier @lumenkitchen.test
 *
 * Passwords are generated (never hard-coded) and printed once. Demo accounts
 * use the reserved .test domain, which can't receive mail.
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { config } from "dotenv";

config({ path: ".env.local" });

const ROLES = ["owner", "manager", "chef", "waiter", "cashier"] as const;
type Role = (typeof ROLES)[number];

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "owner" },
    demo: { type: "boolean", default: false },
  },
});

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
const locationId = process.env.NEXT_PUBLIC_LOCATION_ID;
if (!url || !key || !locationId) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and NEXT_PUBLIC_LOCATION_ID in .env.local first.");
  process.exit(1);
}
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

/** 20 chars, letters + digits, always contains a digit (matches the app's password rule). */
const generatePassword = () => `${randomBytes(15).toString("base64url").replace(/[-_]/g, "x")}7`;

async function create(email: string, name: string, role: Role) {
  const password = generatePassword();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: name },
  });
  if (error) throw new Error(`${email}: ${error.message}`);
  const { error: pErr } = await admin
    .from("staff_profiles")
    .insert({ user_id: data.user.id, location_id: locationId, role, display_name: name });
  if (pErr) {
    await admin.auth.admin.deleteUser(data.user.id);
    throw new Error(`${email}: ${pErr.message}`);
  }
  console.log(`${role.padEnd(8)} ${email.padEnd(32)} ${password}`);
}

async function main() {
  console.log("role     email                            password (shown once, store it safely)");
  if (values.demo) {
    for (const role of ROLES) await create(`${role}@lumenkitchen.test`, `Demo ${role[0].toUpperCase()}${role.slice(1)}`, role);
  } else {
    if (!values.email || !values.name) throw new Error("Pass --email and --name (or --demo).");
    if (!ROLES.includes(values.role as Role)) throw new Error(`--role must be one of ${ROLES.join(", ")}`);
    await create(values.email.toLowerCase(), values.name, values.role as Role);
  }
  console.log("\nOwners and managers set up two-step verification (TOTP) at first sign-in.");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
