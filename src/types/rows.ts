/** Convenience row aliases (kept separate so `npm run db:types` can overwrite database.ts). */
import type { Database } from "./database";

type T = Database["public"]["Tables"];
export type Row<K extends keyof T> = T[K]["Row"];

export type StaffRole = Database["public"]["Enums"]["staff_role"];
export type Location = Row<"locations">;
export type MenuCategory = Row<"menu_categories">;
export type MenuItem = Row<"menu_items">;
export type ModifierGroup = Row<"modifier_groups">;
export type ModifierOption = Row<"modifier_options">;
export type MenuSchedule = Row<"menu_schedules">;
export type StaffProfile = Row<"staff_profiles">;
