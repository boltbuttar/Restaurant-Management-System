/**
 * Allowed menu tags. MUST match the lists in
 * supabase/migrations/20261215000200_menu.sql (app.allergen_list() etc.).
 */

/** The 9 major US food allergens (FALCPA + FASTER Act). */
export const ALLERGENS = [
  "milk",
  "eggs",
  "fish",
  "shellfish",
  "tree_nuts",
  "peanuts",
  "wheat",
  "soy",
  "sesame",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const DIETARY_TAGS = [
  "vegetarian",
  "vegan",
  "gluten_free",
  "dairy_free",
  "nut_free",
  "halal",
  "kosher",
  "spicy",
] as const;
export type DietaryTag = (typeof DIETARY_TAGS)[number];

export const PREP_STATIONS = ["kitchen", "grill", "fryer", "cold", "bar", "dessert"] as const;
export type PrepStation = (typeof PREP_STATIONS)[number];

const LABELS: Record<string, string> = {
  tree_nuts: "Tree nuts",
  gluten_free: "Gluten-free",
  dairy_free: "Dairy-free",
  nut_free: "Nut-free",
};

/** "tree_nuts" -> "Tree nuts", "vegan" -> "Vegan" */
export function tagLabel(tag: string): string {
  return LABELS[tag] ?? tag.charAt(0).toUpperCase() + tag.slice(1).replace(/_/g, " ");
}
