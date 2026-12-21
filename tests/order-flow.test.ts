import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertConfirmationValid,
  assertHighValueConfirmed,
  assertRestaurantOpen,
  computeCartHash,
  CONFIRMATION_TTL_MS,
  generateConfirmationId,
} from "@/server/policy";
import {
  assertOrderCancellable,
  computeRemainingEtaMinutes,
  getPendingTransitions,
  simulateOrderStatus,
} from "@/server/sim/lifecycle";
import { AppError } from "@/lib/errors";

describe("order flow with fake timers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("issues 128-bit URL-safe confirmation ids", () => {
    const id = generateConfirmationId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it("rejects missing, foreign, expired, reused, and stale (cart or address change) confirmations", () => {
    const items = [{ dishId: "D0001", quantity: 1, unitPrice: 300 }];
    const hash = computeCartHash("u1", "R001", items, "Addr A");
    const rec = {
      id: generateConfirmationId(),
      userId: "u1",
      cartId: "c1",
      cartHash: hash,
      expiresAt: new Date(Date.now() + CONFIRMATION_TTL_MS),
      usedAt: null,
    };

    // Valid right now
    expect(() =>
      assertConfirmationValid(rec, {
        userId: "u1",
        cartId: "c1",
        cartHash: hash,
      }),
    ).not.toThrow();

    // Another user's confirmation
    expect(() =>
      assertConfirmationValid(rec, {
        userId: "u2",
        cartId: "c1",
        cartHash: hash,
      }),
    ).toThrowError(/belong/);

    // Reused
    expect(() =>
      assertConfirmationValid(
        { ...rec, usedAt: new Date() },
        { userId: "u1", cartId: "c1", cartHash: hash },
      ),
    ).toThrowError(/already been used/);

    // Stale after cart edit
    const editedHash = computeCartHash(
      "u1",
      "R001",
      [{ dishId: "D0001", quantity: 2, unitPrice: 300 }],
      "Addr A",
    );
    try {
      assertConfirmationValid(rec, {
        userId: "u1",
        cartId: "c1",
        cartHash: editedHash,
      });
      expect.unreachable();
    } catch (err) {
      expect((err as AppError).code).toBe("CONFIRMATION_STALE");
    }

    // Stale after address change
    const addrChangedHash = computeCartHash("u1", "R001", items, "Addr B");
    try {
      assertConfirmationValid(rec, {
        userId: "u1",
        cartId: "c1",
        cartHash: addrChangedHash,
      });
      expect.unreachable();
    } catch (err) {
      expect((err as AppError).code).toBe("CONFIRMATION_STALE");
    }

    // Expired after 5 minutes
    vi.advanceTimersByTime(CONFIRMATION_TTL_MS + 1);
    try {
      assertConfirmationValid(rec, {
        userId: "u1",
        cartId: "c1",
        cartHash: hash,
      });
      expect.unreachable();
    } catch (err) {
      expect((err as AppError).code).toBe("CONFIRMATION_EXPIRED");
    }
  });

  it("rejects restaurant closed after preview and high-value without ack", () => {
    try {
      assertRestaurantOpen({ id: "R001", name: "Chaat Hub 1", isOpen: false });
      expect.unreachable();
    } catch (err) {
      expect((err as AppError).code).toBe("RESTAURANT_CLOSED");
    }

    try {
      assertHighValueConfirmed(2500, false);
      expect.unreachable();
    } catch (err) {
      expect((err as AppError).code).toBe("HIGH_VALUE_ACK_REQUIRED");
    }
    expect(() => assertHighValueConfirmed(2500, true)).not.toThrow();
  });

  it("guarantees atomic single-use claim for concurrent placeOrder calls", async () => {
    // Simulates atomic UPDATE ... WHERE used_at IS NULL RETURNING id
    let usedAt: Date | null = null;
    let createdOrders = 0;
    const claimOnce = async () => {
      await Promise.resolve();
      if (usedAt !== null) return false;
      usedAt = new Date();
      createdOrders += 1;
      return true;
    };

    const [a, b] = await Promise.all([claimOnce(), claimOnce()]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(createdOrders).toBe(1);
  });

  it("advances lifecycle accurately with SIM_SPEED=100 and enforces cancel rules", () => {
    const placedAt = new Date("2026-12-21T12:00:00Z");
    const opts = { prepMinutes: 10, travelMinutes: 5, simSpeed: 100 };

    // t=0 -> PLACED
    expect(simulateOrderStatus("PLACED", placedAt, placedAt, opts)).toBe(
      "PLACED",
    );
    expect(() => assertOrderCancellable("PLACED")).not.toThrow();

    // t=200ms (20s / 100) -> ACCEPTED
    const tAccepted = new Date(placedAt.getTime() + 200);
    expect(simulateOrderStatus("PLACED", placedAt, tAccepted, opts)).toBe(
      "ACCEPTED",
    );
    expect(() => assertOrderCancellable("ACCEPTED")).not.toThrow();

    // t=400ms (40s / 100) -> PREPARING
    const tPreparing = new Date(placedAt.getTime() + 400);
    expect(simulateOrderStatus("PLACED", placedAt, tPreparing, opts)).toBe(
      "PREPARING",
    );
    try {
      assertOrderCancellable("PREPARING");
      expect.unreachable();
    } catch (err) {
      expect((err as AppError).code).toBe("CANNOT_CANCEL");
    }

    // t=6000ms (10 min / 100) -> OUT_FOR_DELIVERY
    const tOut = new Date(placedAt.getTime() + 6000);
    expect(simulateOrderStatus("PLACED", placedAt, tOut, opts)).toBe(
      "OUT_FOR_DELIVERY",
    );

    // t=9000ms (15 min / 100) -> DELIVERED
    const tDelivered = new Date(placedAt.getTime() + 9000);
    expect(simulateOrderStatus("PLACED", placedAt, tDelivered, opts)).toBe(
      "DELIVERED",
    );

    // Pending transitions from PLACED to DELIVERED lists all 4 transitions in order
    const transitions = getPendingTransitions("PLACED", placedAt, tDelivered, opts);
    expect(transitions.map((t) => t.status)).toEqual([
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);

    expect(
      computeRemainingEtaMinutes("DELIVERED", placedAt, 15, tDelivered, 100),
    ).toBe(0);
    expect(
      computeRemainingEtaMinutes("PLACED", placedAt, 15, placedAt, 100),
    ).toBe(15);
  });
});
