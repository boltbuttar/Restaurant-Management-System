import "server-only";
import { Resend } from "resend";

/**
 * Transactional email through Resend (free tier: 100/day, 3,000/month).
 * Email is best-effort: a failure is logged and never blocks an order.
 * Without RESEND_API_KEY, messages are logged instead of sent (dev mode).
 */
export type Email = { to: string; subject: string; html: string; text: string };

export async function sendEmail(email: Email): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    console.info(`[email:dev] would send "${email.subject}" (set RESEND_API_KEY and EMAIL_FROM to send)`);
    return false;
  }
  try {
    const { error } = await new Resend(key).emails.send({ from, ...email });
    if (error) throw new Error(error.message);
    return true;
  } catch (e) {
    console.error("[email] send failed:", (e as Error).message);
    return false;
  }
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Escape user-provided text (names, notes) before putting it in HTML. */
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
