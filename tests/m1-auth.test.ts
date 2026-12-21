import { describe, expect, it } from "vitest";
import {
  extractBearerFromHeader,
  extractCookieToken,
  hashToken,
  normalizeAllergensList,
  resolveKnownCity,
  SESSION_COOKIE_NAME,
} from "@/server/auth";
import { AppError } from "@/lib/errors";
import { checkRateLimit, resetRateLimitsForTest } from "@/server/rate-limit";

describe("M1: allergen alias normalisation", () => {
  it("normalises all required aliases to canonical keys", () => {
    expect(
      normalizeAllergensList([
        "nuts",
        "peanuts",
        "milk",
        "lactose",
        "prawn",
        "shrimp",
        "wheat",
        "soya",
        "eggs",
      ]),
    ).toEqual([
      "dairy",
      "egg",
      "gluten",
      "peanut",
      "shellfish",
      "soy",
      "tree_nut",
    ]);
  });

  it("rejects unknown allergens with VALIDATION (400)", () => {
    try {
      normalizeAllergensList(["kryptonite"]);
      expect.unreachable();
    } catch (err) {
      expect((err as AppError).code).toBe("VALIDATION");
      expect((err as AppError).status).toBe(400);
    }
  });
});

describe("M1: city validation", () => {
  it("accepts the 6 dataset cities case-insensitively", () => {
    expect(resolveKnownCity("bengaluru")).toBe("Bengaluru");
    expect(resolveKnownCity("Mumbai")).toBe("Mumbai");
    expect(resolveKnownCity("pune")).toBe("Pune");
  });

  it("rejects unknown cities with VALIDATION (400)", () => {
    try {
      resolveKnownCity("Atlantis");
      expect.unreachable();
    } catch (err) {
      expect((err as AppError).code).toBe("VALIDATION");
      expect((err as AppError).status).toBe(400);
    }
  });
});

describe("M1: token hashing & extraction", () => {
  it("stores tokens as deterministic SHA-256 hashes (never plaintext)", () => {
    const raw = "tg_secret_example_token_12345";
    const h1 = hashToken(raw);
    const h2 = hashToken(raw);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(raw);
    expect(h1).toMatch(/^[a-f0-9]{64}$/);
  });

  it("extracts Bearer tokens and session cookies", () => {
    expect(extractBearerFromHeader("Bearer tg_abc123")).toBe("tg_abc123");
    expect(extractBearerFromHeader("Basic xyz")).toBeNull();
    expect(
      extractCookieToken(`other=1; ${SESSION_COOKIE_NAME}=tg_cookie_tok`),
    ).toBe("tg_cookie_tok");
  });
});

describe("M1: rate limiting", () => {
  it("enforces fixed-window limits cleanly", () => {
    resetRateLimitsForTest();
    const t0 = 1_000_000;
    for (let i = 0; i < 60; i++) {
      expect(checkRateLimit("eval_token:1.2.3.4", 60, 60_000, t0).allowed).toBe(
        true,
      );
    }
    expect(checkRateLimit("eval_token:1.2.3.4", 60, 60_000, t0).allowed).toBe(
      false,
    );
    // Different IP is unaffected
    expect(checkRateLimit("eval_token:5.6.7.8", 60, 60_000, t0).allowed).toBe(
      true,
    );
    // Window reset allows again
    expect(
      checkRateLimit("eval_token:1.2.3.4", 60, 60_000, t0 + 60_001).allowed,
    ).toBe(true);
  });
});

describe("M1: user isolation & eval token DB contract", () => {
  it("POST /api/eval/token rejects unknown cities with HTTP 400", async () => {
    const { POST } = await import("@/app/api/eval/token/route");
    resetRateLimitsForTest();
    const res = await POST(
      new Request("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "10.0.0.1",
        },
        body: JSON.stringify({
          diet: "veg",
          allergens: ["peanut"],
          city: "Narnia",
          budget: 500,
        }),
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("VALIDATION");
  });

  it("enforces 404 when user A tries to read user B's order id", async () => {
    const { vi } = await import("vitest");
    const mockDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [], // filtered by (id, userA.id) -> empty
          }),
        }),
      }),
    };
    const dbModule = await import("@/server/db");
    const spy = vi.spyOn(dbModule, "getDb").mockReturnValue(mockDb as never);
    try {
      const { trackOrder } = await import("@/server/services/commerce");
      await expect(
        trackOrder(
          {
            id: "usr_a",
            diet: "veg",
            allergens: [],
            city: "Bengaluru",
            addressText: "A",
            lat: 12.97,
            lng: 77.59,
            budget: 500,
          },
          { order_id: "ord_owned_by_user_b" },
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
    } finally {
      spy.mockRestore();
    }
  });
});
