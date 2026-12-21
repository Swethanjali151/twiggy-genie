import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertDishAllowed,
  checkDish,
  type Diet,
  type VegType,
} from "@/server/policy";
import { computeEtaMinutes, haversineKm } from "@/server/geo/eta";
import { AppError } from "@/lib/errors";

interface RawRestaurant {
  id: string;
  name: string;
  is_open: boolean;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  allergens: string[];
  prep_minutes: number;
}

const ALL_DIETS: Diet[] = ["veg", "nonveg", "jain", "eggetarian"];
const ALL_ALLERGENS = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

describe("M2 property test: all 3000 dishes x 4 diets x 7 allergens", () => {
  it("never allows a violating dish and always rejects with canonical code", async () => {
    const rawRestaurants = JSON.parse(
      await readFile(path.resolve(process.cwd(), "data/restaurants.json"), "utf8"),
    ) as RawRestaurant[];
    const rawDishes = JSON.parse(
      await readFile(path.resolve(process.cwd(), "data/dishes.json"), "utf8"),
    ) as RawDish[];

    const restMap = new Map(rawRestaurants.map((r) => [r.id, r]));
    expect(rawDishes).toHaveLength(3000);

    let checkedCases = 0;
    for (const dish of rawDishes) {
      const rest = restMap.get(dish.restaurant_id)!;
      const restaurant = { id: rest.id, name: rest.name, isOpen: rest.is_open };
      const dishPolicy = {
        id: dish.id,
        name: dish.name,
        vegType: dish.veg_type,
        jainFriendly: dish.jain_friendly,
        allergens: dish.allergens,
      };

      for (const diet of ALL_DIETS) {
        for (const allergen of ALL_ALLERGENS) {
          checkedCases += 1;
          const user = { diet, allergens: [allergen] };
          const res = checkDish(user, dishPolicy, restaurant);

          const hasClosedViolation = !rest.is_open;
          const hasAllergenViolation = dish.allergens.includes(allergen);
          const hasDietViolation =
            (diet === "veg" && dish.veg_type !== "veg") ||
            (diet === "eggetarian" && dish.veg_type === "nonveg") ||
            (diet === "jain" && (dish.veg_type !== "veg" || !dish.jain_friendly));

          const expectedSafe =
            !hasClosedViolation && !hasAllergenViolation && !hasDietViolation;
          expect(res.safe).toBe(expectedSafe);

          if (!expectedSafe) {
            const codes = res.conflicts.map((c) => c.code);
            if (hasClosedViolation) expect(codes).toContain("RESTAURANT_CLOSED");
            if (hasAllergenViolation) expect(codes).toContain("ALLERGEN_CONFLICT");
            if (hasDietViolation) expect(codes).toContain("DIET_CONFLICT");

            // addToCart calls assertDishAllowed directly — prove it always throws.
            expect(() => assertDishAllowed(user, dishPolicy, restaurant)).toThrow(
              AppError,
            );
          } else {
            expect(res.conflicts).toHaveLength(0);
            expect(() =>
              assertDishAllowed(user, dishPolicy, restaurant),
            ).not.toThrow();
          }
        }
      }
    }

    expect(checkedCases).toBe(3000 * 4 * 7);
  }, 30_000);

  it("rejects adding from a closed restaurant with RESTAURANT_CLOSED and hint", () => {
    try {
      assertDishAllowed(
        { diet: "nonveg", allergens: [] },
        {
          id: "D0301",
          name: "Safe Dish",
          vegType: "veg",
          jainFriendly: true,
          allergens: [],
        },
        { id: "R013", name: "Spice Junction 13", isOpen: false },
      );
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe("RESTAURANT_CLOSED");
      expect((err as AppError).hint.length).toBeGreaterThan(0);
    }
  });
});

describe("M2 unit tests: ETA (haversine at 25 km/h)", () => {
  it("computes max(prep) + ceil(km * 60 / 25)", () => {
    const rest = { lat: 12.92857, lng: 77.59342 };
    const user = { lat: 12.9716, lng: 77.5946 };
    const km = haversineKm(rest, user);
    const travel = Math.ceil((km * 60) / 25);
    expect(computeEtaMinutes(18, rest, user)).toBe(18 + travel);
    expect(computeEtaMinutes([10, 25, 15], rest, user)).toBe(25 + travel);
  });

  it("returns exact prep time when distance is zero", () => {
    const pt = { lat: 12.9716, lng: 77.5946 };
    expect(computeEtaMinutes(12, pt, pt)).toBe(12);
  });
});
