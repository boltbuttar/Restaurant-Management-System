/** Public details from the settings JSON that search engines and the site footer use. */
export type Website = {
  /** Home page headline and the sentence under it. */
  headline: string;
  intro: string;
  /** About page, in the same simple markup as blog posts. */
  about: string;
  cuisines: string[]; priceRange: "$" | "$$" | "$$$" | "$$$$"; googleUrl: string; instagramUrl: string; facebookUrl: string };

/** Anything odd falls back to a safe default; links must be https. */
export function readWebsite(settings: unknown): Website {
  const s = (settings && typeof settings === "object" ? settings : {}) as Record<string, unknown>;
  const w = (s.website && typeof s.website === "object" ? s.website : {}) as Record<string, unknown>;
  const link = (v: unknown) => (typeof v === "string" && /^https:\/\/\S+$/.test(v) ? v : "");
  const text = (v: unknown, fallback = "") => (typeof v === "string" && v.trim() ? v.trim() : fallback);
  return {
    headline: text(w.headline, "Good food, cooked with care."),
    intro: text(w.intro),
    about: text(w.about),
    cuisines: Array.isArray(w.cuisines) ? w.cuisines.filter((c): c is string => typeof c === "string").slice(0, 5) : [],
    priceRange: (["$", "$$", "$$$", "$$$$"] as const).find((p) => p === w.priceRange) ?? "$$",
    googleUrl: link(w.googleUrl),
    instagramUrl: link(w.instagramUrl),
    facebookUrl: link(w.facebookUrl),
  };
}
