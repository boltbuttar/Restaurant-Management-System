"use server";
/**
 * Staff management (owner only). Staff are invite-only: there is no public
 * sign-up. The invite email comes from Supabase Auth and links to
 * /auth/confirm, where the new person sets a password.
 */
import { revalidatePath } from "next/cache";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { inviteStaffSchema, updateStaffSchema, type InviteStaffInput } from "@/lib/validation/staff";
import { dbError, fail, FORBIDDEN, ok, zodFieldErrors, type ActionResult } from "@/server/action-result";
import { staffForAction } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import type { StaffRole } from "@/types/rows";

export async function inviteStaff(input: InviteStaffInput): Promise<ActionResult> {
  const owner = await staffForAction("owner");
  if (!owner) return FORBIDDEN;
  const parsed = inviteStaffSchema.safeParse(input);
  if (!parsed.success) return fail("Please fix the highlighted fields.", zodFieldErrors(parsed.error));
  if (!(await rateLimit("invite", owner.userId, 20, 3600))) {
    return fail("Too many invites in the last hour. Try again later.");
  }
  const v = parsed.data;

  // The service client is required to create auth users; the permission
  // check above (owner + MFA) is what authorizes this.
  const admin = createServiceClient();
  const { data, error } = await admin.auth.admin.inviteUserByEmail(v.email, {
    redirectTo: `${publicEnv().NEXT_PUBLIC_SITE_URL}/auth/confirm?next=/auth/set-password`,
    data: { display_name: v.displayName },
  });
  if (error) {
    if (/already been registered|already exists/i.test(error.message)) {
      return fail("Someone with this email already has an account.", { email: "Already registered" });
    }
    console.error("[staff] invite failed", error.message);
    return fail("Could not send the invite. Check the email address and try again.");
  }

  const { error: profileError } = await admin.from("staff_profiles").insert({
    user_id: data.user.id,
    location_id: owner.locationId,
    role: v.role,
    display_name: v.displayName,
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(data.user.id); // don't leave an orphan login behind
    return dbError(profileError);
  }
  revalidatePath("/admin/staff");
  return ok(undefined, `Invite sent to ${v.email}`);
}

export async function updateStaff(input: { userId: string; role: StaffRole; isActive: boolean }): Promise<ActionResult> {
  const owner = await staffForAction("owner");
  if (!owner) return FORBIDDEN;
  const parsed = updateStaffSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid request");
  const v = parsed.data;
  if (v.userId === owner.userId && (v.role !== "owner" || !v.isActive)) {
    return fail("You can't demote or deactivate yourself. Ask another owner.");
  }

  // User client: RLS (owner-only update policy) is the final guard.
  const supabase = await createClient();
  const { error } = await supabase
    .from("staff_profiles")
    .update({ role: v.role, is_active: v.isActive })
    .eq("user_id", v.userId)
    .eq("location_id", owner.locationId)
    .select("user_id")
    .single();
  if (error) return dbError(error);

  // RLS already denies a deactivated user on their next request. Banning the
  // auth user also stops their refresh token, so their session ends at the
  // latest when the current access token expires. Reactivating lifts the ban.
  const { error: banError } = await createServiceClient().auth.admin.updateUserById(v.userId, {
    ban_duration: v.isActive ? "none" : "876000h",
  });
  if (banError) console.error("[staff] ban update failed", banError.message);
  revalidatePath("/admin/staff");
  return ok(undefined, v.isActive ? "Staff member updated" : "Access removed");
}
