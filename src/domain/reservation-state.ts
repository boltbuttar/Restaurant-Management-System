/** Reservation and table states for the UI. The database enforces the same rules (set_reservation_status). */
import type { ReservationSource, ReservationStatus, StaffRole, TableStatus } from "@/types/database";

const NEXT: Record<ReservationStatus, readonly ReservationStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["seated", "cancelled", "no_show"],
  seated: ["completed", "confirmed", "cancelled"], // confirmed undoes seating; cancelled does it for walk-ins
  completed: [],
  cancelled: [],
  no_show: ["confirmed"],
};
export const canMove = (from: ReservationStatus, to: ReservationStatus) => NEXT[from].includes(to);

/** Still holds a table. */
export const isOpenReservation = (s: ReservationStatus) => s === "pending" || s === "confirmed" || s === "seated";

/** Chefs don't see guest contact details. */
export const FRONT_ROLES: readonly StaffRole[] = ["owner", "manager", "waiter", "cashier"];

/** What a seated party has ordered (or pre-ordered). */
export type Bill = { orders: number; total_cents: number; due_cents: number; cooking: number; ready: number };

export type FloorBooking = {
  id: string;
  status: ReservationStatus;
  source: ReservationSource;
  guest_name: string;
  party_size: number;
  starts_at: string;
  ends_at: string;
  seated_at: string | null;
  notes: string | null;
  staff_notes: string | null;
  bill: Bill;
};
export type FloorTable = {
  id: string;
  label: string;
  area: string;
  seats_min: number;
  seats_max: number;
  shape: "square" | "round";
  x: number;
  y: number;
  w: number;
  h: number;
  is_bookable: boolean;
  status: TableStatus;
  status_changed_at: string;
  bookings: FloorBooking[];
};

export type FloorState = "available" | "reserved" | "occupied" | "needs_cleaning";
/** A free table counts as reserved from this long before its next booking. */
export const RESERVED_WINDOW_MINUTES = 60;

/** "Reserved" is derived, so it can never go stale. */
export function floorState(t: Pick<FloorTable, "status" | "bookings">, now: Date): { state: FloorState; current: FloorBooking | null; next: FloorBooking | null } {
  const current = t.bookings.find((b) => b.status === "seated") ?? null;
  const next = t.bookings.find((b) => b.status !== "seated") ?? null;
  if (t.status !== "available") return { state: t.status, current, next };
  const soon = next !== null && Date.parse(next.starts_at) - now.getTime() <= RESERVED_WINDOW_MINUTES * 60_000;
  return { state: soon ? "reserved" : "available", current, next };
}
