/**
 * Database types in the shape `supabase gen types typescript` produces.
 *
 * Hand-written for Phase 1 because type generation needs a live Supabase
 * project. Once you've linked one, regenerate with `npm run db:types` and
 * this file is overwritten (the helper aliases at the bottom are re-added in
 * src/types/rows.ts, so nothing else depends on this file's internals).
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Timestamps = { created_at: string; updated_at: string };

/** Insert = required columns + everything else optional. */
type Table<Row, Required extends keyof Row> = {
  Row: Row;
  Insert: Pick<Row, Required> & Partial<Row>;
  Update: Partial<Row>;
  Relationships: [];
};

export type StaffRole = "owner" | "manager" | "chef" | "waiter" | "cashier";

export type Database = {
  __InternalSupabase: { PostgrestVersion: "13" };
  public: {
    Tables: {
      locations: Table<
        {
          id: string;
          name: string;
          slug: string;
          phone: string | null;
          email: string | null;
          address_line1: string | null;
          address_line2: string | null;
          city: string | null;
          region: string | null;
          postal_code: string | null;
          country: string;
          latitude: number | null;
          longitude: number | null;
          timezone: string;
          currency: string;
          tax_rate_bps: number;
          service_charge_bps: number;
          settings: Json;
        } & Timestamps,
        "name" | "slug"
      >;
      opening_hours: Table<
        { id: string; location_id: string; weekday: number; opens_at: string; closes_at: string },
        "location_id" | "weekday" | "opens_at" | "closes_at"
      >;
      closures: Table<
        { id: string; location_id: string; closed_on: string; reason: string | null },
        "location_id" | "closed_on"
      >;
      staff_profiles: Table<
        {
          user_id: string;
          location_id: string;
          role: StaffRole;
          display_name: string;
          is_active: boolean;
        } & Timestamps,
        "user_id" | "location_id" | "role" | "display_name"
      >;
      audit_log: Table<
        {
          id: number;
          location_id: string | null;
          actor_id: string | null;
          table_name: string;
          operation: string;
          row_id: string | null;
          old_data: Json | null;
          new_data: Json | null;
          created_at: string;
        },
        "table_name" | "operation"
      >;
      menu_categories: Table<
        {
          id: string;
          location_id: string;
          name: string;
          slug: string;
          description: string | null;
          sort: number;
          is_active: boolean;
          available_from: string | null;
          available_to: string | null;
        } & Timestamps,
        "location_id" | "name" | "slug"
      >;
      menu_items: Table<
        {
          id: string;
          location_id: string;
          category_id: string;
          name: string;
          slug: string;
          description: string | null;
          price_cents: number;
          image_path: string | null;
          image_alt: string | null;
          is_available: boolean;
          sort: number;
          allergens: string[];
          dietary_tags: string[];
          calories: number | null;
          is_combo: boolean;
          tax_exempt: boolean;
          prep_station: string;
        } & Timestamps,
        "location_id" | "category_id" | "name" | "slug" | "price_cents"
      >;
      modifier_groups: Table<
        { id: string; location_id: string; name: string; min_select: number; max_select: number } & Timestamps,
        "location_id" | "name"
      >;
      modifier_options: Table<
        {
          id: string;
          group_id: string;
          name: string;
          price_delta_cents: number;
          is_available: boolean;
          sort: number;
        },
        "group_id" | "name"
      >;
      menu_item_modifier_groups: Table<{ item_id: string; group_id: string; sort: number }, "item_id" | "group_id">;
      menu_schedules: Table<
        {
          id: string;
          location_id: string;
          name: string;
          weekdays: number[];
          start_time: string;
          end_time: string;
          is_active: boolean;
        } & Timestamps,
        "location_id" | "name" | "weekdays" | "start_time" | "end_time"
      >;
      schedule_prices: Table<
        { schedule_id: string; item_id: string; price_cents: number },
        "schedule_id" | "item_id" | "price_cents"
      >;
    };
    Views: { [_ in never]: never };
    Functions: {
      current_staff: {
        Args: Record<string, never>;
        Returns: { user_id: string; location_id: string; role: StaffRole; display_name: string; is_active: boolean }[];
      };
      set_item_availability: { Args: { p_item_id: string; p_available: boolean }; Returns: undefined };
      reorder_menu_categories: { Args: { p_ids: string[] }; Returns: undefined };
      reorder_menu_items: { Args: { p_ids: string[] }; Returns: undefined };
      bulk_adjust_prices: { Args: { p_ids: string[]; p_percent: number; p_round_cents?: number }; Returns: number };
      set_item_modifier_groups: { Args: { p_item_id: string; p_group_ids: string[] }; Returns: undefined };
      save_modifier_options: { Args: { p_group_id: string; p_options: Json }; Returns: undefined };
      save_schedule_prices: { Args: { p_schedule_id: string; p_prices: Json }; Returns: undefined };
      import_menu_items: { Args: { p_location_id: string; p_rows: Json }; Returns: Json };
      rate_limit_hit: { Args: { p_key: string; p_limit: number; p_window_seconds: number }; Returns: boolean };
      rate_limit_cleanup: { Args: Record<string, never>; Returns: undefined };
    };
    Enums: { staff_role: StaffRole };
    CompositeTypes: { [_ in never]: never };
  };
};
