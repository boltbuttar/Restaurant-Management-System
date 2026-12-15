import { describe, expect, it } from "vitest";
import { canAdvance, canCancel, canRefund, canTakePayment, formatElapsed, nextStatus, ticketTiming, type OrderFacts } from "@/domain/order-state";

const o = (x: Partial<OrderFacts> = {}): OrderFacts => ({ status: "received", type: "pickup", payment_method: "counter", payment_status: "unpaid", ...x });

describe("order state", () => {
  it("ends pickup and dine-in orders differently", () => {
    expect(nextStatus(o({ status: "ready" }))).toBe("picked_up");
    expect(nextStatus(o({ status: "ready", type: "dine_in" }))).toBe("served");
    expect(nextStatus(o({ status: "cancelled" }))).toBeNull();
  });

  it("offers each role only what the database allows", () => {
    expect(canAdvance(o({ status: "accepted" }), "chef")).toBe(true);
    expect(canAdvance(o({ status: "accepted" }), "waiter")).toBe(false);
    expect(canAdvance(o({ status: "ready" }), "cashier")).toBe(false); // unpaid
    expect(canAdvance(o({ status: "ready", payment_status: "paid" }), "cashier")).toBe(true);
    expect(canAdvance(o({ payment_method: "card", payment_status: "pending" }), "owner")).toBe(false);
    expect(canCancel(o(), "cashier")).toBe(true);
    expect(canCancel(o({ payment_status: "paid" }), "cashier")).toBe(false);
    expect(canCancel(o({ status: "preparing" }), "manager")).toBe(true);
    expect(canTakePayment(o(), "chef")).toBe(false);
    expect(canRefund(o({ status: "cancelled", payment_method: "card", payment_status: "paid" }), "manager")).toBe(true);
  });
});

describe("ticketTiming", () => {
  const opts = { leadMinutes: 20, lateMinutes: 15 };
  const t = (min: number) => new Date(Date.UTC(2026, 11, 15, 18, min)).toISOString();

  it("turns amber, then red", () => {
    const order = { created_at: t(0), pickup_at: t(20), is_asap: true };
    expect(ticketTiming(order, new Date(t(9)), opts).level).toBe("ok");
    expect(ticketTiming(order, new Date(t(10)), opts).level).toBe("soon");
    expect(ticketTiming(order, new Date(t(15)), opts).level).toBe("late");
  });

  it("holds scheduled orders until the lead time before pickup", () => {
    const order = { created_at: t(0), pickup_at: t(50), is_asap: false };
    expect(ticketTiming(order, new Date(t(29)), opts)).toMatchObject({ scheduledLater: true, elapsedSeconds: 0 });
    expect(ticketTiming(order, new Date(t(31)), opts)).toMatchObject({ scheduledLater: false, elapsedSeconds: 60 });
  });

  it("formats elapsed time", () => {
    expect(formatElapsed(754)).toBe("12:34");
    expect(formatElapsed(3700)).toBe("1:01:40");
  });
});
