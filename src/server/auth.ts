import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { StaffRole } from "@/types/rows";

/** Roles that must use MFA (TOTP). Mirrors app.can() in the database. */
export const MFA_ROLES: readonly StaffRole[] = ["owner", "manager"];

export type Staff = {
  userId: string;
  email: string | null;
  locationId: string;
  role: StaffRole;
  displayName: string;
  /** "aal2" once the user has passed MFA in this session. */
  aal: "aal1" | "aal2";
  mfaRequired: boolean;
};

/**
 * The signed-in staff member, verified (JWT signature + live profile row).
 * Returns null when signed out or not staff. Memoized per request.
 */
export const getStaff = cache(async (): Promise<Staff | null> => {
  await connection(); // auth is always request-time, never prerendered
  // Not set up yet: nobody can be signed in. /login explains the setup.
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const claims = auth?.claims;
  if (!claims?.sub) return null;

  const { data: rows, error } = await supabase.rpc("current_staff");
  if (error) throw error;
  const profile = rows?.[0];
  if (!profile || !profile.is_active) return null;

  return {
    userId: profile.user_id,
    email: typeof claims.email === "string" ? claims.email : null,
    locationId: profile.location_id,
    role: profile.role,
    displayName: profile.display_name,
    aal: claims.aal === "aal2" ? "aal2" : "aal1",
    mfaRequired: MFA_ROLES.includes(profile.role),
  };
});

/**
 * Page guard. Redirects to /login (signed out / not staff), to /admin/mfa
 * (owner/manager without MFA) or to /admin?denied=1 (wrong role).
 */
export async function requireStaff(...roles: StaffRole[]): Promise<Staff> {
  const staff = await getStaff();
  if (!staff) redirect("/login?error=no-access");
  if (staff.mfaRequired && staff.aal !== "aal2") redirect("/admin/mfa");
  if (roles.length && !roles.includes(staff.role)) redirect("/admin?denied=1");
  return staff;
}

/**
 * Server Action guard: same checks as requireStaff, but returns null instead
 * of redirecting, so actions can answer with a normal error result.
 */
export async function staffForAction(...roles: StaffRole[]): Promise<Staff | null> {
  const staff = await getStaff();
  if (!staff) return null;
  if (staff.mfaRequired && staff.aal !== "aal2") return null;
  if (roles.length && !roles.includes(staff.role)) return null;
  return staff;
}

export const can = {
  editMenu: (s: Staff) => s.role === "owner" || s.role === "manager",
  toggleAvailability: (s: Staff) => ["owner", "manager", "chef"].includes(s.role),
  manageStaff: (s: Staff) => s.role === "owner",
  viewReports: (s: Staff) => s.role === "owner" || s.role === "manager",
  viewStaff: (s: Staff) => s.role === "owner" || s.role === "manager",
};
