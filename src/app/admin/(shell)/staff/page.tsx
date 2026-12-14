import type { Metadata } from "next";
import { streamed } from "@/components/admin/page-skeleton";
import { PageHeader } from "@/components/ui";
import { createClient } from "@/lib/supabase/server";
import { can, requireStaff } from "@/server/auth";
import { StaffManager } from "./staff-manager";

export const metadata: Metadata = { title: "Staff" };

async function StaffPage() {
  const staff = await requireStaff("owner", "manager");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("staff_profiles")
    .select("user_id, display_name, role, is_active, created_at")
    .eq("location_id", staff.locationId)
    .order("is_active", { ascending: false })
    .order("display_name");
  if (error) throw new Error(error.message);

  return (
    <>
      <PageHeader
        title="Staff"
        description={can.manageStaff(staff) ? "Invite your team and choose what each person can do." : "Only the owner can invite people or change roles."}
      />
      <StaffManager
        currentUserId={staff.userId}
        canManage={can.manageStaff(staff)}
        members={data.map((m) => ({ userId: m.user_id, name: m.display_name, role: m.role, isActive: m.is_active }))}
      />
    </>
  );
}

export default streamed(StaffPage);
