/**
 * Every email guests get: what triggers it, its default wording and the
 * placeholders it may use. Restaurants override the wording in
 * /admin/settings/notifications; facts (items, totals, date, links) are
 * always added by the app, so a typo in a template can't lose them.
 */
export type NotificationKind =
  | "order_confirmed" | "order_ready"
  | "reservation_requested" | "reservation_confirmed" | "reservation_changed" | "reservation_cancelled" | "reservation_declined" | "reservation_reminder"
  | "waitlist_ready";

export type TemplateText = { subject: string; heading: string; body: string };

export const PLACEHOLDERS = {
  first_name: { label: "Guest's first name", sample: "Grace" },
  restaurant: { label: "Restaurant name", sample: "Lumen Kitchen" },
  order_number: { label: "Order number", sample: "142" },
  pickup_time: { label: "Pickup time", sample: "Today 6:30 PM" },
  payment_note: { label: "“Please pay … at the counter.” (blank if already paid)", sample: "Please pay $24.50 at the counter." },
  date_time: { label: "Reservation day and time", sample: "Friday, December 18 at 7:00 PM" },
  guests: { label: "Party size", sample: "4 guests" },
} as const;
export type Placeholder = keyof typeof PLACEHOLDERS;

type Definition = { label: string; when: string; uses: readonly Placeholder[]; defaults: TemplateText };

const ORDER = ["first_name", "restaurant", "order_number"] as const;
const BOOKING = ["first_name", "restaurant", "date_time", "guests"] as const;

export const NOTIFICATIONS: Record<NotificationKind, Definition> = {
  order_confirmed: {
    label: "Order confirmed",
    when: "Right after a pickup order is placed or paid. Includes the items, totals and tracking link.",
    uses: [...ORDER, "pickup_time"],
    defaults: { subject: "{restaurant}: order #{order_number} confirmed", heading: "Order #{order_number} is in.", body: "Thanks, {first_name}. Pickup: {pickup_time}." },
  },
  order_ready: {
    label: "Order ready",
    when: "When the kitchen marks a pickup order ready. Once per order.",
    uses: [...ORDER, "payment_note"],
    defaults: { subject: "{restaurant}: order #{order_number} is ready", heading: "Order #{order_number} is ready.", body: "{first_name}, your food is waiting at the counter. {payment_note}" },
  },
  reservation_requested: {
    label: "Reservation requested",
    when: "When a larger party books online and needs your approval.",
    uses: BOOKING,
    defaults: {
      subject: "{restaurant}: We got your reservation request", heading: "We got your request.",
      body: "Hi {first_name}. We confirm larger parties by hand, and we're holding a table for you meanwhile. You'll get another email once it's confirmed.",
    },
  },
  reservation_confirmed: {
    label: "Reservation confirmed",
    when: "When a booking is confirmed. Includes the link to change or cancel.",
    uses: BOOKING,
    defaults: {
      subject: "{restaurant}: Your table is booked", heading: "Your table is booked.",
      body: "Hi {first_name}. We look forward to seeing you. If you're running late, please call us.",
    },
  },
  reservation_changed: {
    label: "Reservation changed",
    when: "When the guest or your team changes the time or party size.",
    uses: BOOKING,
    defaults: { subject: "{restaurant}: Your reservation changed", heading: "Your reservation changed.", body: "Hi {first_name}. Here are the new details." },
  },
  reservation_cancelled: {
    label: "Reservation cancelled",
    when: "When the guest or your team cancels.",
    uses: BOOKING,
    defaults: { subject: "{restaurant}: Your reservation is cancelled", heading: "Your reservation is cancelled.", body: "Hi {first_name}. We hope to see you another time." },
  },
  reservation_declined: {
    label: "Request declined",
    when: "When you decline a larger party.",
    uses: BOOKING,
    defaults: {
      subject: "{restaurant}: We couldn't confirm your reservation", heading: "We can't fit you in this time.",
      body: "Hi {first_name}. We're sorry. Please try another time, or call us and we'll do our best.",
    },
  },
  reservation_reminder: {
    label: "Reservation reminder",
    when: "The day before, between 9 AM and 9 PM. Once per booking.",
    uses: BOOKING,
    defaults: {
      subject: "{restaurant}: See you tomorrow", heading: "See you tomorrow.",
      body: "Hi {first_name}. Plans changed? Please change or cancel below, so someone else can have the table.",
    },
  },
  waitlist_ready: {
    label: "Table ready (waitlist)",
    when: "When you notify a waiting party that left an email address.",
    uses: ["first_name", "restaurant", "guests"],
    defaults: {
      subject: "{restaurant}: your table is ready", heading: "Your table is ready.",
      body: "{first_name}, please come to the host stand. We'll hold your table for a few minutes.",
    },
  },
};

export const NOTIFICATION_KINDS = Object.keys(NOTIFICATIONS) as NotificationKind[];
export const isNotificationKind = (k: string): k is NotificationKind => Object.hasOwn(NOTIFICATIONS, k);

const TOKEN = /\{([a-z_]+)\}/g;

/** Placeholders in `text` this message can't fill, e.g. a typo like {fist_name}. */
export function unknownPlaceholders(kind: NotificationKind, text: string): string[] {
  const allowed: readonly string[] = NOTIFICATIONS[kind].uses;
  return [...new Set([...text.matchAll(TOKEN)].map((m) => m[1]))].filter((p) => !allowed.includes(p)).map((p) => `{${p}}`);
}

/** Put values into a template in one pass: text inside a value is never expanded again. */
export function fillTemplate(text: string, values: Partial<Record<Placeholder, string>>): string {
  return text.replace(TOKEN, (_, key: Placeholder) => values[key] ?? "").replace(/[ \t]+$/gm, "");
}

export const sampleValues = (kind: NotificationKind) =>
  Object.fromEntries(NOTIFICATIONS[kind].uses.map((p) => [p, PLACEHOLDERS[p].sample])) as Partial<Record<Placeholder, string>>;
