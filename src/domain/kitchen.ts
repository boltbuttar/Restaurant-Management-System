import type { OrderFacts } from "./order-state";

/** One ticket, as returned by public.get_kitchen_orders(). */
export type KitchenItem = {
  id: string;
  name: string;
  quantity: number;
  modifiers: { group: string; name: string }[];
  notes: string | null;
  prep_station: string;
  kitchen_status: "queued" | "preparing" | "ready";
};
export type KitchenOrder = OrderFacts & {
  id: string;
  order_number: number;
  customer_name: string;
  notes: string | null;
  pickup_at: string;
  is_asap: boolean;
  created_at: string;
  ready_at: string | null;
  /** "Table 4" for dine-in orders. */
  table_label: string | null;
  /** Pre-ordered food waiting for its guests to sit down. */
  is_held: boolean;
  items: KitchenItem[];
};
export type PickupBoard = { preparing: number[]; ready: number[] };
