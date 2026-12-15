import "server-only";
import { Resend } from "resend";
import { fillTemplate, NOTIFICATIONS, type NotificationKind, type Placeholder, type TemplateText } from "@/domain/notifications";
import { formatAddress, formatUsPhone } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * Transactional email through Resend (free tier: 100/day, 3,000/month).
 * Email is best-effort: a failure is logged and never blocks an order.
 * Without RESEND_API_KEY, messages are logged instead of sent (dev mode).
 */
export type Email = { to: string; subject: string; html: string; text: string };
export type SendResult = { status: "sent" | "failed" | "skipped"; error?: string };

export const isEmailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

async function sendEmail(email: Email): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    console.info(`[email:dev] would send "${email.subject}" (set RESEND_API_KEY and EMAIL_FROM to send)`);
    return { status: "skipped", error: "Email isn't set up" };
  }
  try {
    const { error } = await new Resend(key).emails.send({ from, ...email });
    if (error) throw new Error(error.message);
    return { status: "sent" };
  } catch (e) {
    console.error("[email] send failed:", (e as Error).message);
    return { status: "failed", error: (e as Error).message };
  }
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Escape user-provided text (names, notes) before putting it in HTML. */
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

export type Notification = {
  locationId: string;
  kind: NotificationKind;
  to: string;
  values: Partial<Record<Placeholder, string>>;
  /** Facts shown under the message. `html` must already be escaped. */
  details?: { html: string; text: string };
  button?: { label: string; url: string };
  /** Unsaved wording, for "Send me a test". */
  draft?: TemplateText;
};

/**
 * The one way an email leaves this app: takes the restaurant's wording (or
 * the default), adds the facts, sends, and records the outcome.
 */
export async function sendNotification(n: Notification): Promise<SendResult> {
  const db = createServiceClient();
  const [{ data: l }, { data: custom }] = await Promise.all([
    db.from("locations").select("name, phone, address_line1, address_line2, city, region, postal_code").eq("id", n.locationId).single(),
    db.from("notification_templates").select("is_enabled, subject, heading, body").eq("location_id", n.locationId).eq("kind", n.kind).maybeSingle(),
  ]);
  if (!l) return { status: "failed", error: "Unknown restaurant" };
  if (!n.draft && custom && !custom.is_enabled) return { status: "skipped", error: "Switched off in settings" };

  const t = n.draft ?? custom ?? NOTIFICATIONS[n.kind].defaults;
  const values = { restaurant: l.name, ...n.values };
  const [subject, heading, body] = [t.subject, t.heading, t.body].map((x) => fillTemplate(x, values));
  const a = formatAddress({ addressLine1: l.address_line1, addressLine2: l.address_line2, city: l.city, region: l.region, postalCode: l.postal_code });
  const footer = [a.street, a.cityLine].filter(Boolean).join(", ") + (l.phone ? ` · ${formatUsPhone(l.phone)}` : "");

  const result = await sendEmail({
    to: n.to,
    subject: subject.replace(/\s+/g, " ").trim(),
    html: layout({ restaurant: l.name, heading, body, footer, details: n.details?.html, button: n.button }),
    text: [heading, body, n.details?.text, n.button && `${n.button.label}: ${n.button.url}`, `${l.name}\n${footer}`].filter(Boolean).join("\n\n"),
  });
  const { error } = await db.from("email_log").insert({
    location_id: n.locationId, kind: n.draft ? "test" : n.kind, status: result.status, error: result.error?.slice(0, 300) ?? null,
  });
  if (error) console.error("[email] could not write the log:", error.message);
  return result;
}

function layout(e: { restaurant: string; heading: string; body: string; footer: string; details?: string; button?: { label: string; url: string } }) {
  const paragraphs = e.body.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px;line-height:1.5">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`);
  return `<!doctype html><html lang="en"><body style="margin:0;background:#F5F1EA;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1A1714">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<p style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#B8431E;margin:0">${escapeHtml(e.restaurant)}</p>
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:30px;margin:8px 0 12px">${escapeHtml(e.heading)}</h1>
${paragraphs.join("\n")}
${e.button ? `<p style="margin:0 0 16px"><a href="${escapeHtml(e.button.url)}" style="display:inline-block;background:#B8431E;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px">${escapeHtml(e.button.label)}</a></p>` : ""}
${e.details ?? ""}
<p style="margin-top:24px;font-size:14px;color:#6b635a">${escapeHtml(e.footer)}</p>
</div></body></html>`;
}
