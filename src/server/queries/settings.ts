import "server-only";
import { isNotificationKind, NOTIFICATIONS, type NotificationKind } from "@/domain/notifications";
import { createClient } from "@/lib/supabase/server";

export async function getLocation(locationId: string) {
  const { data, error } = await (await createClient()).from("locations").select("*").eq("id", locationId).single();
  if (error) throw error;
  return data;
}

export async function getHoursAndClosures(locationId: string, from: string) {
  const db = await createClient();
  const [hours, closures] = await Promise.all([
    db.from("opening_hours").select("*").eq("location_id", locationId).order("opens_at"),
    db.from("closures").select("*").eq("location_id", locationId).gte("closed_on", from).order("closed_on"),
  ]);
  if (hours.error) throw hours.error;
  if (closures.error) throw closures.error;
  return { hours: hours.data, closures: closures.data };
}

/** Saved wording by kind; kinds without an entry use the default. */
export async function getTemplates(locationId: string) {
  const { data, error } = await (await createClient()).from("notification_templates").select("*").eq("location_id", locationId);
  if (error) throw error;
  return new Map(data.filter((t) => isNotificationKind(t.kind)).map((t) => [t.kind as NotificationKind, t]));
}

/** The last day's email traffic (the free Resend plan stops at 100 a day). */
export async function getEmailActivity(locationId: string) {
  const { data, error } = await (await createClient())
    .from("email_log")
    .select("*")
    .eq("location_id", locationId)
    .gte("created_at", new Date(Date.now() - 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw error;
  return {
    sent: data.filter((e) => e.status === "sent").length,
    problems: data.filter((e) => e.status === "failed").slice(0, 5)
      .map((e) => ({ id: e.id, at: e.created_at, label: isNotificationKind(e.kind) ? NOTIFICATIONS[e.kind].label : "Test email", error: e.error })),
  };
}
