/**
 * Money helpers. All amounts are integer US cents; floats never hold money.
 */

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** 1499 -> "$14.99", -250 -> "-$2.50" */
export function formatCents(cents: number): string {
  return usd.format(cents / 100);
}

/**
 * Parse a user-typed dollar amount into cents. Accepts "14", "14.9", "14.99",
 * "$1,299.00". Returns null for anything else (including 3+ decimals), so
 * "14.999" never silently rounds.
 */
export function parseDollarsToCents(input: string): number | null {
  const s = input.trim().replace(/^\$/, "").replace(/,/g, "");
  const m = /^(-)?(\d{1,7})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const [, sign, whole, frac = ""] = m;
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return sign ? -cents : cents;
}

/** 1499 -> "14.99" (for form inputs and CSV, no currency symbol). */
export function centsToDecimalString(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
