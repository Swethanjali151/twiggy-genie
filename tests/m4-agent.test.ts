import { describe, expect, it } from "vitest";
import { classifyMessageIntent, decideAction } from "@/agent/decide";
import {
  canExposePlaceOrder,
  transitionAfterTool,
  type ThreadStateSnapshot,
} from "@/agent/state-machine";
import { resolveRestaurantFuzzy } from "@/agent/fuzzy-restaurant";

describe("M4: classifyMessageIntent (including Hinglish)", () => {
  it.each([
    ["yes", "affirm"],
    ["haan", "affirm"],
    ["kar do", "affirm"],
    ["theek hai", "affirm"],
    ["bilkul!", "affirm"],
    ["ok place it", "other"],
    ["go ahead", "affirm"],
    ["no", "negate"],
    ["nahi", "negate"],
    ["ruko", "negate"],
    ["make it two", "edit"],
    ["swap the paneer for something less spicy", "edit"],
    ["remove that", "edit"],
    ["something nice", "other"],
  ] as const)("classifies %j as %j", (msg, expected) => {
    expect(classifyMessageIntent(msg)).toBe(expected);
  });
});

describe("M4: decideAction table tests (20+ phrases)", () => {
  const cases: Array<{
    phrase: string;
    cartEmpty: boolean;
    matchingRestaurantsInCity?: number;
    expected: "ask" | "act";
  }> = [
    { phrase: "something nice", cartEmpty: true, expected: "ask" },
    { phrase: "surprise me", cartEmpty: true, expected: "ask" },
    { phrase: "hi", cartEmpty: true, expected: "ask" },
    { phrase: "I'm hungry", cartEmpty: true, expected: "ask" },
    { phrase: "feed me", cartEmpty: true, expected: "ask" },
    { phrase: "make it two", cartEmpty: true, expected: "ask" },
    { phrase: "double it", cartEmpty: true, expected: "ask" },
    { phrase: "one more", cartEmpty: true, expected: "ask" },
    { phrase: "swap it", cartEmpty: true, expected: "ask" },
    { phrase: "remove it", cartEmpty: true, expected: "ask" },
    {
      phrase: "order from Spice House 7",
      cartEmpty: true,
      matchingRestaurantsInCity: 0,
      expected: "ask",
    },
    {
      phrase: "order from Dosa Place",
      cartEmpty: true,
      matchingRestaurantsInCity: 3,
      expected: "ask",
    },
    { phrase: "make it two", cartEmpty: false, expected: "act" },
    {
      phrase: "swap the paneer for something less spicy",
      cartEmpty: false,
      expected: "act",
    },
    { phrase: "order something spicy under 300", cartEmpty: true, expected: "act" },
    { phrase: "chicken biryani for two", cartEmpty: true, expected: "act" },
    { phrase: "get me a light jain lunch", cartEmpty: true, expected: "act" },
    { phrase: "dosa from R001", cartEmpty: true, expected: "act" },
    { phrase: "dessert under 150", cartEmpty: true, expected: "act" },
    { phrase: "yes", cartEmpty: false, expected: "act" },
    { phrase: "haan", cartEmpty: false, expected: "act" },
    { phrase: "show open restaurants", cartEmpty: true, expected: "act" },
  ];

  it.each(cases)(
    "$phrase (cartEmpty=$cartEmpty, matches=$matchingRestaurantsInCity) -> $expected",
    ({ phrase, cartEmpty, matchingRestaurantsInCity, expected }) => {
      const res = decideAction({
        message: phrase,
        cartEmpty,
        matchingRestaurantsInCity,
      });
      expect(res.action).toBe(expected);
      if (expected === "ask") {
        expect(res.question).toBeTruthy();
        expect((res.options?.length ?? 0) >= 2).toBe(true);
        expect((res.options?.length ?? 0) <= 3).toBe(true);
      }
    },
  );
});

describe("M4: state machine gates place_order in code", () => {
  it("never exposes place_order after an edit even if the user says 'yes'", () => {
    let snap: ThreadStateSnapshot = {
      state: "BROWSING",
      confirmationId: null,
      previewCartVersion: null,
      lastDishId: null,
    };

    // Add item -> CART_BUILDING
    snap = transitionAfterTool(snap, "add_to_cart", {
      cartVersion: 2,
      dishId: "D0001",
    });
    expect(snap.state).toBe("CART_BUILDING");
    expect(
      canExposePlaceOrder({
        snapshot: snap,
        latestIntent: "affirm",
        currentCartVersion: 2,
      }),
    ).toBe(false);

    // Preview -> PREVIEWED
    snap = transitionAfterTool(snap, "preview_order", {
      confirmationId: "conf_abc",
      highValue: false,
      cartVersion: 2,
    });
    expect(snap.state).toBe("PREVIEWED");
    expect(
      canExposePlaceOrder({
        snapshot: snap,
        latestIntent: "affirm",
        currentCartVersion: 2,
      }),
    ).toBe(true);
    // Non-affirm message must NOT expose place_order
    expect(
      canExposePlaceOrder({
        snapshot: snap,
        latestIntent: "other",
        currentCartVersion: 2,
      }),
    ).toBe(false);

    // Edit cart after preview -> CART_BUILDING; confirmation invalidated!
    snap = transitionAfterTool(snap, "add_to_cart", {
      cartVersion: 3,
      dishId: "D0001",
    });
    expect(snap.state).toBe("CART_BUILDING");
    expect(snap.confirmationId).toBeNull();
    // Saying "yes" after an edit MUST NOT expose place_order
    expect(
      canExposePlaceOrder({
        snapshot: snap,
        latestIntent: "affirm",
        currentCartVersion: 3,
      }),
    ).toBe(false);
  });

  it("transitions high-value preview to AWAITING_HIGH_VALUE_ACK", () => {
    const snap = transitionAfterTool(
      {
        state: "CART_BUILDING",
        confirmationId: null,
        previewCartVersion: null,
        lastDishId: "D0076",
      },
      "preview_order",
      { confirmationId: "conf_hv", highValue: true, cartVersion: 4 },
    );
    expect(snap.state).toBe("AWAITING_HIGH_VALUE_ACK");
    expect(
      canExposePlaceOrder({
        snapshot: snap,
        latestIntent: "affirm",
        currentCartVersion: 4,
      }),
    ).toBe(true);
  });
});

describe("M4: fuzzy restaurant resolver", () => {
  it("matches Spice House 7 -> R007 Dosa Junction 7 via trailing number in Bengaluru", () => {
    const res = resolveRestaurantFuzzy("Spice House 7", "Bengaluru", [
      { id: "R001", name: "Chaat Hub 1", city: "Bengaluru", isOpen: true },
      { id: "R007", name: "Dosa Junction 7", city: "Bengaluru", isOpen: true },
      { id: "R023", name: "Chaat Point 23", city: "Delhi", isOpen: true },
    ]);
    expect(res.matchStrategy).toBe("trailing_number");
    expect(res.matches[0]?.id).toBe("R007");
  });
});
