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
export type OrderType = "pickup" | "dine_in" | "delivery";
export type OrderStatus = "received" | "accepted" | "preparing" | "ready" | "picked_up" | "served" | "cancelled";
export type PaymentMethod = "card" | "counter";
export type PaymentStatus = "unpaid" | "pending" | "paid" | "failed" | "refunded" | "partially_refunded";

export type TableStatus = "available" | "occupied" | "needs_cleaning";
export type ReservationStatus = "pending" | "confirmed" | "seated" | "completed" | "cancelled" | "no_show";
export type ReservationSource = "web" | "phone" | "walk_in";
export type WaitlistStatus = "waiting" | "notified" | "seated" | "left";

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
      customers: Table<
        {
          id: string;
          location_id: string;
          name: string;
          email: string;
          phone: string | null;
          marketing_opt_in: boolean;
          order_count: number;
          last_order_at: string | null;
        } & Timestamps,
        "location_id" | "name" | "email"
      >;
      orders: Table<
        {
          id: string;
          location_id: string;
          business_date: string;
          order_number: number;
          type: OrderType;
          status: OrderStatus;
          customer_id: string | null;
          customer_name: string;
          customer_email: string | null;
          customer_phone: string | null;
          pickup_at: string;
          is_asap: boolean;
          notes: string | null;
          subtotal_cents: number;
          discount_cents: number;
          service_charge_cents: number;
          tax_cents: number;
          tip_cents: number;
          total_cents: number;
          payment_method: PaymentMethod;
          payment_status: PaymentStatus;
          stripe_payment_intent_id: string | null;
          tracking_token_hash: string;
          accepted_at: string | null;
          preparing_at: string | null;
          ready_at: string | null;
          ready_notified_at: string | null;
          completed_at: string | null;
          cancelled_at: string | null;
          cancel_reason: string | null;
          reservation_id: string | null;
          table_label: string | null;
          is_held: boolean;
          refunded_cents: number;
        } & Timestamps,
        "location_id" | "business_date" | "order_number" | "customer_name" | "pickup_at" |
        "subtotal_cents" | "total_cents" | "payment_method" | "payment_status" | "tracking_token_hash"
      >;
      order_items: Table<
        {
          id: string;
          order_id: string;
          menu_item_id: string | null;
          name: string;
          unit_price_cents: number;
          quantity: number;
          line_total_cents: number;
          modifiers: Json;
          notes: string | null;
          prep_station: string;
          tax_exempt: boolean;
          kitchen_status: "queued" | "preparing" | "ready";
          sort: number;
        },
        "order_id" | "name" | "unit_price_cents" | "quantity" | "line_total_cents"
      >;
      order_status_events: Table<
        { id: number; order_id: string; from_status: OrderStatus | null; to_status: OrderStatus; actor_id: string | null; created_at: string },
        "order_id" | "to_status"
      >;
      dining_tables: Table<
        {
          id: string;
          location_id: string;
          label: string;
          area: string;
          seats_min: number;
          seats_max: number;
          shape: string;
          x: number;
          y: number;
          w: number;
          h: number;
          is_bookable: boolean;
          is_active: boolean;
          status: TableStatus;
          status_changed_at: string;
          qr_token: string;
        } & Timestamps,
        "location_id" | "label" | "seats_max"
      >;
      reservations: Table<
        {
          id: string;
          location_id: string;
          customer_id: string | null;
          party_size: number;
          starts_at: string;
          ends_at: string;
          status: ReservationStatus;
          source: ReservationSource;
          guest_name: string;
          guest_email: string | null;
          guest_phone: string | null;
          notes: string | null;
          staff_notes: string | null;
          table_requested: boolean;
          manage_token_hash: string | null;
          reminder_sent_at: string | null;
          seated_at: string | null;
          completed_at: string | null;
          cancelled_at: string | null;
          cancel_reason: string | null;
        } & Timestamps,
        "location_id" | "party_size" | "starts_at" | "ends_at" | "status" | "source" | "guest_name"
      >;
      reservation_tables: Table<
        { reservation_id: string; table_id: string; during: string; is_active: boolean; is_seated: boolean },
        "reservation_id" | "table_id" | "during"
      >;
      waitlist_entries: Table<
        {
          id: string;
          location_id: string;
          guest_name: string;
          guest_phone: string | null;
          guest_email: string | null;
          party_size: number;
          quoted_minutes: number | null;
          notes: string | null;
          status: WaitlistStatus;
          is_online: boolean;
          token_hash: string;
          notified_at: string | null;
          closed_at: string | null;
          reservation_id: string | null;
        } & Timestamps,
        "location_id" | "guest_name" | "party_size" | "token_hash"
      >;
      notification_templates: Table<
        { location_id: string; kind: string; is_enabled: boolean; subject: string; heading: string; body: string; updated_at: string },
        "location_id" | "kind" | "subject" | "heading" | "body"
      >;
      email_log: Table<
        { id: number; location_id: string; kind: string; status: "sent" | "failed" | "skipped"; error: string | null; created_at: string },
        "location_id" | "kind" | "status"
      >;
      blog_posts: Table<
        {
          id: string;
          location_id: string;
          slug: string;
          title: string;
          excerpt: string;
          body: string;
          author: string | null;
          cover_path: string | null;
          cover_alt: string | null;
          published_at: string | null;
        } & Timestamps,
        "location_id" | "slug" | "title" | "excerpt" | "body"
      >;
      testimonials: Table<
        {
          id: string;
          location_id: string;
          quote: string;
          author: string;
          source: string | null;
          is_published: boolean;
          sort: number;
          created_at: string;
        },
        "location_id" | "quote" | "author"
      >;
      stripe_events: Table<{ event_id: string; type: string; processed_at: string }, "event_id" | "type">;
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
      place_order: {
        Args: { p_location: string; p_order: Json; p_items: Json; p_token_hash: string };
        Returns: { order_id: string; order_number: number }[];
      };
      mark_order_paid: { Args: { p_payment_intent: string; p_amount_cents: number }; Returns: boolean };
      mark_order_payment_failed: { Args: { p_payment_intent: string }; Returns: boolean };
      transition_order: { Args: { p_order: string; p_to: OrderStatus; p_reason?: string }; Returns: OrderStatus };
      set_order_item_status: { Args: { p_item: string; p_status: string }; Returns: undefined };
      take_counter_payment: { Args: { p_order: string }; Returns: undefined };
      mark_order_refunded: { Args: { p_payment_intent: string; p_refunded_cents: number }; Returns: boolean };
      cancel_abandoned_order: { Args: { p_order: string }; Returns: boolean };
      get_kitchen_orders: { Args: { p_location: string }; Returns: Json };
      get_pickup_board: { Args: { p_location: string }; Returns: Json };
      book_reservation: {
        Args: { p_location: string; p_id: string; p_data: Json; p_token_hash: string; p_max_covers: number; p_table?: string | null };
        Returns: undefined;
      };
      guest_change_reservation: {
        Args: { p_token: string; p_party: number; p_starts: string; p_notes: string | null; p_status: ReservationStatus; p_max_covers: number };
        Returns: string;
      };
      guest_cancel_reservation: { Args: { p_token: string }; Returns: string | null };
      get_reservation: { Args: { p_token: string }; Returns: Json };
      get_booking_load: { Args: { p_location: string; p_from: string; p_to: string; p_ignore?: string | null }; Returns: Json };
      staff_save_reservation: {
        Args: { p_location: string; p_id: string | null; p_data: Json; p_tables: string[] | null };
        Returns: string;
      };
      set_reservation_status: { Args: { p_id: string; p_to: ReservationStatus; p_reason?: string | null }; Returns: ReservationStatus };
      set_table_status: { Args: { p_table: string; p_status: TableStatus }; Returns: undefined };
      save_floor_plan: { Args: { p_location: string; p_tables: Json }; Returns: undefined };
      get_floor: { Args: { p_location: string }; Returns: Json };
      claim_reservation_reminders: { Args: { p_limit?: number; p_now?: string }; Returns: string[] };
      close_stale_reservations: { Args: Record<string, never>; Returns: number };
      seat_walk_in: {
        Args: { p_location: string; p_tables: string[]; p_party: number; p_name?: string | null; p_waitlist?: string | null };
        Returns: string;
      };
      take_visit_payment: { Args: { p_visit: string; p_expected_cents: number }; Returns: number };
      rotate_table_qr: { Args: { p_table: string }; Returns: undefined };
      place_table_order: {
        Args: {
          p_location: string; p_qr: string | null; p_visit: string | null; p_manage_token: string | null; p_staff: string | null;
          p_order: Json; p_items: Json; p_token_hash: string;
        };
        Returns: { order_id: string; order_number: number }[];
      };
      cancel_preorder: { Args: { p_token: string; p_number: number }; Returns: undefined };
      get_table: { Args: { p_token: string }; Returns: Json };
      get_preorders: { Args: { p_token: string }; Returns: Json };
      get_wait_load: { Args: { p_location: string }; Returns: Json };
      join_waitlist: { Args: { p_location: string; p_data: Json; p_token_hash: string }; Returns: string };
      set_waitlist_status: { Args: { p_id: string; p_to: WaitlistStatus }; Returns: boolean };
      leave_waitlist: { Args: { p_token: string }; Returns: undefined };
      get_waitlist_entry: { Args: { p_token: string }; Returns: Json };
      get_report: { Args: { p_location: string; p_from: string; p_to: string }; Returns: Json };
      save_settings: { Args: { p_location: string; p_settings: Json; p_tax_bps?: number | null; p_service_bps?: number | null }; Returns: undefined };
      save_opening_hours: { Args: { p_location: string; p_hours: Json }; Returns: undefined };
      get_order_tracking: { Args: { p_token: string }; Returns: Json };
    };
    Enums: {
      staff_role: StaffRole;
      order_type: OrderType;
      order_status: OrderStatus;
      payment_method: PaymentMethod;
      payment_status: PaymentStatus;
      table_status: TableStatus;
      reservation_status: ReservationStatus;
      reservation_source: ReservationSource;
      waitlist_status: WaitlistStatus;
    };
    CompositeTypes: { [_ in never]: never };
  };
};
